/**
 * The juggernaut: the last step of plain protection, a walking wall — layered black plate, edged in dark steel, over a
 * quilted black undersuit (suits.ts `suit-juggernaut`), every joint covered: a heavy rounded helmet with a narrow visor
 * slit and the side's colour down its crest; a high gorget; a thick breastplate over two belly lames, a back plate with
 * a raised spine; huge pauldrons, three lames deep; plates on the upper arms and the forearms, cops at the elbows;
 * tassets at the hips; cuisses, knee cops and greaves. Its silhouette is half as wide again as a soldier's; it stomps
 * (rig/gait-styles.ts `stomp`).
 */
import { box, disc } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, seg, shell } from "./kit";
import type { ArmourLook } from "./types";

/** A plate along a box, its dark steel lip along its top edge. */
function plate(x0: number, x1: number, w: number, z0: number, z1: number, round = 0.04): PartDef[] {
  return [
    box(x0, x1, { mat: "plate-black", w, h: (z1 - z0) / 2, z: (z0 + z1) / 2, round, bevel: 0.014 }),
    box(x0 - 0.004, x1 + 0.004, { mat: "armour-steel", w: w * 0.97, h: 0.009, z: z1 - 0.004, round: round * 0.5, bevel: 0.006 }),
  ];
}

const CHEST: ModelDef = {
  id: "armour-jugger-chest",
  dressed: true,
  parts: [
    // The padded cover all round, wider than any body: from overhead the slab the plates ride on.
    shell(P(0, 0, -0.06), P(0.235, 0.32, 0.23), "quilt-black", undefined, "ribs", 6),
    // The breastplate and the back plate over the torso's dome, thick; the plate's face and its lip in front.
    shell(P(0.08, 0, 0.0), P(0.175, 0.315, 0.318), "plate-black"),
    shell(P(-0.08, 0, 0.01), P(0.178, 0.318, 0.325), "plate-black"),
    ...plate(0.21, 0.29, 0.19, -0.13, 0.15),
    // The belly's two lames under the breastplate, each a little further in.
    box(0.195, 0.268, { mat: "plate-black", w: 0.172, h: 0.04, z: -0.165, round: 0.03, bevel: 0.012, turn: { pitch: 0.12 } }),
    box(0.185, 0.252, { mat: "plate-black", w: 0.158, h: 0.04, z: -0.235, round: 0.03, bevel: 0.012, turn: { pitch: 0.18 } }),
    // The back plate's slab and the raised spine down it.
    ...plate(-0.305, -0.215, 0.2, -0.22, 0.17),
    box(-0.322, -0.295, { mat: "armour-steel", w: 0.026, h: 0.18, z: -0.02, round: 0.02, bevel: 0.008 }),
    // Side plates under the arms.
    box(-0.12, 0.12, { mat: "plate-black", w: 0.028, h: 0.13, y: 0.305, z: -0.09, round: 0.03, bevel: 0.01 }),
    box(-0.12, 0.12, { mat: "plate-black", w: 0.028, h: 0.13, y: -0.305, z: -0.09, round: 0.03, bevel: 0.01 }),
    // The gorget: a thick plate collar, its steel rim, the helmet sitting down in it.
    disc(P(-0.015, 0, 0.29), { mat: "plate-black", r: 0.19, h: 0.045, bevel: 0.022 }),
    disc(P(-0.015, 0, 0.333), { mat: "armour-steel", r: 0.174, h: 0.006, bevel: 0.005 }),
    // Rivets along the breastplate's lip.
    ...[-0.13, -0.045, 0.045, 0.13].map((y) => shell(P(0.29, y, 0.12), P(0.008, 0.012, 0.012), "armour-steel")),
  ],
};

/**
 * The helmet (the head's frame): a heavy dome, flattened on top, sitting down on a squared face plate that juts ahead
 * of it with a narrow visor slit across it under a steel brow; cheek flanges; a skirt over the nape; the side's colour
 * down a steel crest.
 */
const HELMET: ModelDef = {
  id: "armour-jugger-helmet",
  dressed: true,
  parts: [
    shell(P(-0.075, 0, -0.07), P(0.13, 0.17, 0.1), "plate-black"),
    shell(P(-0.012, 0, 0.035), P(0.172, 0.162, 0.138), "plate-black"),
    // The face plate: squared, tapering forward, its slit and the brow over it, vents down the jaw.
    box(0.04, 0.185, { mat: "plate-black", w: 0.135, w1: 0.105, h: 0.1, h1: 0.085, z: -0.01, round: 0.05, bevel: 0.018 }),
    seg(P(0.15, -0.1, 0.068), P(0.15, 0.1, 0.068), { mat: "armour-steel", w: 0.024, h: 0.014, round: 0.012 }),
    box(0.178, 0.19, { mat: "stealth-visor", w: 0.08, h: 0.01, z: 0.036, round: 0.006, bevel: 0.003 }),
    ...[-0.045, 0, 0.045].map((y) => box(0.176, 0.19, { mat: "black", w: 0.007, h: 0.026, y, z: -0.045, round: 0.005 })),
    // Cheek flanges either side.
    shell(P(0.03, 0.15, -0.02), P(0.09, 0.03, 0.08), "plate-black"),
    shell(P(0.03, -0.15, -0.02), P(0.09, 0.03, 0.08), "plate-black"),
    // The crest: a steel ridge from brow to nape, the side's colour along its top.
    seg(P(0.115, 0, 0.135), P(-0.14, 0, 0.135), { mat: "armour-steel", w: 0.019, h: 0.035, round: 0.015 }),
    seg(P(0.105, 0, 0.171), P(-0.13, 0, 0.171), { mat: "team-band", w: 0.012, h: 0.004, round: 0.008 }),
  ],
};

/** A pauldron on the right shoulder's cap: a huge flattened crown, its steel rim, three lames stepping out and down (each edged), the side's colour on its crown. */
const PAULDRON: ModelDef = {
  id: "armour-jugger-pauldron-r",
  dressed: true,
  parts: [
    shell(P(0, 0.05, 0.01), P(0.18, 0.162, 0.05), "armour-steel"),
    shell(P(0, 0.045, 0.03), P(0.172, 0.154, 0.075), "plate-black"),
    box(-0.07, 0.07, { mat: "team-band", w: 0.016, h: 0.004, y: 0.05, z: 0.104, round: 0.008 }),
    ...[-0.12, 0.12].map((x) => shell(P(x, 0.045, 0.074), P(0.012, 0.012, 0.01), "armour-steel")),
    ...[
      [0.13, -0.058, 0.152, 0.1, 0.045, 0.55],
      [0.168, -0.125, 0.134, 0.08, 0.04, 0.8],
      [0.192, -0.19, 0.116, 0.06, 0.034, 1.0],
    ].flatMap(([y, z, rx, ry, rz, roll]) => [shell(P(0, y! + 0.006, z! - 0.008), P(rx! + 0.006, ry! + 0.006, rz! * 0.6), "armour-steel", { roll }), shell(P(0, y!, z!), P(rx!, ry!, rz!), "plate-black", { roll })]),
  ],
};

/** A plate wrapping a limb's bone from `x0` to `x1` (its frame: x along it, z its outer face), `r` round, a steel band at its end. */
function limbPlate(id: string, x0: number, x1: number, r: number, cop: number): ModelDef {
  const parts: PartDef[] = [shell(P((x0 + x1) / 2, 0, 0.012), P((x1 - x0) / 2, r, r), "plate-black"), shell(P(x1 - 0.015, 0, 0.012), P(0.02, r * 1.04, r * 1.04), "armour-steel")];
  if (cop > 0) parts.push(shell(P(x1 + 0.02, 0, 0.03), P(cop * 0.85, cop, cop * 0.9), "armour-steel"));
  return { id, dressed: true, parts };
}

const REREBRACE = limbPlate("armour-jugger-arm-r", 0.03, 0.27, 0.09, 0.07);
const VAMBRACE = limbPlate("armour-jugger-forearm-r", 0.03, 0.26, 0.074, 0);
const CUISSE = limbPlate("armour-jugger-thigh-r", 0.03, 0.4, 0.108, 0.08);
const GREAVE = limbPlate("armour-jugger-shin-r", 0.05, 0.4, 0.085, 0);

/** The tassets at the hips (the pelvis's frame): a heavy belt, a plate hung in front and one over each hip. */
const TASSETS: ModelDef = {
  id: "armour-jugger-tassets",
  dressed: true,
  parts: [
    shell(P(0, 0, 0.0), P(0.165, 0.215, 0.06), "plate-black"),
    box(0.13, 0.19, { mat: "plate-black", w: 0.11, w1: 0.09, h: 0.1, z: -0.12, round: 0.03, bevel: 0.012, turn: { pitch: -0.15 } }),
    { ...box(-0.11, 0.11, { mat: "plate-black", w: 0.035, h: 0.1, round: 0.03, bevel: 0.012, turn: { roll: 0.25 } }), at: P(0.02, 0.21, -0.11) },
    { ...box(-0.11, 0.11, { mat: "plate-black", w: 0.035, h: 0.1, round: 0.03, bevel: 0.012, turn: { roll: -0.25 } }), at: P(0.02, -0.21, -0.11) },
  ],
};

export const JUGGERNAUT_MODELS: readonly ModelDef[] = [
  CHEST,
  HELMET,
  PAULDRON,
  mirrorModel(PAULDRON, "armour-jugger-pauldron-l"),
  REREBRACE,
  mirrorModel(REREBRACE, "armour-jugger-arm-l"),
  VAMBRACE,
  mirrorModel(VAMBRACE, "armour-jugger-forearm-l"),
  CUISSE,
  mirrorModel(CUISSE, "armour-jugger-thigh-l"),
  GREAVE,
  mirrorModel(GREAVE, "armour-jugger-shin-l"),
  TASSETS,
];

export const JUGGERNAUT_LOOK: ArmourLook = {
  id: "juggernaut",
  suit: "suit-juggernaut",
  hood: true,
  back: true,
  gait: "stomp",
  bulk: 1.35,
  pieces: [
    { model: "armour-jugger-shin-r", on: "shinR" },
    { model: "armour-jugger-shin-l", on: "shinL" },
    { model: "armour-jugger-thigh-r", on: "thighR" },
    { model: "armour-jugger-thigh-l", on: "thighL" },
    { model: "armour-jugger-tassets", on: "pelvis" },
    { model: "armour-jugger-chest", on: "chest" },
    { model: "armour-jugger-forearm-r", on: "forearmR" },
    { model: "armour-jugger-forearm-l", on: "forearmL" },
    { model: "armour-jugger-arm-r", on: "upperArmR" },
    { model: "armour-jugger-arm-l", on: "upperArmL" },
    { model: "armour-jugger-pauldron-r", on: "shoulderR" },
    { model: "armour-jugger-pauldron-l", on: "shoulderL" },
    { model: "armour-jugger-helmet", on: "head" },
  ],
};
