/**
 * The Watchtower's models (the model atlas, P7b; life size): a timber tower knocked up from what a building site
 * has — four posts braced corner to corner, a deck of planks 1.2 m up, a parapet of three boards on three sides and
 * a capping rail round it, a ladder up the back, a pennant in its side's colour on one post. From the camera's
 * height it reads by its square deck of planks inside the rail, the four post heads at its corners, and the ladder
 * leaning out behind it.
 *
 * Its parts are written in the order it goes up: the posts, their braces, the joists, the deck, the ladder, the
 * parapet board by board, the capping rail, the pennant and what lies on the deck. Frame: the origin on the floor
 * under its middle, x along its facing (the ladder is at its back, −x), y right, z up (m).
 */
import { box, P } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";
import { bag } from "./sandbag-models";

/** The deck's height (the sim's: its definition's `platform.z`), the parapet's top, the posts' half spacing (m). */
export const TOWER = { deck: 1.2, rail: 2.1, half: 0.92 } as const;

/** The ladder: how far out from the back posts its foot stands, its half width, and where its rails end (m). */
export const LADDER = { out: 0.74, half: 0.27, top: TOWER.rail - 0.1 } as const;

const H = TOWER.half;
const CORNERS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

/** A board of the parapet along the side at y = `side` × H (its faces to ±y), from x0 to x1, its middle `z` up. */
const boardY = (side: number, x0: number, x1: number, z: number, mat: string): PartDef => box(x0, x1, { mat, w: 0.018, y: side * (H - 0.02), h: 0.105, z, bevel: 0.008 });
/** A board across the front (x = H) or the back (x = −H), from y0 to y1. */
const boardX = (x: number, y0: number, y1: number, z: number, mat: string): PartDef => turned(P(x, (y0 + y1) / 2, z), (y1 - y0) / 2, 0.018, 0.105, mat, { yaw: Math.PI / 2 }, { bevel: 0.008 });

const BOARDS = [1.36, 1.62, 1.88] as const;

export const TOWER_MODEL: ModelDef = {
  id: "watchtower",
  vehicle: true,
  parts: [
    // Four posts, floor to rail.
    ...CORNERS.map(([sx, sy]) => post(sx * H, sy * H, 0, TOWER.rail + 0.08, 0.065, "timber-dark")),
    // Braces corner to corner under the deck: both sides, and the front.
    rod(P(-H, -H, 0.12), P(H, -H, 1.02), 0.035, "timber"),
    rod(P(H, -H, 0.12), P(-H, -H, 1.02), 0.035, "timber"),
    rod(P(-H, H, 0.12), P(H, H, 1.02), 0.035, "timber"),
    rod(P(H, H, 0.12), P(-H, H, 1.02), 0.035, "timber"),
    rod(P(H, -H, 0.12), P(H, H, 1.02), 0.035, "timber"),
    rod(P(H, H, 0.12), P(H, -H, 1.02), 0.035, "timber"),
    // The joists the deck lies on.
    box(-H, H, { mat: "timber-dark", w: 0.05, y: -H + 0.06, h: 0.06, z: TOWER.deck - 0.11, bevel: 0.01 }),
    box(-H, H, { mat: "timber-dark", w: 0.05, y: H - 0.06, h: 0.06, z: TOWER.deck - 0.11, bevel: 0.01 }),
    // The deck: planks across, a gap between each.
    box(-H - 0.03, H + 0.03, { mat: "timber", w: H + 0.03, h: 0.025, z: TOWER.deck - 0.025, bevel: 0.006, detail: "ribs", n: 9 }),
    // The ladder up the back: two rails leaning in to the deck's edge from well out — it is what says, from above,
    // how tall the tower stands —, seven rungs.
    rod(P(-H - LADDER.out, -LADDER.half, 0), P(-H - 0.04, -LADDER.half, LADDER.top), 0.032, "timber-dark"),
    rod(P(-H - LADDER.out, LADDER.half, 0), P(-H - 0.04, LADDER.half, LADDER.top), 0.032, "timber-dark"),
    ...[0.24, 0.5, 0.76, 1.02, 1.28, 1.54, 1.8].map((z) => rod(P(-H - LADDER.out + (z / LADDER.top) * (LADDER.out - 0.04), -LADDER.half, z), P(-H - LADDER.out + (z / LADDER.top) * (LADDER.out - 0.04), LADDER.half, z), 0.022, "timber")),
    // The parapet: three boards a side, the back's either side of the ladder's gap.
    ...BOARDS.flatMap((z, i) => [boardY(-1, -H, H, z, i === 1 ? "timber-dark" : "timber"), boardY(1, -H, H, z, i === 1 ? "timber" : "timber-dark")]),
    ...BOARDS.map((z, i) => boardX(H - 0.02, -H, H, z, i === 1 ? "timber-dark" : "timber")),
    ...BOARDS.flatMap((z) => [boardX(-H + 0.02, -H, -0.36, z, "timber-dark"), boardX(-H + 0.02, 0.36, H, z, "timber-dark")]),
    // The capping rail round it.
    box(-H - 0.04, H + 0.04, { mat: "timber-dark", w: 0.045, y: -H, h: 0.02, z: TOWER.rail, bevel: 0.008 }),
    box(-H - 0.04, H + 0.04, { mat: "timber-dark", w: 0.045, y: H, h: 0.02, z: TOWER.rail, bevel: 0.008 }),
    turned(P(H, 0, TOWER.rail), H + 0.04, 0.045, 0.02, "timber-dark", { yaw: Math.PI / 2 }, { bevel: 0.008 }),
    // A pennant in its side's colour on the front right post, and its staff.
    post(H, H, TOWER.rail + 0.08, TOWER.rail + 0.95, 0.014, "steel"),
    turned(P(H - 0.17, H, TOWER.rail + 0.8), 0.17, 0.004, 0.1, "livery", {}, { bevel: 0.004 }),
    // On the deck: an ammunition box in the front corner, two sandbags on the front rail.
    box(0.5, 0.78, { mat: "paint-olive", w: 0.1, y: -0.62, h: 0.08, z: TOWER.deck + 0.08, bevel: 0.012 }),
    ...bag(P(H - 0.02, -0.42, TOWER.rail + 0.07), "burlap", { yaw: Math.PI / 2 + 0.06 }),
    ...bag(P(H - 0.02, 0.14, TOWER.rail + 0.07), "burlap-pale", { yaw: Math.PI / 2 - 0.05 }, -1),
  ],
};

/**
 * Its wreck: the posts down across each other, one stump still standing, the deck's planks fanned out where it
 * dropped, boards and the ladder thrown round it, the pennant in the dirt.
 */
export const TOWER_WRECK: ModelDef = {
  id: "watchtower-wreck",
  vehicle: true,
  parts: [
    post(-H, H, 0, 0.62, 0.065, "timber-dark"),
    rod(P(-0.95, -0.9, 0.07), P(0.9, -0.35, 0.07), 0.065, "timber-dark"),
    rod(P(0.4, 1.05, 0.07), P(1.15, -0.6, 0.2), 0.065, "timber-dark"),
    rod(P(-0.2, 0.3, 0.07), P(-1.3, -0.3, 0.3), 0.065, "timber-dark"),
    // The deck, dropped and broken in two.
    turned(P(0.15, 0.1, 0.16), 0.62, 0.5, 0.025, "timber", { yaw: 0.3, roll: 0.16 }, { bevel: 0.006, detail: "ribs", n: 5 }),
    turned(P(-0.5, -0.45, 0.1), 0.4, 0.42, 0.025, "timber", { yaw: -0.6, pitch: 0.1 }, { bevel: 0.006, detail: "ribs", n: 4 }),
    // Boards and braces.
    turned(P(0.9, 0.7, 0.03), 0.8, 0.105, 0.018, "timber-dark", { yaw: 0.9 }, { bevel: 0.008 }),
    turned(P(-0.9, 0.85, 0.03), 0.7, 0.105, 0.018, "timber", { yaw: -0.25 }, { bevel: 0.008 }),
    turned(P(0.75, -0.95, 0.03), 0.75, 0.105, 0.018, "timber-dark", { yaw: 0.15 }, { bevel: 0.008 }),
    turned(P(-1.15, -0.75, 0.05), 0.6, 0.105, 0.018, "timber", { yaw: 1.3, roll: 0.3 }, { bevel: 0.008 }),
    rod(P(-0.1, -1.2, 0.035), P(1.2, -1.0, 0.035), 0.035, "timber"),
    rod(P(1.25, 0.1, 0.035), P(1.5, 1.1, 0.035), 0.035, "timber"),
    // The ladder, thrown clear.
    rod(P(-1.7, -0.5, 0.03), P(-1.25, 1.2, 0.03), 0.03, "timber-dark"),
    rod(P(-1.3, -0.62, 0.03), P(-0.82, 1.06, 0.03), 0.03, "timber-dark"),
    ...[0.15, 0.4, 0.65, 0.9].map((t) => rod(P(-1.7 + 0.45 * t, -0.5 + 1.7 * t, 0.03), P(-1.3 + 0.48 * t, -0.62 + 1.68 * t, 0.03), 0.02, "timber")),
    // The ammunition box on its side; the pennant and its staff.
    turned(P(0.55, 0.35, 0.3), 0.14, 0.1, 0.08, "paint-olive", { yaw: 0.8, roll: 1.2 }, { bevel: 0.012 }),
    rod(P(1.0, 1.25, 0.02), P(1.75, 0.85, 0.02), 0.014, "steel"),
    turned(P(1.55, 1.02, 0.015), 0.17, 0.1, 0.004, "livery", { yaw: -0.5 }, { bevel: 0.004 }),
  ],
};
