/**
 * The thorns vest: a rugged vest of black oiled leather over wolf-grey cordura, studded with steel — a bristle of spikes
 * on each shoulder fanning up and out, rows of them down the back pointing up and back, a ridge of short studs along
 * each strap — so from overhead it reads as a body ringed with bright points. The side's colour is the stitching band
 * on each strap. When it returns a blow, its spikes glint and the attacker sparks (client/systems/armour-fx.ts).
 */
import { box } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, shell, spike, strap } from "./kit";
import { panels } from "./protection";
import type { ArmourLook } from "./types";

/** The straps' path over each shoulder (the light vest's, a little wider out). */
const STRAP: readonly (readonly [number, number])[] = [
  [0.17, 0.05],
  [0.14, 0.16],
  [0.085, 0.25],
  [0, 0.29],
  [-0.085, 0.25],
  [-0.14, 0.16],
  [-0.17, 0.06],
];

/** Studs along a strap at ±y: short spikes standing up off it. */
function studs(y: number): PartDef[] {
  const out: PartDef[] = [];
  for (const [x, z] of [
    [0.11, 0.215],
    [0.045, 0.28],
    [-0.045, 0.28],
    [-0.11, 0.215],
  ] as const) {
    out.push(spike(P(x, y, z + 0.008), P(x * 0.8, y > 0 ? 0.3 : -0.3, 1), 0.05, 0.011));
  }
  return out;
}

/** Rows of spikes down the back: three rows, pointing up and back. */
function backSpikes(): PartDef[] {
  const out: PartDef[] = [];
  for (const [z, ys] of [
    [0.13, [-0.1, 0, 0.1]],
    [0.02, [-0.13, -0.045, 0.045, 0.13]],
    [-0.09, [-0.1, 0, 0.1]],
  ] as const) {
    for (const y of ys) out.push(spike(P(-0.2, y, z), P(-0.7, y * 1.8, 0.8), 0.11, 0.017));
  }
  return out;
}

const VEST: ModelDef = {
  id: "armour-thorns-vest",
  dressed: true,
  parts: [
    // Leather panels front and back, wolf-grey cordura at the sides.
    shell(P(0, 0, -0.07), P(0.2, 0.285, 0.2), "cordura-wolf"),
    ...panels(0.065, 0.14, 0.275, 0.29, "leather-black"),
    // Heavy straps, the side's colour stitched down each.
    ...[-0.12, 0.12].flatMap((y) => strap(STRAP.map(([x, z]) => P(x, y, z)), { mat: "leather-black", w: 0.034, h: 0.01, round: 0.012 })),
    ...[-0.12, 0.12].flatMap((y) => strap(STRAP.slice(1, 6).map(([x, z]) => P(x, y, z + 0.0115)), { mat: "team-band", w: 0.007, h: 0.002 })),
    ...studs(0.12),
    ...studs(-0.12),
    ...backSpikes(),
    // Steel bosses where the spikes are set on the back.
    box(-0.235, -0.22, { mat: "armour-steel", w: 0.16, h: 0.13, z: 0.02, round: 0.05, bevel: 0.008 }),
  ],
};

/** A spiked cap on the right shoulder: a leather cap, a steel rim, five spikes fanning up and out. */
const SHOULDER: ModelDef = {
  id: "armour-thorns-shoulder-r",
  dressed: true,
  parts: [
    shell(P(0, 0.04, 0.0), P(0.118, 0.105, 0.05), "armour-steel"),
    shell(P(0, 0.035, 0.018), P(0.11, 0.098, 0.064), "leather-black"),
    spike(P(0, 0.05, 0.07), P(0, 0.55, 1), 0.15, 0.022),
    spike(P(0.065, 0.045, 0.055), P(0.65, 0.4, 1), 0.12, 0.019),
    spike(P(-0.065, 0.045, 0.055), P(-0.65, 0.4, 1), 0.12, 0.019),
    spike(P(0.04, 0.1, 0.03), P(0.35, 1, 0.65), 0.11, 0.018),
    spike(P(-0.04, 0.1, 0.03), P(-0.35, 1, 0.65), 0.11, 0.018),
    spike(P(0, 0.13, -0.01), P(0, 1, 0.3), 0.1, 0.017),
  ],
};

export const THORNS_MODELS: readonly ModelDef[] = [VEST, SHOULDER, mirrorModel(SHOULDER, "armour-thorns-shoulder-l")];

export const THORNS_LOOK: ArmourLook = {
  id: "thorns-vest",
  // The shoulder lamp on the shoulder cap, among its spikes.
  lamp: P(0, 0, 0.045),
  back: true,
  bulk: 1.08,
  pieces: [
    { model: "armour-thorns-vest", on: "chest" },
    { model: "armour-thorns-shoulder-r", on: "shoulderR" },
    { model: "armour-thorns-shoulder-l", on: "shoulderL" },
  ],
  thorns: { glint: [6, 5.6, 5], spark: [5, 3.2, 1.4], sparks: 14 },
};
