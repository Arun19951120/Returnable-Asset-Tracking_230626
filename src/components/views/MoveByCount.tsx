"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchAll, addDocument, updateDocument, logAudit } from "@/lib/storage";
import type { Asset, Location, Project } from "@/lib/types";
import { useAuth } from "@/lib/auth-context";
import { applyMovementCycle, homeLocations } from "@/lib/cycles";
import { useCodeIndex, scanFeedback, type TagSource } from "@/lib/rfid";
import { generateAssetsDC } from "@/lib/dc";
import TagScanInput from "@/components/ui/TagScanInput";
import { toast } from "sonner";
import { ArrowRight, LogOut, LogIn, Loader2, Minus, Plus, Package, ScanLine, X, FileText } from "lucide-react";

type Mode = "dispatch" | "receive";

interface ProductRow {
  key: string;            // name + projectId
  name: string;
  projectId: string;
  units: Asset[];         // eligible units (oldest first)
  available: number;
}

export default function MoveByCount() {
  const { profile } = useAuth();
  const [assets, setAssets]       = useState<Asset[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [projects, setProjects]   = useState<Project[]>([]);
  const [loading, setLoading]     = useState(true);

  const [mode, setMode]   = useState<Mode>("dispatch");
  const [fromLoc, setFrom] = useState("");
  const [toLoc, setTo]     = useState("");
  const [qty, setQty]      = useState<Record<string, number>>({});       // key → quantity to move
  const [sweptUnits, setSweptUnits] = useState<Record<string, string[]>>({}); // key → specific swept asset ids
  const [sweeping, setSweeping] = useState(false);
  const [raiseDC, setRaiseDC] = useState(true);   // dispatch → also print a Delivery Challan
  const [busy, setBusy]    = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetchAll<Asset>("assets"), fetchAll<Location>("locations"), fetchAll<Project>("projects"),
    ]).then(([a, l, p]) => {
      setAssets(a); setLocations(l.filter((x) => x.status === "Active")); setProjects(p);
    }).finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const pm = useMemo(() => Object.fromEntries(projects.map((p) => [p.id, p.name])), [projects]);
  const codeIndex = useCodeIndex(assets);

  // The location whose stock we're acting on: source (dispatch) or the receiving location.
  const scopeLoc = mode === "dispatch" ? fromLoc : toLoc;

  // Eligible units at the scope location, grouped by product (name + project).
  const products: ProductRow[] = useMemo(() => {
    if (!scopeLoc) return [];
    const wantStatus = mode === "dispatch" ? "Available" : "In-Transit";
    const eligible = assets
      .filter((a) => a.location === scopeLoc && a.status === wantStatus)
      .sort((a, b) => (a.createdAt ?? a.lastUpdated ?? "").localeCompare(b.createdAt ?? b.lastUpdated ?? ""));
    const map = new Map<string, ProductRow>();
    for (const a of eligible) {
      const key = `${a.name}__${a.projectId ?? ""}`;
      if (!map.has(key)) map.set(key, { key, name: a.name, projectId: a.projectId ?? "", units: [], available: 0 });
      const row = map.get(key)!;
      row.units.push(a); row.available++;
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [assets, scopeLoc, mode]);

  const totalToMove = Object.values(qty).reduce((s, n) => s + (n || 0), 0);

  function setQ(key: string, n: number, max: number) {
    setQty((q) => ({ ...q, [key]: Math.max(0, Math.min(max, n)) }));
  }

  // ── RFID sweep: unique tags resolve to specific units; tally per product and
  //    remember which units were seen so we move exactly those (reconciliation).
  function handleSweep(codes: string[], _source: TagSource) {
    if (!scopeLoc) return;
    let matched = 0, elsewhere = 0, unknown = 0;
    setSweptUnits((prev) => {
      const next = { ...prev };
      const nextQty: Record<string, number> = { ...qty };
      for (const code of codes) {
        const a = codeIndex.resolve(code);
        if (!a) { unknown++; continue; }
        const onScope = a.location === scopeLoc && a.status === (mode === "dispatch" ? "Available" : "In-Transit");
        if (!onScope) { elsewhere++; continue; }
        const key = `${a.name}__${a.projectId ?? ""}`;
        const seen = new Set(next[key] ?? []);
        if (!seen.has(a.id)) { seen.add(a.id); matched++; }
        next[key] = [...seen];
        nextQty[key] = (next[key] ?? []).length;
      }
      setQty(nextQty);
      return next;
    });
    scanFeedback(matched > 0 ? "ok" : elsewhere > 0 ? "warn" : "error");
    if (elsewhere || unknown) {
      toast.info(`Swept: ${matched} here${elsewhere ? `, ${elsewhere} elsewhere` : ""}${unknown ? `, ${unknown} unknown` : ""}`);
    }
  }

  function reset() { setQty({}); setSweptUnits({}); }

  async function run() {
    if (mode === "dispatch" && (!fromLoc || !toLoc)) { toast.error("Choose both From and To locations"); return; }
    if (mode === "receive" && !toLoc) { toast.error("Choose the receiving location"); return; }
    if (mode === "dispatch" && fromLoc === toLoc) { toast.error("From and To must differ"); return; }
    if (totalToMove === 0) { toast.error("Enter a quantity for at least one product"); return; }

    setBusy(true);
    try {
      const now = () => new Date().toISOString();
      let moved = 0;
      const dispatched: Asset[] = [];   // units moved on a dispatch — for the Delivery Challan
      for (const row of products) {
        const n = qty[row.key] || 0;
        if (n <= 0) continue;
        // Prefer the exact units swept by RFID; top up with oldest eligible if needed.
        const swept = (sweptUnits[row.key] ?? []).map((id) => row.units.find((u) => u.id === id)).filter(Boolean) as Asset[];
        const rest = row.units.filter((u) => !swept.some((s) => s.id === u.id));
        const picked = [...swept, ...rest].slice(0, n);
        const homes = homeLocations(picked[0] ?? { projectId: row.projectId }, projects, locations);

        for (const u of picked) {
          if (mode === "dispatch") {
            await updateDocument("assets", u.id, { status: "In-Transit", location: toLoc, lastUpdated: now() });
            await addDocument("movements", {
              assetId: u.id, assetName: u.name, fromLocation: fromLoc, toLocation: toLoc,
              movementType: "Checkout", status: "In-Transit",
              createdBy: profile?.uid ?? "", createdAt: now(),
            });
            await applyMovementCycle(u, fromLoc, toLoc, homes);
            dispatched.push(u);
          } else {
            await updateDocument("assets", u.id, { status: "Available", location: toLoc, lastUpdated: now() });
            await addDocument("movements", {
              assetId: u.id, assetName: u.name, fromLocation: u.location, toLocation: toLoc,
              movementType: "Checkin", status: "Completed",
              createdBy: profile?.uid ?? "", createdAt: now(), completedBy: profile?.uid ?? "", completedAt: now(),
            });
            await applyMovementCycle(u, u.location, toLoc, homes);
          }
          moved++;
        }
      }
      await logAudit({
        userId: profile?.uid ?? "", userEmail: profile?.email ?? "",
        action: `${mode === "dispatch" ? "Dispatch" : "Receive"} by count: ${moved} unit(s)${mode === "dispatch" ? ` ${fromLoc} → ${toLoc}` : ` at ${toLoc}`}`,
        category: "Asset", details: Object.entries(qty).filter(([, n]) => n > 0).map(([k, n]) => `${k.split("__")[0]}×${n}`).join(", "),
      });
      toast.success(`${moved} unit${moved === 1 ? "" : "s"} ${mode === "dispatch" ? "dispatched" : "received"}`);

      // Raise a Delivery Challan for the dispatched units (count-style: one row
      // per product with quantity), valued per the project's loop cost.
      if (mode === "dispatch" && raiseDC && dispatched.length) {
        try {
          await generateAssetsDC(
            dispatched, fromLoc, toLoc, "Dispatch",
            { lineMode: "cumulative" }, undefined, locations, undefined, profile?.uid, projects,
          );
        } catch { toast.error("Moved, but the Delivery Challan could not be generated"); }
      }

      reset(); load();
    } catch { toast.error("Move failed"); }
    finally { setBusy(false); }
  }

  const locOpts = locations.map((l) => (
    <option key={l.id} value={l.name}>{l.name}{l.isMasterWarehouse ? " ⭐" : ""}</option>
  ));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Move by Count</h1>
        <p className="text-sm text-slate-500">Dispatch or receive assets by quantity — type a number or sweep tags with the handheld.</p>
      </div>

      {/* Mode + locations */}
      <div className="card-bento p-4 space-y-3">
        <div className="flex rounded-lg border border-slate-200 overflow-hidden w-full max-w-xs text-sm font-medium">
          <button onClick={() => { setMode("dispatch"); reset(); }}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 ${mode === "dispatch" ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
            <LogOut className="h-4 w-4" /> Dispatch
          </button>
          <button onClick={() => { setMode("receive"); reset(); }}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 ${mode === "receive" ? "bg-emerald-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
            <LogIn className="h-4 w-4" /> Receive
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          {mode === "dispatch" && (
            <div className="min-w-44">
              <label className="mb-1 block text-xs font-semibold text-slate-600">From</label>
              <select value={fromLoc} onChange={(e) => { setFrom(e.target.value); reset(); }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500">
                <option value="">— select —</option>{locOpts}
              </select>
            </div>
          )}
          {mode === "dispatch" && <ArrowRight className="h-5 w-5 text-slate-400 mb-2" />}
          <div className="min-w-44">
            <label className="mb-1 block text-xs font-semibold text-slate-600">{mode === "dispatch" ? "To" : "Receiving location"}</label>
            <select value={toLoc} onChange={(e) => { setTo(e.target.value); reset(); }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500">
              <option value="">— select —</option>{locOpts}
            </select>
          </div>
        </div>

        {/* RFID sweep */}
        {scopeLoc && (
          <div>
            <button onClick={() => setSweeping((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-100">
              <ScanLine className="h-3.5 w-3.5" /> {sweeping ? "Hide scanner" : "Sweep with RFID / scan tags"}
            </button>
            {sweeping && (
              <div className="mt-2">
                <TagScanInput onCodes={handleSweep} placeholder="Pull the trigger to sweep, or scan a tag…" />
                <p className="mt-1 text-[11px] text-slate-400">Swept tags set each product's quantity and move exactly those units.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Products */}
      {!scopeLoc ? (
        <div className="card-bento p-10 text-center text-sm text-slate-400">
          Select a {mode === "dispatch" ? "From" : "receiving"} location to list its stock.
        </div>
      ) : loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-slate-300" /></div>
      ) : products.length === 0 ? (
        <div className="card-bento p-10 text-center text-sm text-slate-400">
          No {mode === "dispatch" ? "available" : "in-transit"} assets at <strong>{scopeLoc}</strong>.
        </div>
      ) : (
        <div className="card-bento divide-y divide-slate-100">
          {products.map((row) => {
            const n = qty[row.key] || 0;
            return (
              <div key={row.key} className="flex items-center gap-3 px-4 py-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                  <Package className="h-4 w-4 text-slate-500" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">{row.name}</p>
                  <p className="text-xs text-slate-400">
                    {row.available} {mode === "dispatch" ? "available" : "in-transit"}
                    {row.projectId && pm[row.projectId] ? ` · ${pm[row.projectId]}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button onClick={() => setQ(row.key, n - 1, row.available)} disabled={n <= 0}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"><Minus className="h-4 w-4" /></button>
                  <input type="number" min={0} max={row.available} value={n}
                    onChange={(e) => setQ(row.key, +e.target.value, row.available)}
                    className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-center text-sm font-mono outline-none focus:border-slate-500" />
                  <button onClick={() => setQ(row.key, n + 1, row.available)} disabled={n >= row.available}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"><Plus className="h-4 w-4" /></button>
                  <button onClick={() => setQ(row.key, row.available, row.available)}
                    className="rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-500 hover:bg-slate-50">All</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Action bar */}
      {totalToMove > 0 && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-lg">
          <div className="text-sm">
            <span className="font-bold text-slate-900">{totalToMove}</span>{" "}
            <span className="text-slate-500">unit{totalToMove === 1 ? "" : "s"} to {mode === "dispatch" ? `dispatch → ${toLoc}` : `receive at ${toLoc}`}</span>
          </div>
          <div className="flex items-center gap-2">
            {mode === "dispatch" && (
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50">
                <input type="checkbox" checked={raiseDC} onChange={(e) => setRaiseDC(e.target.checked)} className="rounded" />
                <FileText className="h-3.5 w-3.5 text-indigo-500" /> Delivery Challan
              </label>
            )}
            <button onClick={reset} className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><X className="h-4 w-4" /></button>
            <button onClick={run} disabled={busy}
              className={`flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-semibold text-white disabled:opacity-60 ${mode === "dispatch" ? "bg-indigo-600 hover:bg-indigo-700" : "bg-emerald-600 hover:bg-emerald-700"}`}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "dispatch" ? <LogOut className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
              {mode === "dispatch" ? "Dispatch" : "Receive"} {totalToMove}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
