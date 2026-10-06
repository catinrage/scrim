/**
 * Where Beacon's light may stand on Dust Strike (sim/beacon/map.ts): mid, the catwalk, long and the tunnel mouth — the
 * fair ground between the two spawns —, A site (the defenders' side of it) and lower mid (the attackers').
 */
import type { MapBuilder } from "../builder";

/** The spots, by name: where each lantern stands (tile centres, open floor under open sky). */
export const BEACON_SPOTS: readonly (readonly [name: string, x: number, y: number])[] = [
  ["Mid", 38.5, 33.5],
  ["Catwalk", 51.5, 33.5],
  ["Long", 79.5, 33.5],
  ["Tunnel mouth", 17.5, 28.5],
  ["A site", 60.5, 24.5],
  ["Lower mid", 38.5, 44.5],
];

export function beacons(b: MapBuilder): void {
  for (const [name, x, y] of BEACON_SPOTS) b.entity("beacon", x, y, 0, { name });
}
