/**
 * Where Beacon's light may stand on Dust Valley (sim/beacon/map.ts): down the middle of the valley, as far from the
 * base as from the town — the north ridge, the north junction, the ruins' edge, the crossroads, the compound's gate
 * and the villa's yard.
 */
import type { MapBuilder } from "../builder";

/** The spots, by name: where each lantern stands (tile centres, open floor under open sky). */
export const BEACON_SPOTS: readonly (readonly [name: string, x: number, y: number])[] = [
  ["North ridge", 93.5, 13.5],
  ["North junction", 93.5, 27.5],
  ["Ruins", 96.5, 40.5],
  ["Crossroads", 94.5, 63.5],
  ["Compound gate", 93.5, 83.5],
  ["Villa yard", 100.5, 91.5],
];

export function beacons(b: MapBuilder): void {
  for (const [name, x, y] of BEACON_SPOTS) b.entity("beacon", x, y, 0, { name });
}
