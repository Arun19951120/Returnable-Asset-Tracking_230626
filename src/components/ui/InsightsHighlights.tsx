"use client";

import { useInsights } from "@/lib/useInsights";
import { navigateTo } from "@/lib/insights";
import { Radar, ArrowRight, AlertOctagon, Hourglass, Truck, Gauge, Loader2 } from "lucide-react";

/** Dashboard card: the headline numbers and top actions from Smart Insights. */
export default function InsightsHighlights() {
  const { data, loading } = useInsights();

  if (loading || !data) {
    return <div className="panel flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>;
  }
  const { riskCounts: rc, fleet } = data;
  const atRisk = rc.critical + rc.high + rc.medium;
  const top = data.recommendations.filter((r) => r.severity !== "info").slice(0, 3);
  const sev = { critical: "bg-red-600", high: "bg-indigo-600", medium: "bg-amber-500", info: "bg-slate-400" } as const;

  const stats = [
    { label: "At risk",        value: atRisk,              sub: `${rc.critical} critical`, icon: AlertOctagon, warn: rc.critical > 0 },
    { label: "Overdue",        value: rc.overdue,          sub: "at customer sites",      icon: Hourglass,    warn: rc.overdue > 0 },
    { label: "Stuck transit",  value: rc.transit,          sub: `> ${data.settings.transitDays} days`, icon: Truck, warn: rc.transit > 0 },
    { label: "Utilisation",    value: `${fleet.utilisationPct}%`, sub: `30 days · ${fleet.idlePct}% idle`, icon: Gauge, warn: fleet.utilisationPct < 20 },
  ];

  return (
    <section className="panel overflow-hidden" aria-labelledby="dash-insights">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-indigo-600 text-white"><Radar className="h-4 w-4" /></span>
          <h2 id="dash-insights" className="font-semibold text-slate-900">Smart Insights</h2>
        </div>
        <button onClick={() => navigateTo("insights")} className="flex items-center gap-1 text-sm font-semibold text-indigo-700 hover:text-indigo-800">
          Open <ArrowRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-2 divide-slate-200 border-b border-slate-200 lg:grid-cols-4 lg:divide-x">
        {stats.map(({ label, value, sub, icon: Icon, warn }) => (
          <div key={label} className="flex items-center gap-3 px-5 py-4 [&:nth-child(-n+2)]:border-b lg:[&:nth-child(-n+2)]:border-b-0 border-slate-200">
            <Icon className={`h-5 w-5 shrink-0 ${warn ? "text-red-600" : "text-slate-400"}`} />
            <div className="min-w-0">
              <p className="text-2xl font-semibold leading-none tabular-nums text-slate-900">{value}</p>
              <p className="mt-1 text-xs text-slate-500"><span className="font-medium text-slate-700">{label}</span><span className="hidden sm:inline"> · {sub}</span></p>
            </div>
          </div>
        ))}
      </div>
      {top.length > 0 ? (
        <ul className="divide-y divide-slate-100">
          {top.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-5 py-3">
              <span className={`h-2 w-2 shrink-0 rounded-full ${sev[r.severity]}`} aria-hidden />
              <p className="min-w-0 flex-1 truncate text-sm text-slate-800">{r.title}</p>
              {r.action && (
                <button onClick={() => navigateTo(r.action!.tab, r.action!.navKey)}
                  className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">
                  {r.action.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-slate-500">No urgent actions — fleet is on track.</p>
      )}
    </section>
  );
}
