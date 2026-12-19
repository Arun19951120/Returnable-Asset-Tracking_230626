"use client";

import { useMemo, useState } from "react";
import { useInsights } from "@/lib/useInsights";
import {
  navigateTo, saveInsightSettings, DEFAULT_INSIGHT_SETTINGS,
  type InsightSettings, type RiskLevel, type RiskKind, type Recommendation, type LocationStats,
} from "@/lib/insights";
import {
  AlertOctagon, Truck, Hourglass, Gauge, PackageX, Timer, RefreshCw, SlidersHorizontal,
  Download, ArrowRight, MapPin, Loader2, Info, X, Warehouse, Building2,
} from "lucide-react";

const LEVEL_STYLE: Record<RiskLevel | "info", { bar: string; chip: string; label: string }> = {
  critical: { bar: "bg-red-600",    chip: "bg-red-50 text-red-700 ring-red-200",       label: "Critical" },
  high:     { bar: "bg-indigo-600", chip: "bg-indigo-50 text-indigo-700 ring-indigo-200", label: "High" },
  medium:   { bar: "bg-amber-500",  chip: "bg-amber-50 text-amber-800 ring-amber-200", label: "Medium" },
  info:     { bar: "bg-slate-400",  chip: "bg-slate-100 text-slate-700 ring-slate-200", label: "Info" },
};
const KIND_LABEL: Record<RiskKind, string> = { overdue: "Overdue", transit: "In transit", missing: "Missing", flagged: "Flagged" };
const BUCKETS = ["≤7d", "8–14d", "15–30d", "31–60d", ">60d"];
const BUCKET_CLS = ["bg-emerald-500", "bg-emerald-300", "bg-amber-300", "bg-indigo-400", "bg-red-500"];

export default function SmartInsights() {
  const { data, loading, refresh } = useInsights();
  const [level, setLevel] = useState<RiskLevel | "all">("all");
  const [kind, setKind] = useState<RiskKind | "all">("all");
  const [loc, setLoc] = useState("");
  const [limit, setLimit] = useState(40);
  const [showSettings, setShowSettings] = useState(false);

  const risks = useMemo(() => (data?.risks ?? []).filter((r) =>
    (level === "all" || r.level === level) && (kind === "all" || r.kinds.includes(kind)) && (!loc || r.location === loc)),
  [data, level, kind, loc]);

  if (loading && !data) {
    return <div className="flex h-60 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;
  }
  if (!data) return null;
  const { fleet, riskCounts } = data;
  const atRisk = riskCounts.critical + riskCounts.high + riskCounts.medium;

  function exportCsv() {
    const head = ["Part No", "Name", "Location", "Level", "Score", "Days", "Issues", "Details"];
    const rows = risks.map((r) => [r.asset.uuid, r.asset.name, r.location, r.level, String(r.score), String(r.days), r.kinds.join(" + "), r.reasons.join("; ")]);
    const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    const url = URL.createObjectURL(new Blob([[head, ...rows].map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `asset-risk-register_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Smart Insights</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Loss &amp; overdue risk and fleet utilisation, calculated from live movements ·
            updated {new Date(data.generatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={refresh} className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /><span className="hidden sm:inline">Refresh</span>
          </button>
          <button onClick={() => setShowSettings(true)} className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <SlidersHorizontal className="h-4 w-4" /><span className="hidden sm:inline">Rules</span>
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi icon={AlertOctagon} tone="red" label="Assets at risk" value={atRisk}
          sub={<><b className="text-red-700">{riskCounts.critical}</b> critical · {riskCounts.high} high · {riskCounts.medium} med</>} />
        <Kpi icon={Hourglass} tone="rust" label="Overdue at customers" value={riskCounts.overdue}
          sub={`of ${fleet.atCustomers} at customer sites`} />
        <Kpi icon={Truck} tone="rust" label="Stuck in transit" value={riskCounts.transit}
          sub={`> ${data.settings.transitDays} days · ${fleet.inTransit} in transit`} />
        <Kpi icon={Gauge} tone="steel" label="Utilisation (30 days)" value={`${fleet.utilisationPct}%`}
          sub={`${fleet.movedLast30} of ${fleet.inService} assets moved`} />
        <Kpi icon={PackageX} tone="slate" label="Idle stock" value={`${fleet.idlePct}%`}
          sub={`${fleet.idle} idle > ${data.settings.idleDays} days`} />
        <Kpi icon={Timer} tone="slate" label="Avg turnaround" value={fleet.avgTurnaroundDays !== null ? `${fleet.avgTurnaroundDays}d` : "—"}
          sub={fleet.completedRoundTrips ? `median ${fleet.medianTurnaroundDays}d · ${fleet.completedRoundTrips} round trips` : "no completed round trips yet"} />
      </div>

      {/* Recommendations */}
      <section aria-labelledby="recs">
        <h2 id="recs" className="mb-3 text-base font-semibold text-slate-900">Recommended actions</h2>
        {data.recommendations.length === 0
          ? <p className="panel p-6 text-sm text-slate-500">Nothing needs attention right now.</p>
          : <div className="grid gap-3 md:grid-cols-2">{data.recommendations.map((r) => <RecCard key={r.id} r={r} />)}</div>}
      </section>

      <div className="grid gap-6 xl:grid-cols-5">
        {/* Risk register */}
        <section className="panel overflow-hidden xl:col-span-3" aria-labelledby="register">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <h2 id="register" className="text-base font-semibold text-slate-900">Risk register <span className="text-slate-500 font-normal">({risks.length})</span></h2>
            <button onClick={exportCsv} className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
              <Download className="h-4 w-4" /> CSV
            </button>
          </div>
          <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-2.5">
            {(["all", "critical", "high", "medium"] as const).map((l) => (
              <Chip key={l} on={level === l} onClick={() => setLevel(l)}>
                {l === "all" ? "All levels" : `${LEVEL_STYLE[l].label} ${riskCounts[l]}`}
              </Chip>
            ))}
            <span className="w-px bg-slate-200" aria-hidden />
            {(["all", "overdue", "transit", "missing", "flagged"] as const).map((k) => (
              (k === "all" || riskCounts[k] > 0) && (
                <Chip key={k} on={kind === k} onClick={() => setKind(k)}>{k === "all" ? "All issues" : `${KIND_LABEL[k]} ${riskCounts[k]}`}</Chip>
              )
            ))}
            <select value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="Location"
              className="ml-auto rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs">
              <option value="">All locations</option>
              {data.locations.map((l) => <option key={l.name} value={l.name}>{l.name}</option>)}
            </select>
          </div>
          <ul className="divide-y divide-slate-100">
            {risks.length === 0 && <li className="px-4 py-10 text-center text-sm text-slate-500">No assets match these filters</li>}
            {risks.slice(0, limit).map((r) => (
              <li key={r.asset.id} className="flex items-start gap-3 px-4 py-3">
                <span className={`mt-1 h-9 w-1 shrink-0 rounded-full ${LEVEL_STYLE[r.level].bar}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-sm font-semibold text-slate-900">{r.asset.uuid}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${LEVEL_STYLE[r.level].chip}`}>{LEVEL_STYLE[r.level].label}</span>
                    <span className="flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3" />{r.location}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">{r.reasons.join(" · ")}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-lg font-semibold tabular-nums text-slate-900 leading-none">{r.days}<span className="text-xs font-medium text-slate-500">d</span></p>
                  <div className="mt-1.5 h-1 w-12 rounded-full bg-slate-100" title={`Risk score ${r.score}`}>
                    <div className={`h-full rounded-full ${LEVEL_STYLE[r.level].bar}`} style={{ width: `${r.score}%` }} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {risks.length > limit && (
            <button onClick={() => setLimit((l) => l + 40)} className="w-full border-t border-slate-100 py-3 text-sm font-medium text-indigo-700 hover:bg-slate-50">
              Show more ({risks.length - limit} left)
            </button>
          )}
        </section>

        {/* Locations */}
        <section className="space-y-3 xl:col-span-2" aria-labelledby="locs">
          <div className="flex items-center justify-between">
            <h2 id="locs" className="text-base font-semibold text-slate-900">Utilisation by location</h2>
            <div className="hidden sm:flex items-center gap-2 text-[10px] text-slate-500">
              {BUCKETS.map((b, i) => <span key={b} className="flex items-center gap-1"><span className={`h-2 w-2 rounded-sm ${BUCKET_CLS[i]}`} />{b}</span>)}
            </div>
          </div>
          {data.locations.map((l) => <LocationCard key={l.name} l={l} onOpen={() => setLoc(l.name)} />)}
          <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
            <Info className="h-3.5 w-3.5 shrink-0 mt-px" />
            Bars show how long the assets at each location have been there. Idle = no movement for {data.settings.idleDays}+ days.
          </p>
        </section>
      </div>

      {showSettings && <RulesDialog value={data.settings} onClose={() => setShowSettings(false)}
        onSave={(s) => { saveInsightSettings(s); setShowSettings(false); refresh(); }} />}
    </div>
  );
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

const TONES = {
  red:   "bg-red-50 text-red-700",
  rust:  "bg-indigo-50 text-indigo-700",
  steel: "bg-violet-50 text-violet-700",
  slate: "bg-slate-100 text-slate-700",
} as const;

function Kpi({ icon: Icon, label, value, sub, tone }: {
  icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode; sub: React.ReactNode; tone: keyof typeof TONES;
}) {
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between">
        <p className="kpi-label">{label}</p>
        <span className={`flex h-7 w-7 items-center justify-center rounded-md ${TONES[tone]}`}><Icon className="h-4 w-4" /></span>
      </div>
      <p className="mt-2 text-[28px] font-semibold leading-none tabular-nums text-slate-900">{value}</p>
      <p className="mt-1.5 text-xs text-slate-500">{sub}</p>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${on ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}>
      {children}
    </button>
  );
}

function RecCard({ r }: { r: Recommendation }) {
  const st = LEVEL_STYLE[r.severity];
  return (
    <div className="panel relative flex gap-3 overflow-hidden p-4 pl-5">
      <span className={`absolute inset-y-0 left-0 w-1 ${st.bar}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${st.chip}`}>{st.label}</span>
        </div>
        <p className="mt-1.5 font-semibold text-slate-900">{r.title}</p>
        <p className="mt-0.5 text-sm text-slate-600">{r.detail}</p>
      </div>
      {r.action && (
        <button onClick={() => navigateTo(r.action!.tab, r.action!.navKey)}
          className="self-end shrink-0 flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800">
          {r.action.label} <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function LocationCard({ l, onOpen }: { l: LocationStats; onOpen: () => void }) {
  const total = l.dwellBuckets.reduce((s, n) => s + n, 0);
  const Icon = l.isWarehouse ? Warehouse : Building2;
  return (
    <button onClick={onOpen} className="panel block w-full p-4 text-left hover:border-slate-300">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600"><Icon className="h-4 w-4" /></span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900">{l.name}</p>
            <p className="truncate text-xs text-slate-500">{l.type || (l.isWarehouse ? "Warehouse" : "Site")}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-xl font-semibold tabular-nums text-slate-900 leading-none">{l.onHand}</p>
          <p className="text-[11px] text-slate-500">on hand</p>
        </div>
      </div>
      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img"
        aria-label={BUCKETS.map((b, i) => `${l.dwellBuckets[i]} ${b}`).join(", ")}>
        {total > 0 && l.dwellBuckets.map((n, i) => n > 0 && (
          <div key={i} className={BUCKET_CLS[i]} style={{ width: `${(n / total) * 100}%` }} title={`${n} · ${BUCKETS[i]}`} />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
        <Stat label="Idle" value={`${l.idlePct}%`} warn={l.idlePct >= 50} />
        <Stat label="Avg days" value={l.avgDwellDays} />
        <Stat label="Overdue" value={l.overdue} warn={l.overdue > 0} />
        <Stat label="Inbound" value={l.inbound} />
      </dl>
      <p className="mt-2 text-[11px] text-slate-500">
        {l.lastCountAt ? `Last stock count ${l.daysSinceCount}d ago${l.lastCountMissing ? ` · ${l.lastCountMissing} missing` : ""}` : "Never stock-counted"}
      </p>
    </button>
  );
}

function Stat({ label, value, warn }: { label: string; value: React.ReactNode; warn?: boolean }) {
  return (
    <div className="rounded-md bg-slate-50 py-1.5">
      <dd className={`text-sm font-semibold tabular-nums ${warn ? "text-red-700" : "text-slate-900"}`}>{value}</dd>
      <dt className="text-[10px] text-slate-500">{label}</dt>
    </div>
  );
}

function RulesDialog({ value, onClose, onSave }: { value: InsightSettings; onClose: () => void; onSave: (s: InsightSettings) => void }) {
  const [s, setS] = useState(value);
  const fields: { key: keyof InsightSettings; label: string; hint: string }[] = [
    { key: "defaultSlaDays", label: "Customer-site SLA (days)", hint: "Used when a project has no SLA of its own" },
    { key: "transitDays",    label: "Transit limit (days)",     hint: "Longer counts as stuck in transit" },
    { key: "idleDays",       label: "Idle after (days)",        hint: "No movement for this long = idle stock" },
    { key: "lostDays",       label: "Likely lost after (days)", hint: "Overdue or in transit this long = critical" },
    { key: "countEveryDays", label: "Stock-count every (days)", hint: "Suggest a count when the last one is older" },
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4 animate-backdrop-in" onClick={onClose}>
      <div role="dialog" aria-label="Insight rules" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl animate-dialog-in">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="font-semibold text-slate-900">Insight rules</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-4 p-5">
          {fields.map((f) => (
            <label key={f.key} className="flex items-center justify-between gap-4">
              <span><span className="block text-sm font-medium text-slate-800">{f.label}</span><span className="text-xs text-slate-500">{f.hint}</span></span>
              <input type="number" min={1} max={365} value={s[f.key]}
                onChange={(e) => setS({ ...s, [f.key]: Math.max(1, Number(e.target.value) || 1) })}
                className="w-20 rounded-lg border border-slate-300 px-2 py-2 text-right text-sm tabular-nums" />
            </label>
          ))}
          <p className="text-xs text-slate-500">Saved on this device. Project SLAs set in Projects take priority over the default.</p>
        </div>
        <div className="flex justify-between gap-2 border-t border-slate-200 px-5 py-3">
          <button onClick={() => setS(DEFAULT_INSIGHT_SETTINGS)} className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">Reset</button>
          <button onClick={() => onSave(s)} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Save &amp; recalculate</button>
        </div>
      </div>
    </div>
  );
}
