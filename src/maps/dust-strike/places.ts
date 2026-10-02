/**
 * What Dust Strike marks out for Strike (sim/map-regions.ts, sim/strike/map.ts):
 * each side's buy zone — the yard it starts in —, the two sites' squares
 * (layout.ts SITES), and its places by name: the callouts the HUD's place
 * line prints and the bots plan by. Regions are the map's alone: nothing is
 * spawned for one.
 *
 * Every floor tile of the map lies in a place (the map's test holds that):
 * the grounds of the plan under their names, and over them the smaller ones
 * a call needs — a door, the pit, the ramp, the window; where several lie
 * over a point the smallest is the place.
 */
import type { MapBuilder, Rect } from "../builder";
import { AREAS, BUY_ZONES, SIDE, SITES, type SiteName } from "./layout";

/** A named place: what it is called, and its ground (tiles: x0, y0 inclusive; x1, y1 exclusive). */
export type Callout = readonly [name: string, ground: Rect];

const box = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });
/** A ground of the plan, a tile wider each way where a stall is cut into its wall (`n`, `s`, `w`: how far). */
const grown = (r: Rect, n = 0, s = 0, w = 0): Rect => ({ x0: r.x0 - w, y0: r.y0 - n, x1: r.x1, y1: r.y1 + s });

/** The callouts, the broad grounds first, then what lies over them. */
export const CALLOUTS: readonly Callout[] = [
  // ---- the attackers' side
  ["Attackers' spawn", grown(AREAS.tYard, 0, 1)],
  ["Market street", grown(AREAS.tStreet, 0, 1)],
  ["Outside tunnels", grown(AREAS.outsideTunnels, 0, 0, 1)],
  ["Outside long", AREAS.outsideLong],
  ["Side alley", AREAS.sideAlley],
  // ---- the middle
  ["Top mid", box(36, 49, 43, 57)],
  ["Mid", box(36, 38, 43, 49)],
  ["Mid doors", box(36, 35, 43, 39)],
  ["Short", AREAS.shortStairs],
  ["Catwalk", AREAS.catwalk],
  ["Catwalk", box(49, 32, 53, 40)],
  // ---- the tunnels
  ["Tunnel stairs", AREAS.tunnelStairs],
  ["Upper tunnels", AREAS.upperTunnels],
  ["Lower tunnels", AREAS.lowerTunnels],
  ["Tunnel mouth", box(16, 28, 21, 33)],
  // ---- B
  ["B site", AREAS.bCourt],
  ["Arcade", box(9, 15, 12, 30)],
  ["B doors", box(23, 20, 28, 27)],
  ["B window", box(16, 12, 22, 17)],
  ["Window yard", AREAS.windowYard],
  ["Back alley", AREAS.backAlley],
  // ---- the defenders' side
  ["Defenders' spawn", grown(AREAS.ctYard, 1)],
  ["Defenders' street", AREAS.ctStreet],
  ["Cross street", grown(AREAS.crossStreet, 1, 1)],
  ["A steps", box(49, 21, 53, 26)],
  ["Defenders' mid", box(35, 26, 45, 36)],
  // ---- A and Long
  ["A site", AREAS.aSite],
  ["A ramp", box(68, 24, 73, 30)],
  ["A long", AREAS.aLong],
  ["Pit", box(78, 21, 84, 28)],
  ["Long", AREAS.long],
  ["Long doors", box(75, 45, 84, 51)],
];

/** A region of `kind` over the rectangle `r` (a box along the grid, centred on it). */
function region(b: MapBuilder, kind: "buy-zone" | "site" | "callout", r: Rect, params: Readonly<Record<string, string | number>>): void {
  b.entity(kind, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 0, { w: r.x1 - r.x0, h: r.y1 - r.y0, ...params });
}

export function places(b: MapBuilder): void {
  region(b, "buy-zone", BUY_ZONES.attackers, { team: SIDE.attackers });
  region(b, "buy-zone", BUY_ZONES.defenders, { team: SIDE.defenders });
  for (const name of Object.keys(SITES) as SiteName[]) region(b, "site", SITES[name], { name });
  for (const [name, ground] of CALLOUTS) region(b, "callout", ground, { name });
}
