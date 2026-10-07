/**
 * The juggernaut: the last step of plain protection, a walking wall — layered black plate, edged in dark steel, over a
 * quilted black undersuit (suits.ts `suit-juggernaut`), every joint covered: a heavy rounded helmet, its face plate
 * sloping forward under a steel brow with the narrow visor slit across the slope (seen from overhead), the side's colour
 * down its crest; a high gorget; a breastplate with a keel down its middle over two belly lames, a back plate with a
 * raised spine; huge pauldrons, three lames deep, edged; the upper arms and the forearms in two lames each, cops at
 * the elbows; tassets at the hips; cuisses in three lames, knee cops, greaves with a ridge down the shin. Its
 * silhouette is half as wide again as a soldier's; it stomps (rig/gait-styles.ts `stomp`).
 */
import { box, disc } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, seg, shell } from "./kit";
import type { ArmourLook } from "./types";

const CHEST: ModelDef = {
  id: "armour-jugger-chest",
  dressed: true,
  parts: [
    // The padded cover all round, wider than any body: from overhead the slab the plates ride on.
    shell(P(0, 0, -0.06), P(0.235, 0.322, 0.23), "quilt-black", undefined, "ribs", 6),
    // The breastplate and the back plate over the torso's dome, thick; each edged in steel where it meets the cover.
    shell(P(0.075, 0, -0.012), P(0.188, 0.322, 0.3), "armour-steel"),
    shell(P(0.08, 0, 0.0), P(0.184, 0.318, 0.318), "plate-black"),
    shell(P(-0.075, 0, -0.002), P(0.19, 0.325, 0.306), "armour-steel"),
    shell(P(-0.08, 0, 0.01), P(0.186, 0.321, 0.324), "plate-black"),
    // The keel down the breastplate's middle, and the raised spine down the back.
    seg(P(0.21, 0, 0.17), P(0.262, 0, -0.08), { mat: "armour-steel", w: 0.016, h: 0.018, round: 0.012 }),
    seg(P(-0.2, 0, 0.21), P(-0.268, 0, -0.1), { mat: "armour-steel", w: 0.022, h: 0.02, round: 0.014 }),
    // The belly's two lames under the breastplate, each a little further in.
    shell(P(0.14, 0, -0.17), P(0.135, 0.24, 0.07), "plate-black", { pitch: 0.25 }),
    shell(P(0.12, 0, -0.235), P(0.13, 0.22, 0.06), "plate-black", { pitch: 0.3 }),
    // Side plates under the arms.
    box(-0.12, 0.12, { mat: "plate-black", w: 0.028, h: 0.13, y: 0.305, z: -0.09, round: 0.03, bevel: 0.01 }),
    box(-0.12, 0.12, { mat: "plate-black", w: 0.028, h: 0.13, y: -0.305, z: -0.09, round: 0.03, bevel: 0.01 }),
    // The gorget: a thick plate collar, its steel rim, the helmet sitting down in it.
    disc(P(-0.015, 0, 0.292), { mat: "plate-black", r: 0.19, h: 0.045, bevel: 0.024 }),
    disc(P(-0.015, 0, 0.336), { mat: "armour-steel", r: 0.172, h: 0.005, bevel: 0.004 }),
    // Rivets along the breastplate's top.
    ...[-0.16, -0.08, 0.08, 0.16].map((y) => shell(P(0.2, y, 0.2), P(0.011, 0.011, 0.011), "armour-steel")),
  ],
};

/**
 * The helmet (the head's frame): a heavy dome over a skirt at the nape; the face plate a wedge sloping down and forward
 * from the brow, the visor slit across its slope under a steel brow; cheek flanges; the side's colour down a crest.
 */
export function juggernautHelmet(): PartDef[] {
  return [
    shell(P(-0.075, 0, -0.07), P(0.13, 0.17, 0.1), "plate-black"),
    shell(P(-0.02, 0, 0.04), P(0.168, 0.16, 0.135), "plate-black"),
    // The face plate: a wedge sloping down from the brow; its slit across the slope, the brow's steel ridge over it.
    { ...box(-0.07, 0.09, { mat: "plate-black", w: 0.132, w1: 0.1, h: 0.085, h1: 0.06, round: 0.05, bevel: 0.018, turn: { pitch: -0.42 } }), at: P(0.15, 0, -0.01) },
    { ...box(-0.011, 0.011, { mat: "stealth-visor", w: 0.08, h: 0.004, round: 0.004, turn: { pitch: -0.42 } }), at: P(0.205, 0, 0.044) },
    seg(P(0.17, -0.112, 0.078), P(0.17, 0.112, 0.078), { mat: "armour-steel", w: 0.02, h: 0.015, round: 0.012 }),
    ...[-0.045, 0, 0.045].map((y) => ({ ...box(-0.008, 0.008, { mat: "black", w: 0.006, h: 0.004, round: 0.004, turn: { pitch: -0.42 } }), at: P(0.232, y, 0.002) })),
    // Cheek flanges either side.
    shell(P(0.03, 0.148, -0.02), P(0.09, 0.03, 0.08), "plate-black"),
    shell(P(0.03, -0.148, -0.02), P(0.09, 0.03, 0.08), "plate-black"),
    // The crest: a steel ridge from brow to nape.
    seg(P(0.11, 0, 0.135), P(-0.15, 0, 0.135), { mat: "armour-steel", w: 0.019, h: 0.035, round: 0.015 }),
  ];
}

const HELMET: ModelDef = {
  id: "armour-jugger-helmet",
  dressed: true,
  // The side's colour along the crest's top.
  parts: [...juggernautHelmet(), seg(P(0.1, 0, 0.171), P(-0.14, 0, 0.171), { mat: "team-band", w: 0.012, h: 0.004, round: 0.008 })],
};

/** A pauldron (the right shoulder's cap's frame): a huge flattened crown with a steel comb, three lames stepping out and down (each edged). */
export function juggernautPauldron(): PartDef[] {
  return [
    shell(P(0, 0.05, 0.012), P(0.18, 0.162, 0.048), "armour-steel"),
    shell(P(0, 0.045, 0.03), P(0.172, 0.154, 0.068), "plate-black"),
    seg(P(-0.13, 0.05, 0.09), P(0.13, 0.05, 0.09), { mat: "armour-steel", w: 0.01, h: 0.012, round: 0.008 }),
    ...[-0.12, 0.12].map((x) => shell(P(x, 0.05, 0.066), P(0.012, 0.012, 0.01), "armour-steel")),
    ...[
      [0.13, -0.058, 0.152, 0.1, 0.042, 0.55],
      [0.168, -0.124, 0.134, 0.08, 0.038, 0.8],
      [0.192, -0.188, 0.116, 0.06, 0.032, 1.0],
    ].flatMap(([y, z, rx, ry, rz, roll]) => [shell(P(0, y! + 0.007, z! - 0.009), P(rx! + 0.006, ry! + 0.006, rz! * 0.6), "armour-steel", { roll }), shell(P(0, y!, z!), P(rx!, ry!, rz!), "plate-black", { roll })]),
  ];
}

/** The right pauldron worn: the side's colour on its crown. */
const PAULDRON: ModelDef = {
  id: "armour-jugger-pauldron-r",
  dressed: true,
  parts: [...juggernautPauldron(), box(-0.06, 0.06, { mat: "team-band", w: 0.012, h: 0.003, y: 0.09, z: 0.083, round: 0.008, turn: { roll: 0.4 } })],
};

/**
 * A limb's plating from `x0` to `x1` along its bone (its frame: x along it, z its outer face), `r` round, in `n` lames
 * — each a little wider than the one below it, a steel band at each edge —, a cop at its lower joint (`cop`), a ridge
 * down its outer face (`ridge`).
 */
function limbPlate(id: string, x0: number, x1: number, r: number, n: number, cop: number, ridge = false): ModelDef {
  const parts: PartDef[] = [];
  const step = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * step;
    const k = 1 - i * 0.04;
    parts.push(shell(P(a + step * 0.55, 0, 0.012), P(step * 0.62, r * k, r * k), "plate-black"));
    parts.push(shell(P(a + step * 1.08, 0, 0.012), P(0.012, r * k * 1.03, r * k * 1.03), "armour-steel"));
  }
  if (ridge) parts.push(seg(P(x0 + 0.03, 0, r + 0.006), P(x1 - 0.03, 0, r * 0.92 + 0.006), { mat: "armour-steel", w: 0.01, h: 0.01, round: 0.008 }));
  if (cop > 0) parts.push(shell(P(x1 + 0.02, 0, 0.03), P(cop * 0.85, cop, cop * 0.9), "armour-steel"), shell(P(x1 + 0.02, 0, cop * 0.85), P(cop * 0.4, cop * 0.45, 0.012), "plate-black"));
  return { id, dressed: true, parts };
}

const REREBRACE = limbPlate("armour-jugger-arm-r", 0.03, 0.27, 0.088, 2, 0.068);
const VAMBRACE = limbPlate("armour-jugger-forearm-r", 0.03, 0.26, 0.072, 2, 0, true);
const CUISSE = limbPlate("armour-jugger-thigh-r", 0.03, 0.4, 0.106, 3, 0.078, true);
const GREAVE = limbPlate("armour-jugger-shin-r", 0.05, 0.4, 0.084, 2, 0, true);

/** The tassets at the hips (the pelvis's frame): a heavy belt, a plate hung in front and one over each hip. */
const TASSETS: ModelDef = {
  id: "armour-jugger-tassets",
  dressed: true,
  parts: [
    shell(P(0, 0, 0.0), P(0.165, 0.215, 0.06), "plate-black"),
    shell(P(0, 0, 0.022), P(0.168, 0.218, 0.02), "armour-steel"),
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
  // The shoulder lamp out on the pauldron, past the gorget.
  lamp: P(0, -0.06, 0.075),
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
