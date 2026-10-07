/**
 * Plain protection, four steps of it, drawn so they read as a family that escalates — from overhead, by what covers the
 * torso round the head and what sits on the shoulders (client/looks/armour/types.ts; the frames: client/rig/armour-
 * frames.ts). Each covers the torso as a vest does: a panel over the front of the chest and one over the back, the
 * shirt showing in the band across the shoulders where the straps run (the panels are shells over the front and the
 * back of the torso's dome, a little proud of it):
 *
 *  - **Light vest**: slim soft armour in ranger-green cordura — the two panels, padded straps with the side's colour on
 *    each, a cummerbund, a radio in its pouch on the right of the chest with its antenna up past the shoulder.
 *  - **Plate carrier**: coyote — boxy plate bags front and back over the panels, wide padded straps, three magazine
 *    pouches across the chest standing out ahead of it, an admin pouch, a drag handle across the top of the back.
 *  - **Heavy armour**: hard ceramic plate in a wolf-grey cover — a breastplate and a back plate in one curve each, belly
 *    lames, side plates; a raised padded collar round the neck; layered pauldrons on the shoulders with the side's
 *    colour on their crowns; a groin plate and plates down the thighs.
 *  - **Juggernaut**: its own file (juggernaut.ts).
 */
import { box, disc } from "../model-parts";
import type { MaterialId, ModelDef, PartDef } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, pouch, seg, shell, strap } from "./kit";
import type { ArmourLook } from "./types";

/**
 * The two panels over the torso: the front's shell centred `cx` ahead of the chest's centre, the back's as far behind,
 * radii (rx, ry, rz) — proud of the torso's dome over its front and its back, under it in the band across the
 * shoulders (the shirt shows there).
 */
export function panels(cx: number, rx: number, ry: number, rz: number, mat: MaterialId, back: MaterialId = mat): PartDef[] {
  return [shell(P(cx, 0, -0.005), P(rx, ry, rz), mat), shell(P(-cx, 0, 0.005), P(rx * 1.01, ry * 1.005, rz * 1.02), back)];
}

/** A padded strap over each shoulder at ±y through these (x, z) points; the side's colour where it crosses the top. */
export function shoulderStraps(y: number, path: readonly (readonly [number, number])[], w: number, h: number, mat: MaterialId): PartDef[] {
  const out: PartDef[] = [];
  const top = path.reduce((a, b) => (b[1] > a[1] ? b : a));
  for (const side of [-1, 1]) {
    out.push(...strap(path.map(([x, z]) => P(x, side * y, z)), { mat, w, h, round: w * 0.4 }));
    out.push(box(top[0] - 0.04, top[0] + 0.04, { mat: "team-band", w: w * 0.7, h: 0.0025, y: side * y, z: top[1] + h + 0.0012, round: 0.006 }));
  }
  return out;
}

// ------------------------------------------------------------------ the light vest

/** The straps hug the torso over the trapezius (its surface at y = ±0.115, a centimetre out). */
const LIGHT_STRAP: readonly (readonly [number, number])[] = [
  [0.138, 0.15],
  [0.082, 0.245],
  [0, 0.288],
  [-0.082, 0.245],
  [-0.138, 0.15],
];

const VEST_LIGHT: ModelDef = {
  id: "armour-vest-light",
  dressed: true,
  parts: [
    ...panels(0.062, 0.133, 0.27, 0.287, "cordura-ranger"),
    // The cummerbund round the waist, its elastic darker; the hook-and-loop tab where it closes in front.
    shell(P(0, 0, -0.14), P(0.19, 0.276, 0.08), "webbing-black", undefined, "ribs", 5),
    box(0.17, 0.205, { mat: "velcro-coyote", w: 0.075, h: 0.04, z: -0.12, round: 0.02, bevel: 0.006 }),
    ...shoulderStraps(0.115, LIGHT_STRAP, 0.027, 0.008, "cordura-ranger"),
    // The radio on the right of the chest (the left shoulder carries the lamp): its pouch, the set's dark top, the
    // antenna up past the shoulder.
    ...pouch(0.135, 0.052, 0.12, 0.155, 0.028, 0.05, "cordura-ranger", "webbing-black"),
    box(0.145, 0.18, { mat: "polymer", w: 0.022, h: 0.01, y: 0.12, z: 0.212, round: 0.006, bevel: 0.003 }),
    seg(P(0.165, 0.13, 0.21), P(0.09, 0.19, 0.46), { mat: "black", w: 0.005, h: 0.005, round: 0.004 }),
    // A pen on the left of the chest.
    box(0.15, 0.19, { mat: "polymer", w: 0.009, h: 0.032, y: -0.13, z: 0.13, round: 0.008, bevel: 0.003 }),
  ],
};

// ------------------------------------------------------------------ the plate carrier

/** The carrier's straps: wide and padded, from the front plate over the shoulder to the back's. */
const CARRIER_STRAP: readonly (readonly [number, number])[] = [
  [0.17, 0.165],
  [0.11, 0.24],
  [0.05, 0.288],
  [0, 0.298],
  [-0.05, 0.288],
  [-0.11, 0.24],
  [-0.175, 0.18],
];

const PLATE_CARRIER: ModelDef = {
  id: "armour-plate-carrier",
  dressed: true,
  parts: [
    ...panels(0.07, 0.15, 0.274, 0.29, "cordura-coyote"),
    // The plate bags: boxy, standing up in front of the chest and behind the back, the front cut lower at the neck.
    box(0.165, 0.238, { mat: "cordura-coyote", w: 0.152, h: 0.19, z: -0.03, round: 0.045, bevel: 0.016 }),
    box(-0.242, -0.168, { mat: "cordura-coyote", w: 0.156, h: 0.198, z: -0.005, round: 0.045, bevel: 0.016 }),
    // Webbing across the back plate's face, in rows.
    { ...box(-0.13, 0.13, { mat: "webbing-coyote", w: 0.13, h: 0.003, detail: "ribs", n: 6, turn: { pitch: Math.PI / 2 } }), at: P(-0.245, 0, -0.03) },
    // The cummerbund, in rows of webbing.
    shell(P(0, 0, -0.125), P(0.2, 0.282, 0.09), "cordura-coyote", undefined, "ribs", 4),
    ...shoulderStraps(0.11, CARRIER_STRAP, 0.034, 0.012, "webbing-coyote"),
    // Three magazine pouches across the front, standing out ahead of the chest (overhead: three flaps in a row).
    ...[-0.083, 0, 0.083].flatMap((y) => pouch(0.232, 0.062, y, -0.11, 0.036, 0.078, "cordura-coyote", "webbing-coyote")),
    // An admin pouch over them, its loop panel for a patch.
    box(0.232, 0.258, { mat: "cordura-coyote", w: 0.11, h: 0.045, z: 0.035, round: 0.02, bevel: 0.008 }),
    box(0.258, 0.262, { mat: "velcro-coyote", w: 0.08, h: 0.03, z: 0.04, round: 0.008 }),
    // The drag handle across the top of the back plate: its webbing loop and the rubber grip on it.
    seg(P(-0.205, -0.05, 0.18), P(-0.21, -0.042, 0.225), { mat: "webbing-coyote", w: 0.016, h: 0.005 }),
    seg(P(-0.205, 0.05, 0.18), P(-0.21, 0.042, 0.225), { mat: "webbing-coyote", w: 0.016, h: 0.005 }),
    seg(P(-0.21, -0.046, 0.23), P(-0.21, 0.046, 0.23), { mat: "rubber", w: 0.014, h: 0.011, round: 0.01 }),
  ],
};

// ------------------------------------------------------------------ heavy armour

const HEAVY_STRAP: readonly (readonly [number, number])[] = [
  [0.14, 0.2],
  [0.07, 0.276],
  [0, 0.302],
  [-0.07, 0.276],
  [-0.14, 0.205],
];

const HEAVY_CHEST: ModelDef = {
  id: "armour-heavy-chest",
  dressed: true,
  parts: [
    // The cover the plates ride in, wolf-grey, wrapped round the sides under the arms.
    shell(P(0, 0, -0.07), P(0.21, 0.292, 0.21), "cordura-wolf"),
    // The breastplate and the back plate: hard ceramic, each one curve.
    ...panels(0.075, 0.162, 0.296, 0.306, "plate-grey"),
    // Belly lames under the breastplate, each a little further in.
    box(0.175, 0.232, { mat: "plate-grey", w: 0.17, h: 0.038, z: -0.215, round: 0.03, bevel: 0.01, turn: { pitch: 0.14 } }),
    box(0.16, 0.218, { mat: "plate-grey", w: 0.155, h: 0.036, z: -0.275, round: 0.03, bevel: 0.01, turn: { pitch: 0.2 } }),
    // Side plates under the arms.
    box(-0.1, 0.1, { mat: "plate-grey", w: 0.024, h: 0.11, y: 0.285, z: -0.1, round: 0.02, bevel: 0.008 }),
    box(-0.1, 0.1, { mat: "plate-grey", w: 0.024, h: 0.11, y: -0.285, z: -0.1, round: 0.02, bevel: 0.008 }),
    ...shoulderStraps(0.105, HEAVY_STRAP, 0.04, 0.013, "cordura-wolf"),
    // The raised collar: a plate ring round the neck, its steel rim, and the padded roll on it, higher behind.
    disc(P(-0.012, 0, 0.27), { mat: "plate-grey", r: 0.16, h: 0.03, bevel: 0.014 }),
    disc(P(-0.012, 0, 0.299), { mat: "armour-steel", r: 0.152, h: 0.005, bevel: 0.004 }),
    disc(P(-0.022, 0, 0.32), { mat: "cordura-wolf", r: 0.135, h: 0.02, bevel: 0.016, detail: "ribs", n: 6 }),
    // Two pouches low on the front.
    ...[-0.07, 0.07].flatMap((y) => pouch(0.228, 0.05, y, -0.13, 0.05, 0.06, "cordura-wolf", "webbing-black")),
  ],
};

/**
 * A pauldron on the right shoulder's cap (its frame: z out of the cap, y out from the body): a domed plate, its steel
 * rim, two lames below stepping out and down, the side's colour on its crown, two rivets, the strap round the arm.
 */
const HEAVY_PAULDRON: ModelDef = {
  id: "armour-heavy-pauldron-r",
  dressed: true,
  parts: [
    shell(P(0, 0.035, 0.014), P(0.13, 0.114, 0.045), "armour-steel"),
    shell(P(0, 0.03, 0.03), P(0.122, 0.106, 0.055), "plate-grey"),
    seg(P(-0.095, 0.03, 0.078), P(0.095, 0.03, 0.078), { mat: "armour-steel", w: 0.008, h: 0.009, round: 0.007 }),
    box(-0.045, 0.045, { mat: "team-band", w: 0.012, h: 0.003, y: 0.065, z: 0.07, round: 0.008, turn: { roll: 0.45 } }),
    ...[-0.085, 0.085].map((x) => shell(P(x, 0.035, 0.07), P(0.009, 0.009, 0.008), "armour-steel")),
    shell(P(0.0, 0.092, -0.042), P(0.112, 0.074, 0.04), "plate-grey", { roll: 0.5 }),
    shell(P(0.0, 0.098, -0.05), P(0.116, 0.077, 0.03), "armour-steel", { roll: 0.5 }),
    shell(P(0.0, 0.12, -0.1), P(0.098, 0.057, 0.032), "plate-grey", { roll: 0.75 }),
    shell(P(0.0, 0.06, -0.11), P(0.07, 0.07, 0.016), "webbing-black", { roll: 0.6 }),
  ],
};

/** The groin plate hung from a heavy belt (the pelvis's frame). */
const HEAVY_GROIN: ModelDef = {
  id: "armour-heavy-groin",
  dressed: true,
  parts: [
    shell(P(0, 0, 0.0), P(0.142, 0.19, 0.05), "cordura-wolf", undefined, "ribs", 3),
    box(0.12, 0.165, { mat: "plate-grey", w: 0.09, w1: 0.07, h: 0.09, z: -0.12, round: 0.03, bevel: 0.01, turn: { pitch: -0.12 } }),
    box(0.155, 0.172, { mat: "armour-steel", w: 0.088, h: 0.006, z: -0.03, round: 0.008, bevel: 0.003 }),
  ],
};

/** A plate down the right thigh's front (its frame: x down the bone from the hip, z forward), its straps behind. */
const HEAVY_THIGH: ModelDef = {
  id: "armour-heavy-thigh-r",
  dressed: true,
  parts: [
    shell(P(0.17, 0.008, 0.03), P(0.155, 0.093, 0.084), "plate-grey"),
    shell(P(0.3, 0.008, 0.032), P(0.03, 0.088, 0.08), "armour-steel"),
    shell(P(0.1, 0, -0.005), P(0.018, 0.088, 0.088), "webbing-black"),
    shell(P(0.24, 0, -0.005), P(0.018, 0.08, 0.08), "webbing-black"),
  ],
};

export const PROTECTION_MODELS: readonly ModelDef[] = [
  VEST_LIGHT,
  PLATE_CARRIER,
  HEAVY_CHEST,
  HEAVY_PAULDRON,
  mirrorModel(HEAVY_PAULDRON, "armour-heavy-pauldron-l"),
  HEAVY_GROIN,
  HEAVY_THIGH,
  mirrorModel(HEAVY_THIGH, "armour-heavy-thigh-l"),
];

export const PROTECTION_LOOKS: readonly ArmourLook[] = [
  { id: "vest-light", pieces: [{ model: "armour-vest-light", on: "chest" }] },
  { id: "plate-carrier", pieces: [{ model: "armour-plate-carrier", on: "chest" }], bulk: 1.05 },
  {
    id: "heavy-armour",
    // The shoulder lamp on top of the pauldron.
    lamp: P(0, -0.02, 0.06),
    pieces: [
      { model: "armour-heavy-groin", on: "pelvis" },
      { model: "armour-heavy-thigh-r", on: "thighR" },
      { model: "armour-heavy-thigh-l", on: "thighL" },
      { model: "armour-heavy-chest", on: "chest" },
      { model: "armour-heavy-pauldron-r", on: "shoulderR" },
      { model: "armour-heavy-pauldron-l", on: "shoulderL" },
    ],
    gait: "heavy",
    bulk: 1.12,
    back: true,
  },
];
