"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchAll } from "./storage";
import type { Asset, AssetMovement, Location, Project, StockCount } from "./types";
import { computeInsights, loadInsightSettings, type Insights, type InsightSettings } from "./insights";

/** Loads the collections Smart Insights needs and computes the analysis. */
export function useInsights() {
  const [data, setData] = useState<Insights | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  const load = useCallback(async (settings?: InsightSettings) => {
    const [assets, movements, locations, projects, stockCounts] = await Promise.all([
      fetchAll<Asset>("assets"), fetchAll<AssetMovement>("movements"), fetchAll<Location>("locations"),
      fetchAll<Project>("projects"), fetchAll<StockCount>("stock_counts").catch(() => [] as StockCount[]),
    ]);
    return computeInsights({ assets, movements, locations, projects, stockCounts, settings: settings ?? loadInsightSettings() });
  }, []);

  useEffect(() => {
    let alive = true;
    load().then((d) => { if (alive) { setData(d); setLoading(false); } });
    return () => { alive = false; };
  }, [load, version]);

  return {
    data, loading,
    refresh: () => { setLoading(true); setVersion((v) => v + 1); },
  };
}
