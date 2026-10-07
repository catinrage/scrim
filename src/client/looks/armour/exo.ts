/**
 * The exo-suit: an exposed exoskeleton strapped over the soldier's own kit — a jointed alloy spine down the back, a
 * power pack high on it with its cooling fins, a hazard-orange cover and a small status lamp (dim: no bloom), cable
 * runs from it to the shoulders and the hips; a yoke over the shoulders to their actuators; struts down the outer
 * faces of the arms and legs, actuators at the elbows, the hips and the knees; and pistons that work with the gait —
 * each a cylinder on one limb and its chrome rod on the next, so the rod slides in and out as the joint bends. The side's
 * colour is a stripe down the pack. It walks with a crisp, mechanical step (rig/gait-styles.ts `servo`).
 */
import { box, disc, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, seg, shell } from "./kit";
import type { ArmourLook } from "./types";

/** An actuator facing out along +y at `at` (a joint's housing): an alloy drum, its orange cap. */
function actuator(x: number, y: number, z: number, r: number): PartDef[] {
  const side = { yaw: 0, pitch: 0, roll: Math.PI / 2 };
  return [
    { ...disc(P(x, y, z), { mat: "exo-alloy", r, h: r * 0.45, bevel: r * 0.25 }), turn: side },
    { ...disc(P(x, y + Math.sign(y || 1) * r * 0.5, z), { mat: "exo-orange", r: r * 0.6, h: r * 0.12, bevel: r * 0.1 }), turn: side },
  ];
}

const SPINE: ModelDef = {
  id: "armour-exo-spine",
  dressed: true,
  parts: [
    // The spine: a chrome rod and the alloy vertebrae on it.
    seg(P(-0.21, 0, -0.28), P(-0.215, 0, 0.21), { mat: "exo-chrome", w: 0.009, h: 0.009, round: 0.008 }),
    ...[-0.22, -0.12, -0.02, 0.08].map((z) => box(-0.235, -0.19, { mat: "exo-alloy", w: 0.042, h: 0.032, z, round: 0.012, bevel: 0.006 })),
    // The pack: carbon, its fins, the orange cover, the status lamp on top, the side's stripe down its back.
    box(-0.335, -0.235, { mat: "exo-carbon", w: 0.1, h: 0.115, z: 0.03, round: 0.025, bevel: 0.01 }),
    box(-0.35, -0.335, { mat: "exo-alloy", w: 0.07, h: 0.085, z: 0.03, round: 0.006, detail: "ribs", n: 7, turn: { yaw: Math.PI / 2 } }),
    box(-0.325, -0.245, { mat: "exo-orange", w: 0.088, h: 0.012, z: 0.15, round: 0.02, bevel: 0.006 }),
    disc(P(-0.3, 0.06, 0.164), { mat: "lamp-green", r: 0.009, h: 0.003, anim: "light" }),
    box(-0.352, -0.348, { mat: "team-band", w: 0.012, h: 0.09, y: -0.075, z: 0.03, round: 0.004 }),
    // The yoke over the shoulders, out to their actuators.
    ...[-1, 1].flatMap((s) => [
      seg(P(-0.2, s * 0.035, 0.215), P(-0.06, s * 0.15, 0.29), { mat: "exo-alloy", w: 0.02, h: 0.011, round: 0.01 }),
      seg(P(-0.06, s * 0.15, 0.29), P(0.01, s * 0.2, 0.265), { mat: "exo-alloy", w: 0.02, h: 0.011, round: 0.01 }),
      // Cable runs: from the pack to the yoke, and down to the hips.
      seg(P(-0.29, s * 0.105, 0.11), P(-0.08, s * 0.17, 0.27), { mat: "rubber", w: 0.008, h: 0.008, round: 0.007 }),
      seg(P(-0.29, s * 0.105, -0.06), P(-0.13, s * 0.2, -0.27), { mat: "rubber", w: 0.008, h: 0.008, round: 0.007 }),
    ]),
  ],
};

/** The hips: a carbon belt, an actuator over each hip joint. */
const HIPS: ModelDef = {
  id: "armour-exo-hips",
  dressed: true,
  parts: [shell(P(-0.01, 0, 0), P(0.15, 0.205, 0.042), "exo-carbon"), ...actuator(0, 0.205, -0.03, 0.05), ...actuator(0, -0.205, -0.03, 0.05)],
};

/** The right shoulder's actuator (its cap's frame: y out from the body). */
const SHOULDER: ModelDef = {
  id: "armour-exo-shoulder-r",
  dressed: true,
  parts: actuator(0, 0.075, -0.005, 0.048),
};

/** The right upper arm (its frame: x down the bone, z out): a strut down its outer face, a piston's cylinder, the elbow's actuator. */
const ARM: ModelDef = {
  id: "armour-exo-arm-r",
  dressed: true,
  parts: [
    seg(P(0.04, 0, 0.078), P(0.27, 0, 0.07), { mat: "exo-alloy", w: 0.016, h: 0.007, round: 0.008 }),
    tube(0.07, 0.22, { mat: "exo-alloy", r: 0.015, solid: true, y: -0.035, z: 0.062, bevel: 0.004 }),
    shell(P(0.12, 0, 0.0), P(0.022, 0.07, 0.07), "exo-carbon"),
    { ...disc(P(0.3, 0, 0.07), { mat: "exo-alloy", r: 0.032, h: 0.013, bevel: 0.006 }) },
    disc(P(0.3, 0, 0.085), { mat: "exo-orange", r: 0.018, h: 0.003 }),
  ],
};

/** The right forearm (from the elbow): its strut, the piston's chrome rod reaching back into the arm's cylinder, a wrist cuff. */
const FOREARM: ModelDef = {
  id: "armour-exo-forearm-r",
  dressed: true,
  parts: [
    seg(P(0.03, 0, 0.066), P(0.24, 0, 0.056), { mat: "exo-alloy", w: 0.014, h: 0.006, round: 0.007 }),
    tube(-0.06, 0.11, { mat: "exo-chrome", r: 0.0075, solid: true, y: -0.035, z: 0.058, bevel: 0.002 }),
    shell(P(0.22, 0, 0), P(0.024, 0.06, 0.06), "exo-carbon"),
  ],
};

/** The right thigh (x down the bone, z forward, y out): a strut down its outer face, a piston's cylinder in front, the knee's actuator, a cuff. */
const THIGH: ModelDef = {
  id: "armour-exo-thigh-r",
  dressed: true,
  parts: [
    seg(P(0.04, 0.09, 0.0), P(0.43, 0.077, 0.0), { mat: "exo-alloy", w: 0.008, h: 0.019, round: 0.008 }),
    tube(0.1, 0.32, { mat: "exo-alloy", r: 0.017, solid: true, y: 0.03, z: 0.088, bevel: 0.004 }),
    shell(P(0.2, 0, 0.0), P(0.025, 0.092, 0.092), "exo-carbon"),
    ...actuator(0.46, 0.085, 0.0, 0.04),
  ],
};

/** The right shin (from the knee): its strut, the piston's chrome rod reaching up into the thigh's cylinder, the ankle's actuator. */
const SHIN: ModelDef = {
  id: "armour-exo-shin-r",
  dressed: true,
  parts: [
    seg(P(0.04, 0.075, 0.0), P(0.38, 0.07, 0.0), { mat: "exo-alloy", w: 0.008, h: 0.016, round: 0.007 }),
    tube(-0.13, 0.13, { mat: "exo-chrome", r: 0.0085, solid: true, y: 0.03, z: 0.082, bevel: 0.002 }),
    shell(P(0.24, 0, 0.0), P(0.022, 0.072, 0.072), "exo-carbon"),
    ...actuator(0.4, 0.07, 0.0, 0.03),
  ],
};

export const EXO_MODELS: readonly ModelDef[] = [
  SPINE,
  HIPS,
  SHOULDER,
  mirrorModel(SHOULDER, "armour-exo-shoulder-l"),
  ARM,
  mirrorModel(ARM, "armour-exo-arm-l"),
  FOREARM,
  mirrorModel(FOREARM, "armour-exo-forearm-l"),
  THIGH,
  mirrorModel(THIGH, "armour-exo-thigh-l"),
  SHIN,
  mirrorModel(SHIN, "armour-exo-shin-l"),
];

export const EXO_LOOK: ArmourLook = {
  id: "exo-suit",
  // The shoulder lamp on the actuator, by the yoke.
  lamp: P(0, -0.02, 0.07),
  back: true,
  gait: "servo",
  bulk: 1.04,
  led: 1,
  pieces: [
    { model: "armour-exo-shin-r", on: "shinR" },
    { model: "armour-exo-shin-l", on: "shinL" },
    { model: "armour-exo-thigh-r", on: "thighR" },
    { model: "armour-exo-thigh-l", on: "thighL" },
    { model: "armour-exo-hips", on: "pelvis" },
    { model: "armour-exo-spine", on: "chest", led: true },
    { model: "armour-exo-forearm-r", on: "forearmR" },
    { model: "armour-exo-forearm-l", on: "forearmL" },
    { model: "armour-exo-arm-r", on: "upperArmR" },
    { model: "armour-exo-arm-l", on: "upperArmL" },
    { model: "armour-exo-shoulder-r", on: "shoulderR" },
    { model: "armour-exo-shoulder-l", on: "shoulderL" },
  ],
};
