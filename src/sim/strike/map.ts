/**
 * What Strike asks of a map (docs/plan M6; the vocabulary is
 * sim/map-regions.ts): its two sides' spawns, the ground each may buy on,
 * the objective's sites, the named places — and the questions the rules, the
 * bots and the HUD ask of them.
 *
 * A side is a spawn group (STRIKE_SIDE): the attackers start at the `spawn`
 * markers of group 0, the defenders at group 1's. Which team in play is
 * which side is the state's (`teams[i].spawns`: they swap at the half —
 * sim/strike/sides.ts), never the map's: a region names its group.
 *
 * `strikeMapProblems` says what a map lacks to be played on (an empty list:
 * nothing): the test of a map made for Strike holds it to that.
 */
import { inRegion, regionAt, regionProblems, regionsOf, type Region } from "../map-regions";
import type { MapData } from "../map-types";

/** Strike's sides, as the map's spawn groups: the attackers (the Raiders at the start) and the defenders (the Task Force). */
export const STRIKE_SIDE = { Attackers: 0, Defenders: 1 } as const;
export type StrikeSide = (typeof STRIKE_SIDE)[keyof typeof STRIKE_SIDE];

/** The other side. */
export const otherSide = (side: number): number => (side === STRIKE_SIDE.Attackers ? STRIKE_SIDE.Defenders : STRIKE_SIDE.Attackers);

/** How many play a side (five against five): what a map has spawns for, at the least. */
export const STRIKE_SIDE_SIZE = 5;

/** The buy zone side `side` stands in at (x, y) — its own, or one that is either side's —, or null: it is in none. */
export const buyZoneAt = (map: MapData, side: number, x: number, y: number): Region | null => regionAt(map, "buy-zone", x, y, side);

/** The map's sites, in its order ("A" first, as it wrote them). */
export const sitesOf = (map: MapData): readonly Region[] => regionsOf(map, "site");

/** The site the point (x, y) is in, or null. */
export const siteAt = (map: MapData, x: number, y: number): Region | null => regionAt(map, "site", x, y);

/** The spawn markers of side `side`, in the map's order. */
export const sideSpawns = (map: MapData, side: number): MapData["spawns"] => map.spawns.filter((s) => s.team === side);

/**
 * What the map lacks to be played on, in words (an empty list: nothing): spawns for `perSide` a side, a buy zone
 * each side's spawns all stand in, a site, and regions that are sound (`regionProblems`).
 */
export function strikeMapProblems(map: MapData, perSide: number = STRIKE_SIDE_SIZE): string[] {
  const out = regionProblems(map);
  const sides = [
    ["attackers", STRIKE_SIDE.Attackers],
    ["defenders", STRIKE_SIDE.Defenders],
  ] as const;
  for (const [name, side] of sides) {
    const spawns = sideSpawns(map, side);
    if (spawns.length < perSide) out.push(`the ${name} (spawn group ${side}) have ${spawns.length} spawns: ${perSide} are needed`);
    const zones = regionsOf(map, "buy-zone").filter((z) => z.group === side || z.group < 0);
    if (zones.length === 0) out.push(`the ${name} (spawn group ${side}) have no buy zone`);
    for (const s of spawns) if (zones.length > 0 && !zones.some((z) => inRegion(z, s.x, s.y))) out.push(`the ${name}' spawn at (${s.x}, ${s.y}) is outside their buy zones`);
  }
  if (sitesOf(map).length === 0) out.push("the map has no site");
  return out;
}
