/**
 * What Old Town marks out (sim/map-placements.ts, sim/map-regions.ts): for
 * base war, each side's HQ (`hq`), its build grids (`base` regions), the nine
 * forward pads (`pad`) and the three lanes' routes (`lane` points, in order
 * from the west base to the east); for the HUD's place line and the bots,
 * its places by name (`callout` regions). Nothing is spawned for any of them
 * by the map: a mode that reads them does what it does with them.
 */
import type { MapBuilder, Rect } from "../builder";
import { ALLEYS_WEST, BASE_YARD, BASES, CENTRAL_PLAZA, CLOCK_STREETS, HQS, LANES, OLD_TOWN_SIZE, PADS, mirrorRect, type Alley } from "./layout";

/** A named place: what it is called, and its ground (tiles). */
export type Callout = readonly [name: string, ground: Rect];

const box = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });
const { w } = OLD_TOWN_SIZE;

/** The broad grounds first, then what lies over them (of several over a point, the smallest is the place). */
const alleyCallouts = (a: Alley, side: string): Callout[] => [...a.parts, ...(a.square ? [a.square] : [])].flatMap((r) => [[`${a.name} (${side})`, r] as const]);

export const CALLOUTS: readonly Callout[] = [
  ["West base", box(0, 0, 38, 120)],
  ["East base", box(w - 38, 0, w, 120)],
  ["Top lane", box(38, 8, w - 38, 32)],
  ["Mid avenue", box(38, 53, w - 38, 67)],
  ["Bottom lane", box(38, 88, w - 38, 112)],
  ["Central plaza", CENTRAL_PLAZA],
  ["Clock street north", CLOCK_STREETS[0]!],
  ["Clock street south", CLOCK_STREETS[1]!],
  ...ALLEYS_WEST.flatMap((a) => alleyCallouts(a, "west")),
  ...ALLEYS_WEST.map((a) => ({ ...a, parts: a.parts.map(mirrorRect), ...(a.square ? { square: mirrorRect(a.square) } : {}) })).flatMap((a) => alleyCallouts(a, "east")),
  ...PADS.map((p) => [p.name.replace(/ pad$/, " square").replace(/^Mid centre square$/, "Plaza island"), p.square] as const),
  ["West HQ", box(BASE_YARD.x0, 50, 15, 71)],
  ["East HQ", box(w - 15, 50, w - BASE_YARD.x0, 71)],
];

/** A region of `kind` over the rectangle `r` (a box along the grid, centred on it). */
function region(b: MapBuilder, kind: "base" | "callout", r: Rect, params: Readonly<Record<string, string | number>>): void {
  b.entity(kind, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 0, { w: r.x1 - r.x0, h: r.y1 - r.y0, ...params });
}

export function places(b: MapBuilder): void {
  for (const team of [0, 1] as const) {
    const hq = HQS[team];
    b.entity("hq", hq.x, hq.y, hq.angle, { team });
    for (const g of BASES[team]) region(b, "base", g, { team });
  }
  for (const p of PADS) b.entity("pad", p.x, p.y, 0, { lane: p.lane, order: p.order, name: p.name });
  for (const lane of LANES) {
    for (const [order, pt] of lane.route.entries()) b.entity("lane", pt.x, pt.y, 0, { lane: lane.index, order, width: lane.width, name: lane.name });
  }
  for (const [name, ground] of CALLOUTS) region(b, "callout", ground, { name });
}
