"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchAll, addDocument, logAudit } from "@/lib/storage";
import type { Asset, Location, Project, StockCount as StockCountRecord } from "@/lib/types";
import { useAuth } from "@/lib/auth-context";
import TagScanInput from "@/components/ui/TagScanInput";
import { CameraScanner } from "@/components/views/AssetMovement";
import { useCodeIndex, scanFeedback, type TagSource } from "@/lib/rfid";
import {
  ScanLine, MapPin, CheckCircle2, XCircle, AlertTriangle, HelpCircle,
  Download, Save, RotateCcw, Loader2, Camera, History,
} from "lucide-react";
import { toast } from "sonner";

const RESTRICTED_ROLES = ["Customer", "Employee", "Supplier", "Tier-1", "OEM"];
/** Statuses that mean "should physically be on the shelf at its location" */
const ON_HAND: Asset["status"][] = ["Available", "Maintenance", "Under Repair", "Damaged"];
const DRAFT_KEY = "rspl_stock_count_draft_v1";

type Tab = "missing" | "found" | "unexpected" | "unknown";
interface Draft { location: string; projectId: string; startedAt: string; seen: Record<string, string>; unknown: string[] }

export default function StockCount() {
  const { profile } = useAuth();
  const isRestricted = RESTRICTED_ROLES.includes(profile?.role ?? "");

  const [assets, setAssets] = useState<Asset[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [history, setHistory] = useState<StockCountRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [location, setLocation] = useState("");
  const [projectId, setProjectId] = useState("");
  const [startedAt, setStartedAt] = useState(() => new Date().toISOString());
  /** assetId → first-seen ISO time */
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [unknown, setUnknown] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>("missing");
  const [saving, setSaving] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const restored = useRef(false);

  const load = useCallback(async () => {
    const [a, l, p, h] = await Promise.all([
      fetchAll<Asset>("assets"), fetchAll<Location>("locations"),
      fetchAll<Project>("projects"), fetchAll<StockCountRecord>("stock_counts"),
    ]);
    return { a, l: l.filter((x) => x.status === "Active"), p, h: [...h].sort((x, y) => (y.completedAt ?? "").localeCompare(x.completedAt ?? "")) };
  }, []);

  const apply = useCallback((d: Awaited<ReturnType<typeof load>>) => {
    setAssets(d.a); setLocations(d.l); setProjects(d.p); setHistory(d.h); setLoading(false);
    if (restored.current) return;
    restored.current = true;
    const mine = isRestricted && profile?.allowedLocations?.length
      ? d.l.filter((x) => profile.allowedLocations!.includes(x.name)) : d.l;
    // Resume an unfinished count (handhelds get rebooted / tabs get reloaded)
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
      if (draft && mine.some((x) => x.name === draft.location) && (Object.keys(draft.seen).length || draft.unknown.length)) {
        setLocation(draft.location); setProjectId(draft.projectId); setStartedAt(draft.startedAt);
        setSeen(draft.seen); setUnknown(draft.unknown);
        toast.info(`Resumed unfinished count at ${draft.location}`);
        return;
      }
    } catch { /* corrupt draft */ }
    if (mine.length) setLocation((cur) => cur || mine[0].name);
  }, [isRestricted, profile]);

  const reload = useCallback(() => { load().then(apply); }, [load, apply]);
  useEffect(() => {
    let alive = true;
    load().then((d) => { if (alive) apply(d); });
    return () => { alive = false; };
  }, [load, apply]);

  const accessibleLocs = useMemo(() => (
    isRestricted && profile?.allowedLocations?.length
      ? locations.filter((l) => profile.allowedLocations!.includes(l.name))
      : locations
  ), [isRestricted, profile, locations]);

  // Persist draft
  useEffect(() => {
    if (!restored.current || !location) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ location, projectId, startedAt, seen, unknown } satisfies Draft));
    } catch { /* storage full */ }
  }, [location, projectId, startedAt, seen, unknown]);

  const codeIndex = useCodeIndex(assets);
  const inScope = useCallback((a: Asset) => !projectId || a.projectId === projectId, [projectId]);

  const expected = useMemo(
    () => assets.filter((a) => a.location === location && ON_HAND.includes(a.status) && inScope(a)),
    [assets, location, inScope],
  );
  const expectedIds = useMemo(() => new Set(expected.map((a) => a.id)), [expected]);
  const found = expected.filter((a) => seen[a.id]);
  const missing = expected.filter((a) => !seen[a.id]);
  const unexpected = assets.filter((a) => seen[a.id] && !expectedIds.has(a.id));
  const pct = expected.length ? Math.round((found.length / expected.length) * 100) : 0;

  function handleCodes(codes: string[], source: TagSource) {
    if (!location) { toast.error("Select a location first"); return; }
    const now = new Date().toISOString();
    const newSeen: Record<string, string> = {};
    const newUnknown: string[] = [];
    let newFound = 0, newUnexpected = 0;
    for (const c of codes) {
      const a = codeIndex.resolve(c);
      if (!a) { if (!unknown.includes(c) && !newUnknown.includes(c)) newUnknown.push(c); continue; }
      if (seen[a.id] || newSeen[a.id]) continue;
      newSeen[a.id] = now;
      if (expectedIds.has(a.id)) newFound++; else newUnexpected++;
    }
    if (Object.keys(newSeen).length) setSeen((p) => ({ ...newSeen, ...p }));
    if (newUnknown.length) setUnknown((p) => [...p, ...newUnknown]);

    if (newUnexpected) scanFeedback("warn"); else if (newFound) scanFeedback("ok");
    if (source === "manual" || source === "camera") {
      if (newFound) toast.success("✓ Counted");
      else if (newUnexpected) toast.warning("Counted — but this asset is recorded elsewhere");
      else if (newUnknown.length) toast.error(`Unknown tag: ${codes[0].slice(0, 30)}`);
      else toast.info("Already counted");
    }
  }

  function reset(next?: { location?: string; projectId?: string }) {
    setSeen({}); setUnknown([]); setStartedAt(new Date().toISOString()); setTab("missing");
    if (next?.location !== undefined) setLocation(next.location);
    if (next?.projectId !== undefined) setProjectId(next.projectId);
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
  }

  function changeScope(next: { location?: string; projectId?: string }) {
    const counted = Object.keys(seen).length + unknown.length;
    if (counted && !confirm(`Discard the ${counted} reads in the current count?`)) return;
    reset(next);
  }

  function rows() {
    const proj = (id?: string) => projects.find((p) => p.id === id)?.name ?? "";
    return [
      ...found.map((a) => ["Found", a.uuid, a.name, a.status, a.location, proj(a.projectId), a.rfidTag ?? "", seen[a.id]]),
      ...missing.map((a) => ["Missing", a.uuid, a.name, a.status, a.location, proj(a.projectId), a.rfidTag ?? "", ""]),
      ...unexpected.map((a) => ["Unexpected", a.uuid, a.name, a.status, a.location, proj(a.projectId), a.rfidTag ?? "", seen[a.id]]),
      ...unknown.map((c) => ["Unknown tag", "", "", "", "", "", c, ""]),
    ];
  }

  function exportCsv() {
    const head = ["Result", "UUID", "Name", "Recorded status", "Recorded location", "Project", "RFID / code", "Seen at"];
    const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [head, ...rows()].map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `stock-count_${location.replace(/\s+/g, "-")}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function save() {
    if (!location) return;
    setSaving(true);
    try {
      const rec: Omit<StockCountRecord, "id"> = {
        location, projectId: projectId || undefined,
        startedAt, completedAt: new Date().toISOString(),
        countedBy: profile?.uid ?? "", countedByEmail: profile?.email ?? "",
        expected: expected.length, found: found.length, missing: missing.length,
        unexpected: unexpected.length, unknown: unknown.length,
        missingIds: missing.map((a) => a.id),
        unexpectedIds: unexpected.map((a) => a.id),
        unknownCodes: unknown,
      };
      await addDocument("stock_counts", rec as unknown as Record<string, unknown>);
      await logAudit({
        userId: profile?.uid ?? "", userEmail: profile?.email ?? "", category: "Asset",
        action: `Stock count at ${location}: ${found.length}/${expected.length} found, ${missing.length} missing, ${unexpected.length} unexpected`,
        details: missing.map((a) => a.uuid).join(", "),
      });
      toast.success("Stock count saved");
      reset();
      reload();
    } catch { toast.error("Could not save the count"); }
    finally { setSaving(false); }
  }

  const TABS: { id: Tab; label: string; count: number; icon: typeof CheckCircle2; tone: string }[] = [
    { id: "missing",    label: "Missing",    count: missing.length,    icon: XCircle,       tone: "text-red-600" },
    { id: "found",      label: "Found",      count: found.length,      icon: CheckCircle2,  tone: "text-emerald-600" },
    { id: "unexpected", label: "Elsewhere",  count: unexpected.length, icon: AlertTriangle, tone: "text-amber-600" },
    { id: "unknown",    label: "Unknown",    count: unknown.length,    icon: HelpCircle,    tone: "text-slate-500" },
  ];

  const list: { key: string; title: string; sub: string; badge?: string }[] =
    tab === "missing" ? missing.map((a) => ({ key: a.id, title: a.uuid, sub: a.name, badge: a.status !== "Available" ? a.status : undefined }))
    : tab === "found" ? found.map((a) => ({ key: a.id, title: a.uuid, sub: a.name }))
    : tab === "unexpected" ? unexpected.map((a) => ({ key: a.id, title: a.uuid, sub: `${a.name} · recorded at ${a.location}`, badge: a.status }))
    : unknown.map((c) => ({ key: c, title: c, sub: "No asset has this tag — register it in Inventory" }));

  if (loading) {
    return <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>;
  }

  return (
    <div className="space-y-4">
      {showCamera && (
        <CameraScanner onDetect={(v) => handleCodes([v], "camera")} onClose={() => setShowCamera(false)} />
      )}

      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Stock Count</h1>
          <p className="text-sm text-slate-500">Scan everything at a location and compare with the system</p>
        </div>
        <button onClick={() => setShowHistory((v) => !v)}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600">
          <History className="h-4 w-4" /><span className="hidden sm:inline">Past counts</span>
        </button>
      </div>

      {showHistory && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {history.length === 0 && <p className="p-4 text-sm text-slate-400">No saved counts yet</p>}
          {history.slice(0, 10).map((h) => (
            <div key={h.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-slate-800 truncate">{h.location}</p>
                <p className="text-[11px] text-slate-400">
                  {new Date(h.completedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {h.countedByEmail}
                </p>
              </div>
              <div className="shrink-0 text-right text-xs">
                <p className="font-semibold text-slate-700">{h.found}/{h.expected}</p>
                {h.missing > 0 && <p className="text-red-600">{h.missing} missing</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Scope */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <label className="block">
          <span className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400"><MapPin className="h-3 w-3" /> Location</span>
          <select value={location} onChange={(e) => changeScope({ location: e.target.value })}
            disabled={isRestricted && accessibleLocs.length <= 1}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 disabled:bg-slate-100">
            {!location && <option value="">— select location —</option>}
            {accessibleLocs.map((l) => <option key={l.id} value={l.name}>{l.name}{l.isMasterWarehouse ? " ⭐" : ""}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">Project</span>
          <select value={projectId} onChange={(e) => changeScope({ projectId: e.target.value })}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500">
            <option value="">All projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>

      {/* Progress */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-3xl font-bold text-slate-900">{found.length}<span className="text-lg font-semibold text-slate-400"> / {expected.length}</span></p>
            <p className="text-xs text-slate-500">expected assets found at {location || "—"}</p>
          </div>
          <p className={`text-2xl font-bold ${pct === 100 ? "text-emerald-600" : "text-slate-700"}`}>{pct}%</p>
        </div>
        <div className="mt-3 h-2.5 rounded-full bg-slate-100 overflow-hidden">
          <div className={`h-full rounded-full transition-all ${pct === 100 ? "bg-emerald-500" : "bg-indigo-500"}`} style={{ width: `${pct}%` }} />
        </div>
      </div>

      {/* Scanner */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <TagScanInput onCodes={handleCodes} paused={showCamera || !location}
          placeholder="Read tags with the handheld, or scan / type a code…"
          actions={
            <button type="button" onClick={() => setShowCamera(true)} title="Scan QR with camera"
              className="shrink-0 rounded-lg border border-blue-300 bg-blue-50 px-3 text-blue-700">
              <Camera className="h-4 w-4" />
            </button>
          } />
      </div>

      {/* Results */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="grid grid-cols-4 border-b border-slate-100">
          {TABS.map(({ id, label, count, icon: Icon, tone }) => (
            <button key={id} onClick={() => setTab(id)}
              className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium border-b-2 transition-colors ${tab === id ? `border-slate-900 ${tone}` : "border-transparent text-slate-400"}`}>
              <span className="flex items-center gap-1 text-base font-bold"><Icon className="h-4 w-4" />{count}</span>
              {label}
            </button>
          ))}
        </div>
        <div className="max-h-[50vh] overflow-y-auto divide-y divide-slate-50">
          {list.length === 0 && (
            <p className="py-10 text-center text-sm text-slate-400">
              {tab === "missing" && expected.length > 0 ? "Everything expected has been found 🎉" : "Nothing here yet"}
            </p>
          )}
          {list.slice(0, 500).map((r) => (
            <div key={r.key} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs font-semibold text-slate-800 truncate">{r.title}</p>
                <p className="text-[11px] text-slate-500 truncate">{r.sub}</p>
              </div>
              {r.badge && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">{r.badge}</span>}
            </div>
          ))}
          {list.length > 500 && <p className="py-2 text-center text-[11px] text-slate-400">Showing 500 of {list.length} — export CSV for the full list</p>}
        </div>
      </div>

      {/* Actions — sticky on phones */}
      <div className="sticky bottom-0 z-10 -mx-1 flex gap-2 rounded-xl border border-slate-200 bg-white/95 p-2 shadow-lg backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none">
        <button onClick={() => { if (confirm("Start this count again? All reads will be cleared.")) reset(); }}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-600">
          <RotateCcw className="h-4 w-4" /><span className="hidden sm:inline">Restart</span>
        </button>
        <button onClick={exportCsv} disabled={!location}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-600 disabled:opacity-50">
          <Download className="h-4 w-4" /><span className="hidden sm:inline">Export CSV</span>
        </button>
        <button onClick={save} disabled={saving || !location || (!found.length && !unexpected.length && !unknown.length)}
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Finish &amp; save count
        </button>
      </div>

      <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
        <ScanLine className="h-3.5 w-3.5" />
        Saving records the result only — it doesn&apos;t change any asset&apos;s status or location.
      </p>
    </div>
  );
}
