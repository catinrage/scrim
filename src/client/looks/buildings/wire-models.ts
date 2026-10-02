/**
 * Barbed Wire's models (the model atlas, P7b; life size): a metre of concertina wire — two coils side by side and a
 * third riding on them, each a run of standing loops drawn out along the line so that from above they cross like
 * a row of X's, strung between two steel pickets driven in at its ends, a strand of plain wire tying the coils to
 * the pickets' heads. Barbs sit where loops cross. Laid in a line the pieces meet end to end: one belt.
 *
 * Its parts are written in the order it goes up: the pickets, the tie strand, the bottom coils, the top one, the
 * barbs. Frame: the origin on the floor under its middle, x along the line, y across it, z up (m).
 */
import { P } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** A wire's radius as it is drawn (m): thicker than life, so that it reads from the camera's height. */
const WIRE = 0.011;

/**
 * One coil: `n` loops of radius `r` standing across the line round the axis (y, z), drawn out along x from x0 to x1.
 * A loop seen along the line is a ring; pulled out, its near half leans one way and its far half the other, so two
 * neighbours cross. Each loop is six rods.
 */
function coil(x0: number, x1: number, y: number, z: number, r: number, n: number, mat: string, lean: number): PartDef[] {
  const out: PartDef[] = [];
  const pitch = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const cx = x0 + pitch * (i + 0.5);
    for (let k = 0; k < 6; k++) {
      const a0 = (k / 6) * Math.PI * 2;
      const a1 = ((k + 1) / 6) * Math.PI * 2;
      // Along the line a loop advances by its pitch a turn: the helix.
      const xa = cx + (k / 6 - 0.5) * pitch * lean;
      const xb = cx + ((k + 1) / 6 - 0.5) * pitch * lean;
      out.push(rod(P(xa, y + Math.cos(a0) * r, z + Math.sin(a0) * r), P(xb, y + Math.cos(a1) * r, z + Math.sin(a1) * r), WIRE, mat));
    }
  }
  return out;
}

/** A barb: two short spikes crossed on the wire at `at`. */
const barb = (x: number, y: number, z: number, yaw: number): PartDef[] => [
  turned(P(x, y, z), 0.035, 0.006, 0.006, "steel", { yaw, pitch: 0.5 }, { bevel: 0.003 }),
  turned(P(x, y, z), 0.035, 0.006, 0.006, "steel", { yaw: yaw + 1.4, pitch: -0.4 }, { bevel: 0.003 }),
];

export const WIRE_MODEL: ModelDef = {
  id: "barbed-wire",
  vehicle: true,
  parts: [
    // The pickets at its ends: angle iron, a dab of paint on each head.
    post(-0.47, 0, 0, 0.98, 0.022, "parkerized"),
    post(0.47, 0, 0, 0.98, 0.022, "parkerized"),
    turned(P(-0.47, 0, 0.99), 0.03, 0.03, 0.02, "livery", {}, { bevel: 0.008 }),
    turned(P(0.47, 0, 0.99), 0.03, 0.03, 0.02, "livery", {}, { bevel: 0.008 }),
    // The tie strand between their heads, sagging: two rods to the low point.
    rod(P(-0.47, 0, 0.9), P(0, 0.02, 0.78), 0.007, "steel"),
    rod(P(0, 0.02, 0.78), P(0.47, 0, 0.9), 0.007, "steel"),
    // Two coils on the ground, a third riding on them.
    ...coil(-0.5, 0.5, -0.24, 0.27, 0.26, 3, "steel", 1.7),
    ...coil(-0.5, 0.5, 0.24, 0.27, 0.26, 3, "gunmetal", -1.7),
    ...coil(-0.5, 0.5, 0, 0.62, 0.25, 2, "steel", 1.5),
    // Barbs where the eye finds them: along the tops of the coils. (The whole of it is one page of the atlas: 64 parts.)
    ...barb(-0.3, -0.24, 0.53, 0.3),
    ...barb(0.3, -0.24, 0.52, 2.0),
    ...barb(-0.02, 0.24, 0.53, 0.1),
    ...barb(-0.22, 0, 0.87, 0.5),
    ...barb(0.24, 0.01, 0.87, 1.3),
  ],
};

/** Its wreck: the pickets down, the coils blown flat and open — a tangle of loose loops on the floor. */
export const WIRE_WRECK: ModelDef = {
  id: "barbed-wire-wreck",
  vehicle: true,
  parts: [
    turned(P(-0.38, 0.12, 0.03), 0.46, 0.022, 0.022, "parkerized", { yaw: 0.5 }, { bevel: 0.008 }),
    turned(P(0.4, -0.2, 0.03), 0.42, 0.022, 0.022, "parkerized", { yaw: -0.9 }, { bevel: 0.008 }),
    ...coil(-0.55, 0.15, -0.3, 0.06, 0.3, 2, "steel", 2.6).map((p) => ({ ...p, at: { ...p.at, z: Math.min(p.at.z, 0.09) } })),
    ...coil(-0.1, 0.62, 0.28, 0.06, 0.27, 2, "gunmetal", -2.4).map((p) => ({ ...p, at: { ...p.at, z: Math.min(p.at.z, 0.08) } })),
    rod(P(-0.6, 0.4, 0.02), P(0.1, 0.52, 0.02), 0.007, "steel"),
    rod(P(0.1, 0.52, 0.02), P(0.66, 0.1, 0.02), 0.007, "steel"),
  ],
};
