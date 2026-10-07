/**
 * The blast vest: a plain olive load vest with charges stuffed into it — putty-coloured blocks in their film, a turn
 * of grey tape round each, two rows of four across the front and two of three across the back (tipped out of their
 * pockets: from overhead their faces show), one on each side, two taped along each shoulder —, the wiring run between
 * them and over the shoulders (red, yellow, blue), a black detonator box high on the left of the chest with its small
 * arming lamp (dim: no bloom), and the trigger, a black grip with a red button, clipped to the right strap — raised in
 * the left fist on its cord while the vest is armed (`only`). No group's symbols, flags or words. Its arming and its
 * blast: client/systems/armour-fx.ts (the look's `vest`).
 */
import { box, disc, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, seg, shell, strap } from "./kit";
import { panels } from "./protection";
import type { ArmourLook } from "./types";

/** The vest's panels: their middle `CX` either way along x, their radii (the shells the charges sit on). */
const CX = 0.062;
const R = { x: 0.135, y: 0.27, z: 0.285 } as const;

/**
 * A charge on the vest's front (`front`) or back panel, its middle across at `y` and up at `z`: a block in its film
 * (4 × 7 × 11 cm) sat on the panel, its face out along the panel's normal tipped `tip` rad further up (stuffed into a
 * pocket that sags open: from overhead its face shows), a turn of grey tape round it.
 */
function charge(front: boolean, y: number, z: number, tip = 0.25): PartDef[] {
  const s = front ? 1 : -1;
  const c = s * CX;
  const k = Math.sqrt(Math.max(0.02, 1 - (y / R.y) ** 2 - (z / R.z) ** 2));
  const x = c + s * R.x * k;
  // The panel's normal there, then tipped up.
  const nx = (x - c) / (R.x * R.x);
  const ny = y / (R.y * R.y);
  const nz = z / (R.z * R.z);
  const yaw = Math.atan2(ny, nx);
  const pitch = Math.atan2(nz, Math.hypot(nx, ny)) + tip;
  const fx = Math.cos(yaw) * Math.cos(pitch);
  const fy = Math.sin(yaw) * Math.cos(pitch);
  const fz = Math.sin(pitch);
  const at = P(x + fx * 0.02, y + fy * 0.02, z + fz * 0.02);
  const turn = { yaw, pitch };
  return [
    { ...box(-0.02, 0.02, { mat: "charge-putty", w: 0.035, h: 0.055, round: 0.007, bevel: 0.006, turn }), at },
    { ...box(-0.022, 0.022, { mat: "tape-grey", w: 0.037, h: 0.009, round: 0.004, bevel: 0.002, turn }), at: P(at.x - Math.cos(yaw) * Math.sin(pitch) * 0.022, at.y - Math.sin(yaw) * Math.sin(pitch) * 0.022, at.z + Math.cos(pitch) * 0.022) },
  ];
}

const STRAP: readonly (readonly [number, number])[] = [
  [0.15, 0.13],
  [0.07, 0.262],
  [-0.07, 0.262],
  [-0.15, 0.13],
];

/** A wire through the points. */
const wire = (mat: string, ...pts: readonly [number, number, number][]): PartDef[] => strap(pts.map(([x, y, z]) => P(x, y, z)), { mat, w: 0.0055, h: 0.0055, round: 0.005 });

const VEST: ModelDef = {
  id: "armour-blast-vest",
  dressed: true,
  parts: [
    ...panels(CX, R.x, R.y, R.z, "cordura-olive"),
    ...[-0.115, 0.115].flatMap((y) => strap(STRAP.map(([x, z]) => P(x, y, z)), { mat: "cordura-olive", w: 0.026, h: 0.007, round: 0.01 })),
    // The charges: two rows of four across the front, two of three across the back, one on each side.
    ...[-0.135, -0.045, 0.045, 0.135].flatMap((y) => [...charge(true, y, 0.15, 0.35), ...charge(true, y, 0.01)]),
    ...[-0.1, 0, 0.1].flatMap((y) => [...charge(false, y, 0.19, 0.7), ...charge(false, y, 0.05, 0.35)]),
    { ...box(-0.04, 0.04, { mat: "charge-putty", w: 0.03, h: 0.055, round: 0.006, bevel: 0.005, turn: { yaw: Math.PI / 2, pitch: 0.3 } }), at: P(0, 0.272, -0.08) },
    { ...box(-0.04, 0.04, { mat: "charge-putty", w: 0.03, h: 0.055, round: 0.006, bevel: 0.005, turn: { yaw: -Math.PI / 2, pitch: 0.3 } }), at: P(0, -0.272, -0.08) },
    // The wiring: red from the detonator along the upper row and over the left shoulder to the back's; yellow along
    // the lower row and round the side; blue over the right shoulder.
    ...wire("wire-red", [0.215, -0.125, 0.125], [0.225, -0.05, 0.215], [0.215, 0.09, 0.215], [0.17, 0.16, 0.21], [0.05, 0.19, 0.29], [-0.08, 0.15, 0.27], [-0.19, 0.06, 0.225]),
    ...wire("wire-yellow", [0.25, 0.13, 0.06], [0.262, 0, 0.065], [0.25, -0.15, 0.06], [0.12, -0.25, 0.04], [-0.12, -0.25, 0.05], [-0.245, -0.08, 0.07]),
    ...wire("wire-blue", [0.205, 0.05, 0.215], [0.08, -0.17, 0.285], [-0.06, -0.17, 0.285], [-0.2, -0.05, 0.215]),
    // The detonator box high on the left of the chest, its arming lamp.
    box(0.17, 0.225, { mat: "polymer", w: 0.032, h: 0.04, y: -0.2, z: 0.1, round: 0.008, bevel: 0.004, turn: { pitch: 0.4 } }),
    disc(P(0.21, -0.2, 0.135), { mat: "lamp-red", r: 0.0075, h: 0.003, anim: "light", turn: { pitch: 0.4 } }),
  ],
};

/** Charges taped on the right shoulder (its cap's frame): a pad, two blocks along it each in a turn of tape, wires over them. */
const SHOULDER: ModelDef = {
  id: "armour-blast-shoulder-r",
  dressed: true,
  parts: [
    shell(P(0, 0.02, 0.05), P(0.1, 0.07, 0.03), "cordura-olive"),
    ...[-0.042, 0.042].flatMap((x) => [
      box(x - 0.038, x + 0.038, { mat: "charge-putty", w: 0.034, h: 0.02, y: 0.02, z: 0.088, round: 0.006, bevel: 0.005 }),
      box(x - 0.008, x + 0.008, { mat: "tape-grey", w: 0.037, h: 0.022, y: 0.02, z: 0.088, round: 0.004, bevel: 0.002 }),
    ]),
    seg(P(-0.095, 0.0, 0.11), P(0.095, 0.028, 0.111), { mat: "wire-red", w: 0.0055, h: 0.0055, round: 0.005 }),
    seg(P(-0.09, 0.05, 0.109), P(0.09, 0.046, 0.11), { mat: "wire-yellow", w: 0.0055, h: 0.0055, round: 0.005 }),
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

export const BLAST_MODELS: readonly ModelDef[] = [VEST, SHOULDER, mirrorModel(SHOULDER, "armour-blast-shoulder-l"), TRIGGER_CLIPPED, TRIGGER_HELD];

export const BLAST_LOOK: ArmourLook = {
  id: "blast-vest",
  // The shoulder lamp ahead of the shoulder's blocks.
  lamp: P(0.02, -0.015, 0.075),
  bulk: 1.05,
  pieces: [
    { model: "armour-blast-vest", on: "chest", led: true },
    { model: "armour-blast-shoulder-r", on: "shoulderR" },
    { model: "armour-blast-shoulder-l", on: "shoulderL" },
    { model: "armour-blast-trigger-clip", on: "chest", only: "idle" },
    { model: "armour-blast-trigger", on: "handL", only: "armed" },
  ],
  vest: { blink: [0.7, 9], blast: { size: 3.2, light: 2.4, burning: 9, smoke: 1.8, boom: true } },
};
