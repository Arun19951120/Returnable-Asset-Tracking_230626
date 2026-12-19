/**
 * Smart Insights — rule-based analysis of the asset fleet.
 *
 * Everything here is pure: give it the collections and a "now", get back
 * risk scores, location utilisation and recommended actions. No network, no AI
 * service — runs in the browser from the same data the rest of the app uses.
 */

import type { Asset, AssetMovement, Location, Project, StockCount } from "./types";

// ─── Settings ────────────────────────────────────────────────────────────────

export interface InsightSettings {
  /** Default days an asset may stay at a customer site when the project has no SLA */
  defaultSlaDays: number;
  /** Days in transit before a movement counts as stuck */
  transitDays: number;
  /** Days without movement before stock counts as idle */
  idleDays: number;
  /** Days without any scan before an asset at a customer / in transit is "likely lost" */
  lostDays: number;
  /** Days after which a location should be stock-counted again */
  countEveryDays: number;
}

export const DEFAULT_INSIGHT_SETTINGS: InsightSettings = {
  defaultSlaDays: 14, transitDays: 3, idleDays: 30, lostDays: 60, countEveryDays: 30,
};

const SETTINGS_KEY = "rspl_insight_settings_v1";

export function loadInsightSettings(): InsightSettings {
  if (typeof window === "undefined") return DEFAULT_INSIGHT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_INSIGHT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_INSIGHT_SETTINGS;
  } catch { return DEFAULT_INSIGHT_SETTINGS; }
}

export function saveInsightSettings(s: InsightSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

// ─── Types ───────────────────────────────────────────────────────────────────

export type RiskLevel = "critical" | "high" | "medium";
export type RiskKind = "overdue" | "transit" | "missing" | "flagged";

export interface AssetRisk {
  asset: Asset;
  level: RiskLevel;
  score: number;             // 0–100, higher = more urgent
  kinds: RiskKind[];
  reasons: string[];
  location: string;
  days: number;              // days at current location / in transit
  slaDays?: number;
}

export interface LocationStats {
  name: string;
  type: string;
  isWarehouse: boolean;
  onHand: number;            // assets recorded here (not in transit)
  idle: number;              // on hand and not moved for idleDays
  idlePct: number;
  avgDwellDays: number;
  oldestDays: number;
  overdue: number;
  inbound: number;           // in transit towards this location
  dwellBuckets: [number, number, number, number, number]; // ≤7, 8–14, 15–30, 31–60, >60 days
  lastCountAt?: string;
  lastCountMissing?: number;
  daysSinceCount?: number;
}

export interface FleetStats {
  total: number;
  inService: number;         // not retired / lost
  movedLast30: number;
  utilisationPct: number;    // moved in last 30 days ÷ in service
  idle: number;
  idlePct: number;
  neverMoved: number;
  atCustomers: number;
  inTransit: number;
  avgTurnaroundDays: number | null;
  medianTurnaroundDays: number | null;
  completedRoundTrips: number;
  tripsLast30: number;
}

export interface Recommendation {
  id: string;
  severity: RiskLevel | "info";
  title: string;
  detail: string;
  count: number;
  action?: { tab: string; navKey?: string; label: string };
}

export interface Insights {
  generatedAt: string;
  settings: InsightSettings;
  risks: AssetRisk[];
  riskCounts: Record<RiskLevel, number> & Record<RiskKind, number>;
  locations: LocationStats[];
  fleet: FleetStats;
  recommendations: Recommendation[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const ts = (iso?: string) => (iso ? Date.parse(iso) || 0 : 0);
const daysBetween = (from: number, to: number) => Math.max(0, Math.floor((to - from) / DAY));
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round1 = (n: number) => Math.round(n * 10) / 10;
const LEVEL_RANK: Record<RiskLevel, number> = { critical: 3, high: 2, medium: 1 };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function isWarehouseLoc(l?: Location) {
  if (!l) return false;
  return !!l.isMasterWarehouse || /warehouse|hub|depot|yard/i.test(`${l.type ?? ""} ${l.name}`);
}

// ─── Engine ──────────────────────────────────────────────────────────────────

export function computeInsights(input: {
  assets: Asset[];
  movements: AssetMovement[];
  locations: Location[];
  projects: Project[];
  stockCounts?: StockCount[];
  now?: Date;
  settings?: InsightSettings;
}): Insights {
  const now = (input.now ?? new Date()).getTime();
  const S = input.settings ?? DEFAULT_INSIGHT_SETTINGS;
  const locByName = new Map(input.locations.map((l) => [l.name, l]));
  const projById = new Map(input.projects.map((p) => [p.id, p]));
  const isWh = (name: string) => isWarehouseLoc(locByName.get(name));

  // Movements per asset, oldest first
  const movesByAsset = new Map<string, AssetMovement[]>();
  for (const m of input.movements) {
    const list = movesByAsset.get(m.assetId) ?? [];
    list.push(m);
    movesByAsset.set(m.assetId, list);
  }
  for (const list of movesByAsset.values()) list.sort((a, b) => ts(a.createdAt) - ts(b.createdAt));

  // Latest stock count per location
  const lastCount = new Map<string, StockCount>();
  for (const c of input.stockCounts ?? []) {
    const prev = lastCount.get(c.location);
    if (!prev || ts(c.completedAt) > ts(prev.completedAt)) lastCount.set(c.location, c);
  }

  const inService = input.assets.filter((a) => a.status !== "Retired");
  const risks: AssetRisk[] = [];
  const dwellOf = new Map<string, number>();
  const lastMoveOf = new Map<string, number>();
  const turnarounds: number[] = [];
  let movedLast30 = 0, neverMoved = 0, tripsLast30 = 0;

  for (const a of inService) {
    const moves = movesByAsset.get(a.id) ?? [];
    const last = moves[moves.length - 1];
    const lastMoveAt = last ? Math.max(ts(last.completedAt), ts(last.createdAt)) : 0;
    lastMoveOf.set(a.id, lastMoveAt || ts(a.createdAt));
    if (!moves.length) neverMoved++;
    if (lastMoveAt && now - lastMoveAt <= 30 * DAY) movedLast30++;
    tripsLast30 += moves.filter((m) => now - ts(m.createdAt) <= 30 * DAY).length;

    // Round trips: warehouse → customer, later customer → warehouse
    let outAt: number | null = null;
    for (const m of moves) {
      const done = ts(m.completedAt) || ts(m.createdAt);
      if (isWh(m.fromLocation) && !isWh(m.toLocation)) outAt = done;
      else if (outAt !== null && !isWh(m.fromLocation) && isWh(m.toLocation)) {
        turnarounds.push((done - outAt) / DAY);
        outAt = null;
      }
    }

    // When did it arrive where it is now (or start travelling)?
    let since: number;
    if (a.status === "In-Transit") {
      const open = [...moves].reverse().find((m) => m.status === "In-Transit");
      since = ts(open?.createdAt) || ts(a.lastUpdated) || ts(a.createdAt);
    } else {
      const arrival = [...moves].reverse().find((m) => m.toLocation === a.location && m.status === "Completed");
      since = ts(arrival?.completedAt) || ts(arrival?.createdAt) || ts(a.createdAt);
    }
    const days = daysBetween(since, now);
    dwellOf.set(a.id, days);

    // ── Risk rules ──
    const reasons: string[] = [];
    const kinds: RiskKind[] = [];
    let level: RiskLevel | null = null;
    const bump = (l: RiskLevel) => { if (!level || LEVEL_RANK[l] > LEVEL_RANK[level]) level = l; };
    const sla = projById.get(a.projectId ?? "")?.slaDays || S.defaultSlaDays;

    if (a.status === "In-Transit" && days > S.transitDays) {
      const open = [...moves].reverse().find((m) => m.status === "In-Transit");
      kinds.push("transit");
      reasons.push(`In transit ${plural(days, "day")}${open ? ` (${open.fromLocation} → ${open.toLocation})` : ""}, limit ${S.transitDays}`);
      bump(days > S.lostDays ? "critical" : days > S.transitDays * 2 ? "high" : "medium");
    }
    if (a.status !== "In-Transit" && a.status !== "Lost" && !isWh(a.location) && days > sla) {
      kinds.push("overdue");
      reasons.push(`At ${a.location} for ${plural(days, "day")} — SLA ${sla}`);
      bump(days > S.lostDays ? "critical" : days > sla * 2 ? "high" : "medium");
    }
    const count = lastCount.get(a.location);
    if (count && count.missingIds?.includes(a.id) && lastMoveAt < ts(count.completedAt)) {
      kinds.push("missing");
      reasons.push(`Not found in stock count at ${a.location} on ${new Date(count.completedAt).toLocaleDateString("en-IN")}`);
      bump("high");
    }
    if (a.status === "Lost") {
      kinds.push("flagged"); reasons.push("Marked Lost"); bump("critical");
    } else if ((a.status === "Damaged" || a.status === "Under Repair") && days > S.idleDays) {
      kinds.push("flagged"); reasons.push(`${a.status} for ${plural(days, "day")}`); bump("medium");
    }

    if (level) {
      const lv = level as RiskLevel;
      const base = lv === "critical" ? 80 : lv === "high" ? 60 : 35;
      const score = Math.min(100, Math.round(base + Math.min(19, days / 10) + (kinds.length - 1) * 5));
      risks.push({ asset: a, level: lv, score, kinds, reasons, location: a.location, days, slaDays: sla });
    }
  }
  risks.sort((x, y) => y.score - x.score || y.days - x.days);

  const riskCounts = {
    critical: 0, high: 0, medium: 0, overdue: 0, transit: 0, missing: 0, flagged: 0,
  } as Insights["riskCounts"];
  for (const r of risks) {
    riskCounts[r.level]++;
    r.kinds.forEach((k) => riskCounts[k]++);
  }

  // ── Locations ──
  const names = new Set<string>([...input.locations.filter((l) => l.status !== "Inactive").map((l) => l.name), ...inService.map((a) => a.location)]);
  const riskById = new Map(risks.map((r) => [r.asset.id, r]));
  const locations: LocationStats[] = [...names].map((name) => {
    const loc = locByName.get(name);
    const here = inService.filter((a) => a.location === name && a.status !== "In-Transit");
    const dwell = here.map((a) => dwellOf.get(a.id) ?? 0);
    const idle = here.filter((a) => now - (lastMoveOf.get(a.id) ?? 0) > S.idleDays * DAY).length;
    const buckets: LocationStats["dwellBuckets"] = [0, 0, 0, 0, 0];
    dwell.forEach((d) => { buckets[d <= 7 ? 0 : d <= 14 ? 1 : d <= 30 ? 2 : d <= 60 ? 3 : 4]++; });
    const inbound = inService.filter((a) => a.status === "In-Transit" &&
      (movesByAsset.get(a.id) ?? []).some((m) => m.status === "In-Transit" && m.toLocation === name)).length;
    const c = lastCount.get(name);
    return {
      name, type: loc?.type ?? "", isWarehouse: isWarehouseLoc(loc),
      onHand: here.length, idle, idlePct: here.length ? Math.round((idle / here.length) * 100) : 0,
      avgDwellDays: dwell.length ? round1(dwell.reduce((s, d) => s + d, 0) / dwell.length) : 0,
      oldestDays: dwell.length ? Math.max(...dwell) : 0,
      overdue: here.filter((a) => riskById.get(a.id)?.kinds.includes("overdue")).length,
      inbound, dwellBuckets: buckets,
      lastCountAt: c?.completedAt, lastCountMissing: c?.missing,
      daysSinceCount: c ? daysBetween(ts(c.completedAt), now) : undefined,
    };
  }).sort((a, b) => Number(b.isWarehouse) - Number(a.isWarehouse) || b.onHand - a.onHand);

  // ── Fleet ──
  const live = inService.filter((a) => a.status !== "Lost");
  const idleTotal = locations.reduce((s, l) => s + l.idle, 0);
  const fleet: FleetStats = {
    total: input.assets.length,
    inService: live.length,
    movedLast30,
    utilisationPct: live.length ? Math.round((movedLast30 / live.length) * 100) : 0,
    idle: idleTotal,
    idlePct: live.length ? Math.round((idleTotal / live.length) * 100) : 0,
    neverMoved,
    atCustomers: live.filter((a) => a.status !== "In-Transit" && !isWh(a.location)).length,
    inTransit: live.filter((a) => a.status === "In-Transit").length,
    avgTurnaroundDays: turnarounds.length ? round1(turnarounds.reduce((s, d) => s + d, 0) / turnarounds.length) : null,
    medianTurnaroundDays: turnarounds.length ? round1(median(turnarounds)!) : null,
    completedRoundTrips: turnarounds.length,
    tripsLast30,
  };

  // ── Recommendations ──
  const recs: Recommendation[] = [];
  for (const l of locations.filter((x) => x.overdue > 0)) {
    const lr = risks.filter((r) => r.location === l.name && r.kinds.includes("overdue"));
    const crit = lr.filter((r) => r.level === "critical").length;
    recs.push({
      id: `recover-${l.name}`, severity: crit ? "critical" : "high", count: l.overdue,
      title: `Recover ${plural(l.overdue, "overdue asset")} from ${l.name}`,
      detail: `Oldest has been there ${plural(l.oldestDays, "day")}${crit ? `; ${crit} past the ${S.lostDays}-day likely-lost mark` : ""}. Raise a pickup or confirm with the site.`,
      action: { tab: "pickups", label: "Raise pickup" },
    });
  }
  if (riskCounts.transit) {
    const oldest = Math.max(...risks.filter((r) => r.kinds.includes("transit")).map((r) => r.days));
    recs.push({
      id: "transit", severity: oldest > S.lostDays ? "critical" : "high", count: riskCounts.transit,
      title: `Close ${plural(riskCounts.transit, "shipment")} stuck in transit`,
      detail: `In transit longer than ${S.transitDays} days (oldest ${plural(oldest, "day")}). Check them in at the destination or investigate the delivery.`,
      action: { tab: "movements", navKey: "checkin", label: "Check in" },
    });
  }
  if (riskCounts.missing) {
    recs.push({
      id: "missing", severity: "high", count: riskCounts.missing,
      title: `Trace ${plural(riskCounts.missing, "asset")} missing in the last stock count`,
      detail: "Not found during the most recent count and not moved since. Recount or mark them lost.",
      action: { tab: "stockcount", label: "Recount" },
    });
  }
  for (const l of locations.filter((x) => x.onHand > 0 && (x.daysSinceCount === undefined || x.daysSinceCount > S.countEveryDays))) {
    recs.push({
      id: `count-${l.name}`, severity: "info", count: l.onHand,
      title: `Stock-count ${l.name}`,
      detail: l.daysSinceCount === undefined
        ? `Never counted — ${plural(l.onHand, "asset")} recorded there.`
        : `Last counted ${plural(l.daysSinceCount, "day")} ago (target every ${S.countEveryDays}).`,
      action: { tab: "stockcount", label: "Start count" },
    });
  }
  for (const l of locations.filter((x) => x.isWarehouse && x.idle >= 20 && x.idlePct >= 50)) {
    recs.push({
      id: `idle-${l.name}`, severity: "medium", count: l.idle,
      title: `${plural(l.idle, "asset")} idle at ${l.name}`,
      detail: `${l.idlePct}% of stock there hasn't moved in ${S.idleDays}+ days. Redeploy to projects with demand, or hold back new purchases.`,
      action: { tab: "transfers", label: "Plan transfer" },
    });
  }
  if (neverMoved > 0 && neverMoved >= Math.max(10, live.length * 0.1)) {
    recs.push({
      id: "never", severity: "info", count: neverMoved,
      title: `${plural(neverMoved, "asset")} never dispatched`,
      detail: `${Math.round((neverMoved / Math.max(1, live.length)) * 100)}% of the fleet has no movement since registration.`,
      action: { tab: "assets", label: "View inventory" },
    });
  }
  const sevRank = { critical: 4, high: 3, medium: 2, info: 1 } as const;
  recs.sort((a, b) => sevRank[b.severity] - sevRank[a.severity] || b.count - a.count);

  return {
    generatedAt: new Date(now).toISOString(), settings: S,
    risks, riskCounts, locations, fleet, recommendations: recs,
  };
}

// ─── Navigation helper (views can ask the shell to switch tabs) ──────────────

export const NAVIGATE_EVENT = "app:navigate";
export function navigateTo(tab: string, navKey?: string) {
  window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { tab, navKey } }));
}
