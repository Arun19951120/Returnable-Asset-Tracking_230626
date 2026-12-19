"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchAll, updateDocument, logAudit } from "@/lib/storage";
import type { Asset, Project } from "@/lib/types";
import { useAuth } from "@/lib/auth-context";
import TagScanInput from "@/components/ui/TagScanInput";
import { CameraScanner } from "@/components/views/AssetMovement";
import {
  epcForPartNumber, sameEpc, compactHex, useCodeIndex, scanFeedback, nativeWriteEpc,
  useHandheld, getNativeRfid, type TagSource,
} from "@/lib/rfid";
import {
  Tags, CheckCircle2, Circle, Copy, Download, Loader2, PenLine, Radio, Search, Camera, AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";

interface HwConfig { rfid?: { enabled?: boolean; ipAddress?: string; port?: string } }

/** The EPC each asset's tag should carry: its part number (UUID) as ASCII text. */
function epcOf(a: Asset): { epc: string; fitsStandard: boolean } | null {
  try { return epcForPartNumber(a.uuid); } catch { return null; }
}

function isEncoded(a: Asset): boolean {
  const e = epcOf(a);
  return !!e && !!a.rfidTag && sameEpc(a.rfidTag, e.epc);
}

export default function TagEncoding() {
  const { profile } = useAuth();
  const hh = useHandheld();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [hw, setHw] = useState<HwConfig>({});
  const [loading, setLoading] = useState(true);

  const [projectId, setProjectId] = useState("");
  const [onlyPending, setOnlyPending] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [autoNext, setAutoNext] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lastRead, setLastRead] = useState<{ text: string; tone: "ok" | "warn" | "info" } | null>(null);
  const [showCamera, setShowCamera] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchAll<Asset>("assets"), fetchAll<Project>("projects"),
      fetch("/api/hardware-config").then((r) => r.json()).catch(() => ({})),
    ]).then(([a, p, h]) => {
      if (!alive) return;
      setAssets(a.filter((x) => x.status !== "Retired"));
      setProjects(p); setHw(h as HwConfig); setLoading(false);
    });
    return () => { alive = false; };
  }, []);

  const codeIndex = useCodeIndex(assets);
  const sorted = useMemo(
    () => [...assets].sort((x, y) => x.uuid.localeCompare(y.uuid, undefined, { numeric: true })),
    [assets],
  );
  const inProject = sorted.filter((a) => !projectId || a.projectId === projectId);
  const encodedCount = inProject.filter(isEncoded).length;
  const q = search.trim().toLowerCase();
  const list = inProject.filter((a) =>
    (!onlyPending || !isEncoded(a)) &&
    (!q || a.uuid.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)));

  const selected = assets.find((a) => a.id === selectedId) ?? null;
  const selEpc = selected ? epcOf(selected) : null;

  function nextPending(afterId: string) {
    const idx = inProject.findIndex((a) => a.id === afterId);
    return [...inProject.slice(idx + 1), ...inProject.slice(0, idx)].find((a) => a.id !== afterId && !isEncoded(a)) ?? null;
  }

  async function markEncoded(a: Asset, epc: string, how: string) {
    await updateDocument("assets", a.id, { rfidTag: epc, lastUpdated: new Date().toISOString() });
    setAssets((prev) => prev.map((x) => (x.id === a.id ? { ...x, rfidTag: epc } : x)));
    await logAudit({
      userId: profile?.uid ?? "", userEmail: profile?.email ?? "", category: "Asset",
      action: `RFID tag encoded for ${a.uuid} (${how})`, details: `EPC ${epc}`,
    });
    scanFeedback("ok");
    toast.success(`✓ Tag for ${a.uuid} encoded`, { id: "enc" });
    setLastRead({ text: `${a.uuid} encoded and verified`, tone: "ok" });
    if (autoNext) setSelectedId(nextPending(a.id)?.id ?? null);
  }

  // Reads arriving on this screen: QR/barcode selects an asset, RFID reads verify the tag.
  function handleCodes(codes: string[], source: TagSource) {
    const unique = [...new Set(codes.map((c) => c.trim()).filter(Boolean))];
    const epcs = unique.filter((c) => compactHex(c));
    const texts = unique.filter((c) => !compactHex(c));

    // A printed label (QR / barcode) → select that asset
    if (texts.length && (source === "manual" || source === "camera" || !epcs.length)) {
      const a = codeIndex.resolve(texts[0]);
      if (a) { setSelectedId(a.id); setLastRead({ text: `Selected ${a.uuid} from its label`, tone: "info" }); return; }
      toast.error(`No asset for "${texts[0].slice(0, 30)}"`);
      return;
    }
    if (!epcs.length) return;
    if (epcs.length > 1) {
      scanFeedback("warn");
      setLastRead({ text: `${epcs.length} tags in range — hold only one tag near the reader`, tone: "warn" });
      return;
    }
    const epc = epcs[0];
    if (selected && selEpc && sameEpc(epc, selEpc.epc)) {
      if (!isEncoded(selected)) void markEncoded(selected, selEpc.epc, "verified by read");
      else setLastRead({ text: `${selected.uuid} is already encoded ✓`, tone: "ok" });
      return;
    }
    const other = codeIndex.resolve(epc);
    scanFeedback("warn");
    if (other) {
      setLastRead({ text: `This tag already holds ${other.uuid}${selected ? ` — not ${selected.uuid}` : ""}`, tone: "warn" });
      if (!selected) setSelectedId(other.id);
    } else {
      setLastRead({ text: `Tag reads ${epc} — not encoded yet${selected ? `. Write ${selected.uuid} to it.` : ""}`, tone: "info" });
    }
  }

  async function writeNative() {
    if (!selected || !selEpc) return;
    setBusy(true);
    try {
      const r = nativeWriteEpc(selEpc.epc);
      if (r.ok) await markEncoded(selected, selEpc.epc, "handheld write");
      else { scanFeedback("error"); toast.error(`Write failed: ${r.error ?? "no tag"}`); }
    } finally { setBusy(false); }
  }

  async function writeFixed() {
    if (!selected || !selEpc || !hw.rfid) return;
    setBusy(true);
    try {
      const res = await fetch("/api/rfid/write", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip: hw.rfid.ipAddress, port: Number(hw.rfid.port) || 5084, newEpc: selEpc.epc }),
      });
      const r = await res.json() as { ok: boolean; error?: string };
      if (r.ok) await markEncoded(selected, selEpc.epc, `fixed reader ${hw.rfid.ipAddress}`);
      else { scanFeedback("error"); toast.error(`Write failed: ${r.error ?? "unknown error"}`); }
    } catch { toast.error("Could not reach the RFID reader"); }
    finally { setBusy(false); }
  }

  function copyEpc() {
    if (!selEpc) return;
    navigator.clipboard?.writeText(selEpc.epc).then(() => toast.success("EPC copied"), () => toast.error("Copy failed"));
  }

  function exportCsv() {
    const proj = (id?: string) => projects.find((p) => p.id === id)?.name ?? "";
    const head = ["Part No", "Name", "Project", "Location", "EPC (hex)", "EPC bits", "Encoded"];
    const rows = inProject.map((a) => {
      const e = epcOf(a);
      return [a.uuid, a.name, proj(a.projectId), a.location, e?.epc ?? "", String((e?.epc.length ?? 0) * 4), isEncoded(a) ? "Yes" : "No"];
    });
    const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    const url = URL.createObjectURL(new Blob([[head, ...rows].map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url; link.download = `rfid-encoding-list_${new Date().toISOString().slice(0, 10)}.csv`; link.click();
    URL.revokeObjectURL(url);
  }

  const canNative = hh.native && typeof getNativeRfid()?.writeEpc === "function";
  const canFixed = !!hw.rfid?.enabled && !!hw.rfid?.ipAddress;
  const pct = inProject.length ? Math.round((encodedCount / inProject.length) * 100) : 0;

  if (loading) return <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>;

  return (
    <div className="space-y-4">
      {showCamera && <CameraScanner onDetect={(v) => handleCodes([v], "camera")} onClose={() => setShowCamera(false)} />}

      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Tag Encoding</h1>
          <p className="text-sm text-slate-500">Write each asset&apos;s part number into its RFID tag</p>
        </div>
        <button onClick={exportCsv} title="Part numbers and EPCs as CSV (for printer encoders or other tools)"
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600">
          <Download className="h-4 w-4" /><span className="hidden sm:inline">Export list</span>
        </button>
      </div>

      {/* Progress */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-end justify-between">
          <p className="text-sm text-slate-600"><span className="text-2xl font-bold text-slate-900">{encodedCount}</span> / {inProject.length} tags encoded</p>
          <p className="text-lg font-bold text-slate-700">{pct}%</p>
        </div>
        <div className="mt-2 h-2 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      {/* Selected asset / write panel */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
        {selected && selEpc ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-500">Part number</p>
                <p className="text-2xl font-bold text-slate-900">{selected.uuid}</p>
                <p className="text-xs text-slate-500 truncate">{selected.name} · {selected.location}</p>
              </div>
              {isEncoded(selected)
                ? <span className="shrink-0 flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Encoded</span>
                : <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700">Not encoded</span>}
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">EPC to write (hex, {selEpc.epc.length * 4}-bit)</p>
              <div className="flex items-center gap-2">
                <p className="flex-1 break-all font-mono text-sm font-semibold text-slate-800">{selEpc.epc}</p>
                <button onClick={copyEpc} title="Copy EPC" className="shrink-0 rounded-md border border-slate-200 p-2 text-slate-500"><Copy className="h-4 w-4" /></button>
              </div>
            </div>
            {!selEpc.fitsStandard && (
              <p className="flex items-start gap-1.5 text-xs text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                This part number is longer than 12 characters — it needs tags with a {selEpc.epc.length * 4}-bit EPC.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {canNative && (
                <button onClick={writeNative} disabled={busy}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />} Write tag
                </button>
              )}
              {canFixed && (
                <button onClick={writeFixed} disabled={busy}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60 ${canNative ? "border border-slate-300 bg-white text-slate-700" : "bg-indigo-600 text-white"}`}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />} Write with fixed reader
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              {canNative
                ? "Hold one blank tag against the handheld and tap Write tag. The app checks it and moves to the next part number."
                : "Write this EPC with the handheld's UHF app (EPC bank, hex), then pull the trigger here — the read-back confirms the tag and marks it encoded."}
            </p>
          </>
        ) : (
          <p className="py-3 text-center text-sm text-slate-500">
            Tap a part number below, or scan its printed QR / barcode label to select it.
          </p>
        )}

        <TagScanInput onCodes={handleCodes} paused={showCamera || busy}
          placeholder={selected ? "Pull the trigger to verify the tag…" : "Scan a label or read a tag…"}
          actions={
            <button type="button" onClick={() => setShowCamera(true)} title="Scan label QR with camera"
              className="shrink-0 rounded-lg border border-blue-300 bg-blue-50 px-3 text-blue-700"><Camera className="h-4 w-4" /></button>
          } />
        {lastRead && (
          <p className={`rounded-lg px-3 py-2 text-xs font-medium ${lastRead.tone === "ok" ? "bg-emerald-100 text-emerald-800" : lastRead.tone === "warn" ? "bg-amber-100 text-amber-800" : "bg-white text-slate-600 border border-slate-200"}`}>
            {lastRead.text}
          </p>
        )}
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} className="h-4 w-4 rounded" />
          Move to the next unencoded part number after each tag
        </label>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find part number…"
            autoComplete="off" spellCheck={false}
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-base sm:text-sm outline-none focus:border-slate-500" />
        </div>
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none">
          <option value="">All projects</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="grid grid-cols-2 rounded-lg border border-slate-300 overflow-hidden text-xs font-medium">
          <button onClick={() => setOnlyPending(true)} className={`py-2 ${onlyPending ? "bg-indigo-600 text-white" : "bg-white text-slate-600"}`}>Not encoded</button>
          <button onClick={() => setOnlyPending(false)} className={`py-2 ${!onlyPending ? "bg-indigo-600 text-white" : "bg-white text-slate-600"}`}>All</button>
        </div>
      </div>

      {/* List */}
      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-50 max-h-[60vh] overflow-y-auto">
        {list.length === 0 && <p className="py-10 text-center text-sm text-slate-400">{onlyPending ? "All tags in this list are encoded 🎉" : "No assets"}</p>}
        {list.slice(0, 300).map((a) => {
          const enc = isEncoded(a);
          return (
            <button key={a.id} onClick={() => { setSelectedId(a.id); setLastRead(null); window.scrollTo?.({ top: 0 }); document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" }); }}
              className={`flex w-full items-center gap-3 px-4 py-3 text-left ${a.id === selectedId ? "bg-indigo-50" : "hover:bg-slate-50"}`}>
              {enc ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" /> : <Circle className="h-4 w-4 shrink-0 text-slate-300" />}
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-800">{a.uuid}</p>
                <p className="truncate text-[11px] text-slate-400">{a.name} · {a.location}</p>
              </div>
              <span className="hidden sm:block font-mono text-[11px] text-slate-400">{epcOf(a)?.epc}</span>
            </button>
          );
        })}
        {list.length > 300 && <p className="py-2 text-center text-[11px] text-slate-400">Showing 300 of {list.length} — search to narrow</p>}
      </div>

      <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
        <Tags className="h-3.5 w-3.5" /> Each tag stores the part number as text, so it reads back as e.g. U546-01 in any RFID app.
      </p>
    </div>
  );
}
