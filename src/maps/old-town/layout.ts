/**
 * Old Town's plan: the base-war map (the strategy mode's first ground). Two
 * walled bases face each other across a town, joined by three lanes — the
 * Top lane and the Bottom lane, stone streets that jog round a block half
 * way, and the Mid avenue, straight, asphalt, lamps and palms along its
 * walks — with alleys between them, so a fight in one lane can spill into
 * the next. Three forward pads lie on each lane, each in a small square of
 * of its own beside the lane: the west pad, the centre pad, the east pad.
 *
 *   ┌─ west base ─┐                                                   ┌─ east base ─┐
 *   │ grid        ├─ top ──[pad]──┐                 ┌──[pad]── top ───┤        grid │
 *   │ grid        │     alley     └──── [pad] ──────┘     alley       │        grid │
 *   │ HQ ─ spine ─┼─ mid avenue ──[pad]──── [central plaza: pad] ──[pad]┼─ spine ─ HQ │
 *   │ grid        │     alley     ┌──── [pad] ──────┐     alley       │        grid │
 *   │ grid        ├─ bottom ─[pad]┘                 └──[pad]─ bottom ─┤        grid │
 *   └─────────────┘                                                   └─────────────┘
 *
 * The plan is fair by construction: everything a side plays on is mirrored
 * across the middle (x = 104 m), so both sides have the same lanes, alleys,
 * pads and base; only the houses (their heights, walls and roofs: never a
 * way through) differ from one half to the other. All in tiles (1 m); the
 * west half is authored, rectangles x0, y0 inclusive, x1, y1 exclusive.
 *
 * What the mode reads (as the map's placements: places.ts) is here as data
 * too: LANES (each lane's route from the west base to the east), PADS,
 * BASES (each side's build grids) and HQS.
 */
import type { Rect } from "../builder";

export const OLD_TOWN_SIZE = { w: 208, h: 120, seed: 0x01d70e2a } as const;

/** The middle of the map, across which the plan is mirrored (m). */
export const MIDDLE = OLD_TOWN_SIZE.w / 2;

/** The x of a point mirrored across the middle. */
export const mirrorX = (x: number): number => OLD_TOWN_SIZE.w - x;

/** A rectangle mirrored across the middle. */
export const mirrorRect = (r: Rect): Rect => ({ x0: OLD_TOWN_SIZE.w - r.x1, y0: r.y0, x1: OLD_TOWN_SIZE.w - r.x0, y1: r.y1 });

/** A facing mirrored across the middle (east becomes west), in (−π, π]. */
export function mirrorAngle(a: number): number {
  const m = Math.PI - a;
  return m > Math.PI ? m - 2 * Math.PI : m <= -Math.PI ? m + 2 * Math.PI : m;
}

const box = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });

/** The spawn group of each side: the west plays group 0, the east group 1. */
export const SIDES = { west: 0, east: 1 } as const;

/** Where the town begins: a base is the ground west of this (and east of its mirror). */
export const BASE_DEPTH = 40;

/** The base's front wall: two tiles of HESCO on its town side, gates where the lanes come through. */
export const FRONT_WALL: Rect = box(36, 4, 38, 116);

/** The west base's open ground, inside the map's border and its front wall. */
export const BASE_YARD: Rect = box(2, 4, 36, 116);

/** A lane's name, in index order (the mode's `params.lane`: 0 top, 1 mid, 2 bottom). */
export const LANE_NAMES = ["Top lane", "Mid avenue", "Bottom lane"] as const;
export type LaneIndex = 0 | 1 | 2;

/** One stretch of a lane's street in the west half: from, to (tile centres along its middle line), and its width. */
export interface Stretch {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
}

/**
 * The lanes' streets in the west half, from inside the base out to the middle; the east half is their mirror. The
 * top and bottom lanes jog round a block (a lane is never one sight line from base to base); the avenue runs straight
 * into the central plaza.
 */
export const STREETS = {
  top: { width: 8, floor: "stone", stretches: [{ from: [16, 26], to: [76, 26] }, { from: [76, 26], to: [76, 18] }, { from: [76, 18], to: [104, 18] }] },
  // (The avenue stops at the central plaza: the plaza's loop takes it on round the island.)
  mid: { width: 10, floor: "asphalt", stretches: [{ from: [16, 60], to: [95, 60] }] },
  bottom: { width: 8, floor: "stone", stretches: [{ from: [16, 94], to: [84, 94] }, { from: [84, 94], to: [84, 102] }, { from: [84, 102], to: [104, 102] }] },
} as const satisfies Record<string, { width: number; floor: string; stretches: readonly Stretch[] }>;

/** The base's spine: the road from the top lane to the bottom past the HQ, inside the base (west half), in two stretches. */
export const SPINE: readonly Stretch[] = [
  { from: [16, 26], to: [16, 60] },
  { from: [16, 60], to: [16, 94] },
];
export const SPINE_WIDTH = 6;

/**
 * A lane's route, as the mode walks it (m): the points along its middle line from just inside the west base's gate
 * to just inside the east's, every 12 to 16 m and at every bend. The west half; the east is its mirror, reversed.
 */
const ROUTES_WEST: readonly (readonly (readonly [number, number])[])[] = [
  [[30, 26], [44, 26], [62, 26], [76, 26], [76, 18], [90, 18], [104, 18]],
  // (Round the north of the plaza's loop: the island in its middle is the centre pad.)
  [[30, 60], [44, 60], [62, 60], [78, 60], [90, 60], [95, 51], [104, 51]],
  [[30, 94], [44, 94], [62, 94], [76, 94], [84, 94], [84, 102], [96, 102], [104, 102]],
];

/** A lane: its index, its name, its drivable width (m) and its route from west to east (m). */
export interface Lane {
  readonly index: LaneIndex;
  readonly name: string;
  readonly width: number;
  readonly route: readonly { readonly x: number; readonly y: number }[];
}

const WIDTHS = [STREETS.top.width, STREETS.mid.width, STREETS.bottom.width] as const;

/** The three lanes, west to east (the east side walks them reversed). */
export const LANES: readonly Lane[] = ROUTES_WEST.map((west, index) => {
  const there = west.map(([x, y]) => ({ x, y }));
  const back = west
    .slice(0, -1)
    .reverse()
    .map(([x, y]) => ({ x: mirrorX(x), y }));
  return { index: index as LaneIndex, name: LANE_NAMES[index]!, width: WIDTHS[index]!, route: [...there, ...back] };
});

/**
 * A forward pad: its lane, its place along it (0 nearest the west base), its name, its centre (m), and the square it
 * stands in. A pad stands beside its lane, never on it (what is built on it must not shut the lane), in a square of
 * its own off the street; the mid avenue's centre pad is the island the avenue loops round in the central plaza.
 */
export interface Pad {
  readonly lane: LaneIndex;
  readonly order: 0 | 1 | 2;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly square: Rect;
}

/** A pad's platform: a square of concrete this many tiles a side, a yellow line round it. */
export const PAD_SIZE = 6;

/** The central plaza, and the loop the avenue takes round its island (the loop's middle lines, m). */
export const CENTRAL_PLAZA: Rect = box(88, 44, 120, 76);
export const PLAZA_LOOP = { x0: 95, y0: 51, x1: 113, y1: 69, width: 8 } as const;
/** The island inside the loop: the centre pad on it. */
export const PLAZA_ISLAND: Rect = box(99, 55, 109, 65);

const ORDER_NAMES = ["west", "centre", "east"] as const;
const LANE_SHORT = ["Top", "Mid", "Bottom"] as const;

/** The west half's pads and the middle ones (lane, order, centre, square); the east pads are the west's mirror. */
const PADS_WEST: readonly (readonly [LaneIndex, 0 | 1, number, number, Rect])[] = [
  [0, 0, 62, 15, box(54, 8, 70, 21)],
  [0, 1, MIDDLE, 29, box(96, 23, 112, 35)],
  [1, 0, 62, 47, box(54, 40, 70, 54)],
  [1, 1, MIDDLE, 60, PLAZA_ISLAND],
  [2, 0, 62, 105, box(54, 99, 70, 112)],
  [2, 1, MIDDLE, 91, box(96, 85, 112, 97)],
];

const pad = (lane: LaneIndex, order: 0 | 1 | 2, x: number, y: number, square: Rect): Pad => ({ lane, order, name: `${LANE_SHORT[lane]} ${ORDER_NAMES[order]} pad`, x, y, square });

/** The nine forward pads, lane by lane, west to east. */
export const PADS: readonly Pad[] = PADS_WEST.flatMap(([lane, order, x, y, square]) =>
  order === 0 ? [pad(lane, 0, x, y, square), pad(lane, 2, mirrorX(x), y, mirrorRect(square))] : [pad(lane, 1, x, y, square)],
).sort((a, b) => a.lane - b.lane || a.order - b.order);

/**
 * The west base's build grids: the open blocks between its roads, concrete with a yellow line round each. A side
 * builds anywhere on them; nothing of the map stands on one. The east's are their mirror.
 */
export const GRIDS_WEST: readonly Rect[] = [
  box(21, 6, 35, 20),
  box(21, 33, 35, 53),
  box(21, 67, 35, 87),
  box(21, 100, 35, 114),
  box(3, 6, 12, 50),
  box(3, 70, 12, 114),
];

/** Each side's build grids, by spawn group. */
export const BASES: Readonly<Record<0 | 1, readonly Rect[]>> = { 0: GRIDS_WEST, 1: GRIDS_WEST.map(mirrorRect) };

/** The west HQ's apron (the HQ stands in its middle, facing east down the avenue). */
export const HQ_APRON: Rect = box(3, 52, 14, 69);

/** Where each side's HQ stands (m) and the way it faces: toward the enemy. */
export const HQS: Readonly<Record<0 | 1, { readonly x: number; readonly y: number; readonly angle: number }>> = {
  0: { x: 8.5, y: 60.5, angle: 0 },
  1: { x: mirrorX(8.5), y: 60.5, angle: Math.PI },
};

/** The west side's spawns (tiles): on the spine either side of the HQ, facing out (east). */
export const SPAWNS_WEST: readonly (readonly [number, number])[] = [
  [15, 36], [17, 40], [15, 44], [17, 48],
  [15, 72], [17, 76], [15, 80], [17, 84],
];

/**
 * The alleys of the west half, by the lanes they join: each a chain of rectangles three tiles wide (a squad in single
 * file, a possessed soldier's flank; no vehicle), some roofed where they run under a house.
 */
export interface Alley {
  readonly name: string;
  readonly parts: readonly Rect[];
  /** Stretches roofed over (an arch under a house). */
  readonly covered?: readonly Rect[];
  /** A little square on the way, a well in it. */
  readonly square?: Rect;
}

export const ALLEYS_WEST: readonly Alley[] = [
  // Top ↔ mid, near the base: straight, through a little well square.
  { name: "Well alley", parts: [box(47, 30, 50, 54)], square: box(44, 37, 53, 45) },
  // Top ↔ mid, toward the middle: down from the top lane's far stretch, a dog-leg east, down to the avenue.
  { name: "Dog-leg alley", parts: [box(85, 22, 88, 41), box(85, 38, 97, 41), box(94, 38, 97, 45)] },
  // Mid ↔ bottom, near the base: straight, under an arch.
  { name: "Arch alley", parts: [box(47, 66, 50, 90)], covered: [box(47, 75, 50, 80)] },
  // Mid ↔ bottom, toward the middle: down from the avenue, east along a back lane, down to the bottom lane's far stretch.
  { name: "Back alley", parts: [box(70, 66, 73, 81), box(70, 78, 94, 81), box(91, 78, 94, 98)], square: box(87, 83, 96, 90) },
];

/** The middle's own alleys, either side of the central plaza (symmetric already: one tile each side of x = 104). */
export const CLOCK_STREETS: readonly Rect[] = [box(102, 35, 106, 45), box(102, 76, 106, 86)];
