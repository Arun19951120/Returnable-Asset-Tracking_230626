import type { Asset, AssetCycle, Location } from "./types";
import { fetchAll, addDocument, updateDocument } from "./storage";

/**
 * Cycle tracking — shared so EVERY check-in / check-out path keeps the cycle
 * count in step, not just the Asset Movement screen.
 *
 * A cycle is one full round trip: dispatched from a "home" (a Master Warehouse)
 * → out to the field → back home. It starts on check-out from a home and
 * completes on check-in back at a home (or at the location the cycle started
 * from). Completing a cycle increments the asset's `cycleCount`.
 */

/** Names of every location flagged as a Master Warehouse. */
export function masterWarehouseNames(locations: Location[]): Set<string> {
  return new Set(locations.filter((l) => l.isMasterWarehouse).map((l) => l.name));
}

type MinAsset = Pick<Asset, "id" | "name" | "cycleCount">;

/**
 * Call after a check-OUT movement is recorded. If the asset was dispatched
 * from a home and isn't already on an open cycle, begin a new cycle.
 */
export async function startCycleOnCheckout(
  asset: MinAsset,
  fromLocation: string,
  locations: Location[],
): Promise<boolean> {
  if (!masterWarehouseNames(locations).has(fromLocation)) return false;
  const cycles = await fetchAll<AssetCycle>("asset_cycles");
  if (cycles.some((c) => c.assetId === asset.id && c.status === "Active")) return false; // already open
  const cycleNumber = cycles.filter((c) => c.assetId === asset.id).length + 1;
  await addDocument("asset_cycles", {
    assetId: asset.id,
    assetName: asset.name,
    cycleNumber,
    startedAt: new Date().toISOString(),
    locationsVisited: [fromLocation],
    status: "Active",
  });
  return true;
}

/**
 * Call after a check-IN movement is recorded. If the asset arrived back at a
 * home (or where its cycle began), close the open cycle and bump `cycleCount`.
 * Otherwise just record the visited location on the open cycle.
 * Returns true when a cycle was completed (useful for a "cycle completed" toast).
 */
export async function completeCycleOnCheckin(
  asset: MinAsset,
  toLocation: string,
  locations: Location[],
): Promise<boolean> {
  const cycles = await fetchAll<AssetCycle>("asset_cycles");
  const active = cycles.find((c) => c.assetId === asset.id && c.status === "Active");
  if (!active) return false;

  const homes = masterWarehouseNames(locations);
  const origin = active.locationsVisited[0];
  const isHome = homes.has(toLocation) || origin === toLocation;

  if (!isHome) {
    // still out — just log the stop so the cycle's path stays complete
    if (!active.locationsVisited.includes(toLocation)) {
      await updateDocument("asset_cycles", active.id, {
        locationsVisited: [...active.locationsVisited, toLocation],
      });
    }
    return false;
  }

  const durationDays = Math.round((Date.now() - new Date(active.startedAt).getTime()) / 86_400_000);
  const locs = active.locationsVisited.includes(toLocation)
    ? active.locationsVisited
    : [...active.locationsVisited, toLocation];
  await updateDocument("asset_cycles", active.id, {
    status: "Completed", completedAt: new Date().toISOString(), durationDays, locationsVisited: locs,
  });
  await updateDocument("assets", asset.id, { cycleCount: (asset.cycleCount ?? 0) + 1 });
  return true;
}
