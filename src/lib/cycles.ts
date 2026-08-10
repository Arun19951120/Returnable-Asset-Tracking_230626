import type { Asset, AssetCycle, AssetMovement, Location, Project } from "./types";
import { fetchAll, addDocument, updateDocument } from "./storage";

/**
 * Cycle tracking.
 *
 * A cycle is one full round trip: the asset leaves its "home" (the project's
 * primary location — usually the Master Warehouse), goes out to the field, and
 * comes back home. The number of completed cycles is therefore just the number
 * of times the asset has ARRIVED home from the field — which we read straight
 * from the movement history. That makes the count correct no matter how each
 * leg was recorded (check-in OR check-out): operators often dispatch the return
 * leg as a check-out, so a count that only reacts to check-ins misses cycles.
 */

/** Names of every location flagged as a Master Warehouse. */
export function masterWarehouseNames(locations: Location[]): Set<string> {
  return new Set(locations.filter((l) => l.isMasterWarehouse).map((l) => l.name));
}

/**
 * The "home" location(s) that begin and end an asset's loop: its project's
 * primary location if it has one, otherwise any Master Warehouse.
 */
export function homeLocations(
  asset: Pick<Asset, "projectId">,
  projects: Project[],
  locations: Location[],
): Set<string> {
  const project = asset.projectId ? projects.find((p) => p.id === asset.projectId) : undefined;
  if (project?.primaryLocation) return new Set([project.primaryLocation]);
  return masterWarehouseNames(locations);
}

/**
 * Completed cycles for one asset, read from its movement history: each time it
 * arrives at a home location from somewhere that isn't home = one completed loop.
 */
export function deriveCycleCount(
  assetId: string,
  movements: AssetMovement[],
  homes: Set<string>,
): number {
  const ms = movements
    .filter((m) => m.assetId === assetId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let n = 0;
  for (const m of ms) {
    if (homes.has(m.toLocation) && !homes.has(m.fromLocation)) n++;
  }
  return n;
}

/**
 * Keep the stored cycle records in step after a movement (any type). Leaving
 * home opens a cycle; arriving home closes it. Purely additive to the derived
 * count above — it exists so the Cycle Report timeline stays populated.
 * Returns true when a cycle was completed (for a "cycle completed" toast).
 */
export async function applyMovementCycle(
  asset: Pick<Asset, "id" | "name">,
  fromLocation: string,
  toLocation: string,
  homes: Set<string>,
): Promise<boolean> {
  const cycles = await fetchAll<AssetCycle>("asset_cycles");
  let active = cycles.find((c) => c.assetId === asset.id && c.status === "Active");
  let completed = false;

  // Arriving home closes the open cycle.
  if (active && homes.has(toLocation) && !homes.has(fromLocation)) {
    const durationDays = Math.round((Date.now() - new Date(active.startedAt).getTime()) / 86_400_000);
    const locs = active.locationsVisited.includes(toLocation)
      ? active.locationsVisited
      : [...active.locationsVisited, toLocation];
    await updateDocument("asset_cycles", active.id, {
      status: "Completed", completedAt: new Date().toISOString(), durationDays, locationsVisited: locs,
    });
    completed = true;
    active = undefined;
  } else if (active && !active.locationsVisited.includes(toLocation)) {
    // still out — record the stop so the cycle's path is complete
    await updateDocument("asset_cycles", active.id, {
      locationsVisited: [...active.locationsVisited, toLocation],
    });
  }

  // Leaving home (with nothing open) starts a new cycle.
  if (!active && homes.has(fromLocation) && !homes.has(toLocation)) {
    const cycleNumber = cycles.filter((c) => c.assetId === asset.id).length + 1;
    await addDocument("asset_cycles", {
      assetId: asset.id, assetName: asset.name, cycleNumber,
      startedAt: new Date().toISOString(), locationsVisited: [fromLocation], status: "Active",
    });
  }

  return completed;
}
