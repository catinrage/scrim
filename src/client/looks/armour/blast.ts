/**
 * The blast vest: a plain olive load vest with charges taped into it — putty-coloured blocks in their film, two turns
 * of grey tape round each, four across the front and three across the back, one on each side —, the wiring run
 * between them (red along the top, yellow along the bottom, blue round the side to the back), a black detonator box
 * high on the left of the chest with its small arming lamp (dim: no bloom), and the trigger, a black grip with a red
 * button, clipped to the right strap — raised in the left fist on its cord while the vest is armed (`only`). No group's
 * symbols, flags or words. Its arming and its blast: client/systems/armour-fx.ts (the look's `vest`).
 */
import { box, disc, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { P, seg, shell, strap } from "./kit";
import { panels } from "./protection";
import type { ArmourLook } from "./types";

/** A charge on a face looking along +x (or −x: `back`), its middle at (y, z): the block, two turns of tape round it. */
function charge(x0: number, x1: number, y: number, z: number): PartDef[] {
  const w = 0.033;
  const h = 0.064;
  return [
    box(x0, x1, { mat: "charge-putty", w, h, y, z, round: 0.006, bevel: 0.005 }),
    box(x0 - 0.002, x1 + 0.002, { mat: "tape-grey", w: w + 0.002, h: 0.009, y, z: z + h * 0.45, round: 0.004, bevel: 0.002 }),
    box(x0 - 0.002, x1 + 0.002, { mat: "tape-grey", w: w + 0.002, h: 0.009, y, z: z - h * 0.45, round: 0.004, bevel: 0.002 }),
  ];
}

const STRAP: readonly (readonly [number, number])[] = [
  [0.165, 0.04],
  [0.14, 0.15],
  [0.083, 0.245],
  [0, 0.287],
  [-0.083, 0.245],
  [-0.14, 0.15],
  [-0.165, 0.04],
];

/** A wire through the points. */
const wire = (mat: string, ...pts: readonly [number, number, number][]): PartDef[] => strap(pts.map(([x, y, z]) => P(x, y, z)), { mat, w: 0.0045, h: 0.0045, round: 0.004 });

const VEST: ModelDef = {
  id: "armour-blast-vest",
  dressed: true,
  parts: [
    ...panels(0.062, 0.135, 0.27, 0.285, "cordura-olive"),
    ...[-0.115, 0.115].flatMap((y) => strap(STRAP.map(([x, z]) => P(x, y, z)), { mat: "cordura-olive", w: 0.026, h: 0.007, round: 0.01 })),
    // The charges: four across the front, three across the back, one at each side.
    ...[-0.112, -0.038, 0.038, 0.112].flatMap((y) => charge(0.185, 0.245, y, -0.09)),
    ...[-0.078, 0, 0.078].flatMap((y) => charge(-0.245, -0.185, y, -0.05)),
    { ...box(-0.04, 0.04, { mat: "charge-putty", w: 0.03, h: 0.055, round: 0.006, bevel: 0.005, turn: { yaw: Math.PI / 2 } }), at: P(0, 0.272, -0.12) },
    { ...box(-0.04, 0.04, { mat: "charge-putty", w: 0.03, h: 0.055, round: 0.006, bevel: 0.005, turn: { yaw: Math.PI / 2 } }), at: P(0, -0.272, -0.12) },
    // The wiring: red along the tops of the front charges to the detonator, yellow along their feet, blue round the side.
    ...wire("wire-red", [0.238, 0.11, -0.025], [0.24, 0.035, -0.022], [0.24, -0.04, -0.024], [0.238, -0.11, -0.02], [0.22, -0.125, 0.06]),
    ...wire("wire-yellow", [0.238, 0.105, -0.152], [0.24, -0.035, -0.155], [0.226, -0.15, -0.14], [0.13, -0.24, -0.11], [0, -0.29, -0.06]),
    ...wire("wire-blue", [0.24, 0.12, -0.09], [0.15, 0.25, -0.05], [0, 0.29, -0.02], [-0.16, 0.25, -0.01], [-0.238, 0.08, -0.005]),
    // The detonator box high on the left of the chest, its arming lamp.
    box(0.155, 0.215, { mat: "polymer", w: 0.032, h: 0.04, y: -0.118, z: 0.1, round: 0.008, bevel: 0.004 }),
    disc(P(0.19, -0.118, 0.142), { mat: "lamp-red", r: 0.0075, h: 0.003, anim: "light" }),
    box(0.2, 0.218, { mat: "black", w: 0.012, h: 0.008, y: -0.13, z: 0.115 }),
  ],
};

/** The trigger clipped to the right strap while the vest is not armed. */
const TRIGGER_CLIPPED: ModelDef = {
  id: "armour-blast-trigger-clip",
  dressed: true,
  parts: [tube(0.13, 0.19, { mat: "polymer", r: 0.016, solid: true, y: 0.12, z: 0.18, bevel: 0.005, turn: { pitch: -0.9 } }), disc(P(0.11, 0.12, 0.22), { mat: "wire-red", r: 0.011, h: 0.006, turn: { pitch: -0.9 } })],
};

/** The trigger in the left fist (the hand's frame: x along the forearm), its red button under the thumb, the cord off its foot. */
const TRIGGER_HELD: ModelDef = {
  id: "armour-blast-trigger",
  dressed: true,
  parts: [
    tube(-0.03, 0.05, { mat: "polymer", r: 0.018, solid: true, z: 0.015, bevel: 0.006, turn: { pitch: 0.9 } }),
    shell(P(0.035, 0, 0.06), P(0.012, 0.012, 0.008), "wire-red", { pitch: 0.9 }),
    seg(P(-0.03, 0, -0.01), P(-0.11, 0.03, -0.09), { mat: "black", w: 0.004, h: 0.004 }),
  ],
};

export const BLAST_MODELS: readonly ModelDef[] = [VEST, TRIGGER_CLIPPED, TRIGGER_HELD];

export const BLAST_LOOK: ArmourLook = {
  id: "blast-vest",
  bulk: 1.05,
  pieces: [
    { model: "armour-blast-vest", on: "chest", led: true },
    { model: "armour-blast-trigger-clip", on: "chest", only: "idle" },
    { model: "armour-blast-trigger", on: "handL", only: "armed" },
  ],
  vest: { blink: [0.7, 9], blast: { size: 3.2, light: 2.4, burning: 9, smoke: 1.8, boom: true } },
};
