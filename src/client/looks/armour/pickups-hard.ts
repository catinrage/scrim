/**
 * The hard armours as they lie on the floor (pickups.ts; the words: pickup-kit.ts) — each set down as a soldier would
 * leave it, nobody's (no side's colour), its lamps dark:
 *
 *  - the heavy set stacked: the breastplate on its back, its collar and straps, the two pauldrons nested on it and a
 *    combat helmet on top;
 *  - the juggernaut's stacked the same: its breastplate edged in steel, its gorget, a pauldron three lames deep, and
 *    its helmet on top, the slit across its sloped face plate;
 *  - the riot gear: the helmet on its rim, its visor raised, a shin guard, a shoulder cap and an elbow pad by it;
 *  - the exoskeleton folded flat: its spine and pack, its hip ring, its legs folded up alongside with their pistons,
 *    its arms across the pack, its cables.
 */
import { box, disc, P, tube } from "../model-parts";
import type { ModelDef, PartDef, Point3 } from "../model-types";
import { juggernautHelmet, juggernautPauldron } from "./juggernaut";
import { seg, shell } from "./kit";
import { buckle, cord, moved, pickup } from "./pickup-kit";
import { riotHelmet } from "./riot";

/** A combat helmet sitting on its rim (z 0 the rim): its shell, the rubber edge, rails along its sides, a mount at the brow, the chin strap's ends. */
function combatHelmet(): PartDef[] {
  return [
    shell(P(0, 0, 0), P(0.135, 0.12, 0.11), "plate-grey"),
    shell(P(0, 0, -0.004), P(0.138, 0.123, 0.03), "rubber"),
    ...[-1, 1].map((s) => seg(P(-0.06, s * 0.117, 0.035), P(0.06, s * 0.117, 0.035), { mat: "polymer", w: 0.008, h: 0.012, round: 0.004 })),
    { ...box(-0.016, 0.016, { mat: "polymer", w: 0.026, h: 0.012, round: 0.008, bevel: 0.004, turn: { pitch: -0.7 } }), at: P(0.115, 0, 0.06) },
    ...[-1, 1].map((s) => seg(P(0.0, s * 0.11, -0.01), P(0.07, s * 0.04, -0.025), { mat: "webbing-black", w: 0.008, h: 0.002 })),
  ];
}

/** A heavy pauldron lying crown up at `at`, turned `yaw`: its crown, two lames, the steel comb. */
const pauldron = (at: Point3, yaw: number): PartDef[] =>
  moved(
    [
      shell(P(0, 0, 0), P(0.11, 0.1, 0.04), "plate-grey"),
      shell(P(0, 0.075, -0.012), P(0.1, 0.06, 0.03), "plate-grey", { roll: 0.5 }),
      shell(P(0, 0.12, -0.025), P(0.085, 0.045, 0.024), "plate-grey", { roll: 0.7 }),
      seg(P(-0.08, 0, 0.038), P(0.08, 0, 0.038), { mat: "armour-steel", w: 0.008, h: 0.008, round: 0.006 }),
    ],
    at.x,
    at.y,
    at.z,
    yaw,
  );

const HEAVY = pickup("armour-pickup-heavy", [
  // The breastplate on its back, edged in steel; a belly lame at its foot, its padded collar at its neck, its straps.
  shell(P(0, 0, -0.006), P(0.226, 0.266, 0.062), "armour-steel"),
  shell(P(0, 0, 0), P(0.22, 0.26, 0.07), "plate-grey"),
  shell(P(-0.2, 0, 0.0), P(0.07, 0.2, 0.045), "plate-grey", { pitch: 0.1 }),
  disc(P(0.215, 0, 0.0), { mat: "cordura-wolf", r: 0.11, h: 0.03, bevel: 0.02, detail: "ribs", n: 4 }),
  ...[-1, 1].flatMap((s) => [...cord([P(0.16, s * 0.12, 0.045), P(0.26, s * 0.15, 0.02), P(0.31, s * 0.13, 0.006)], "cordura-wolf", 0.022, 0.006), buckle(P(0.3, s * 0.132, 0.012), 0.2 * s)]),
  // The pauldrons, one nested on the other; the helmet on top.
  ...pauldron(P(-0.06, -0.09, 0.075), 0.3),
  ...pauldron(P(-0.03, 0.08, 0.09), -0.5),
  ...moved(combatHelmet(), 0.02, 0.0, 0.15, 0.5),
], 0.32);

const JUGGERNAUT = pickup("armour-pickup-juggernaut", [
  // The breastplate on its back: thick black plate edged in steel, its keel, its belly lames; the gorget at its neck.
  shell(P(0, 0, -0.008), P(0.25, 0.3, 0.075), "armour-steel"),
  shell(P(0, 0, 0), P(0.244, 0.294, 0.085), "plate-black"),
  seg(P(0.19, 0, 0.055), P(-0.12, 0, 0.082), { mat: "armour-steel", w: 0.016, h: 0.014, round: 0.01 }),
  ...[-0.2, -0.27].map((x, i) => shell(P(x, 0, 0.01 - i * 0.012), P(0.07, 0.23 - i * 0.02, 0.05), "plate-black", { pitch: 0.15 })),
  disc(P(0.24, 0, 0.02), { mat: "plate-black", r: 0.15, h: 0.035, bevel: 0.02 }),
  disc(P(0.24, 0, 0.0555), { mat: "armour-steel", r: 0.13, h: 0.003 }),
  ...[-0.16, -0.06, 0.06, 0.16].map((y) => shell(P(0.15, y, 0.072), P(0.011, 0.011, 0.009), "armour-steel")),
  // A pauldron on it; the helmet on top.
  ...moved(juggernautPauldron(), -0.06, -0.16, 0.085, 0.5),
  ...moved(juggernautHelmet(), 0.04, 0.07, 0.2, -0.6),
], 0.34);

/** A riot pad lying face up (x along it): its padding quilted in navy, the hard satin shell over it, its rubber rim, two straps across. */
function riotPad(len: number, w: number, cup: number): PartDef[] {
  return [
    box(-len, len, { mat: "cordura-navy", w: w + 0.008, h: 0.012, z: 0.012, round: w * 0.8, bevel: 0.008, detail: "ribs", n: 4 }),
    shell(P(0, 0, 0.022), P(len * 0.95, w, 0.026), "rubber"),
    shell(P(0, 0, 0.026), P(len * 0.92, w * 0.94, 0.03), "shell-black"),
    ...(cup > 0 ? [shell(P(len * 0.85, 0, 0.034), P(cup, cup * 1.05, cup * 0.7), "shell-black")] : []),
    ...[-0.45, 0.35].map((k) => box(len * k - 0.012, len * k + 0.012, { mat: "webbing-black", w: w + 0.02, h: 0.003, z: 0.004, round: 0.004 })),
  ];
}

const RIOT = pickup("armour-pickup-riot", [
  // The helmet on its rim, its visor raised; a shin guard with its knee cup, a shoulder cap and an elbow pad by it.
  ...moved(riotHelmet(), -0.08, 0.02, 0.145, 0.5),
  ...moved(riotPad(0.16, 0.055, 0.06), 0.0, -0.19, 0.0, -0.3),
  ...moved(riotPad(0.09, 0.075, 0), 0.18, 0.13, 0.0, 1.6),
  ...moved(riotPad(0.07, 0.045, 0.045), 0.17, -0.02, 0.0, 0.9),
], 0.32);

const EXO = pickup("armour-pickup-exo", [
  // The spine down the middle, its vertebrae; the pack at its top, its cover and its vents.
  seg(P(-0.3, 0, 0.022), P(0.18, 0, 0.022), { mat: "exo-chrome", w: 0.009, h: 0.009, round: 0.008 }),
  ...[-0.24, -0.15, -0.06, 0.03].map((x) => box(x - 0.022, x + 0.022, { mat: "exo-alloy", w: 0.038, h: 0.016, z: 0.022, round: 0.008, bevel: 0.004 })),
  box(0.08, 0.26, { mat: "exo-carbon", w: 0.1, h: 0.035, z: 0.04, round: 0.025, bevel: 0.01 }),
  box(0.1, 0.24, { mat: "exo-orange", w: 0.085, h: 0.006, z: 0.077, round: 0.02, bevel: 0.004 }),
  box(0.13, 0.2, { mat: "exo-carbon", w: 0.05, h: 0.003, z: 0.085, round: 0.01, detail: "ribs", n: 6 }),
  // The hip ring across its foot.
  ...cord([P(-0.3, -0.17, 0.02), P(-0.33, -0.08, 0.02), P(-0.34, 0.0, 0.02), P(-0.33, 0.08, 0.02), P(-0.3, 0.17, 0.02)], "exo-alloy", 0.016, 0.012),
  // The legs folded up alongside: thigh struts, the knees' actuators, the shin struts folded back over them with their
  // pistons, the foot plates.
  ...[-1, 1].flatMap((s) => [
    seg(P(-0.3, s * 0.19, 0.02), P(0.12, s * 0.2, 0.02), { mat: "exo-alloy", w: 0.016, h: 0.012, round: 0.008, bevel: 0.004 }),
    disc(P(0.14, s * 0.2, 0.025), { mat: "exo-alloy", r: 0.032, h: 0.016, bevel: 0.006 }),
    disc(P(0.14, s * 0.2, 0.0425), { mat: "exo-orange", r: 0.018, h: 0.002 }),
    seg(P(0.12, s * 0.235, 0.05), P(-0.22, s * 0.24, 0.05), { mat: "exo-alloy", w: 0.014, h: 0.011, round: 0.008, bevel: 0.004 }),
    tube(-0.12, 0.02, { mat: "exo-carbon", r: 0.014, solid: true, y: s * 0.212, z: 0.042, bevel: 0.004 }),
    tube(0.02, 0.1, { mat: "exo-chrome", r: 0.006, solid: true, y: s * 0.212, z: 0.042 }),
    box(-0.27, -0.2, { mat: "exo-carbon", w: 0.035, h: 0.008, y: s * 0.24, z: 0.063, round: 0.012, bevel: 0.004 }),
  ]),
  // The arms folded across the pack, their elbows; its cables.
  ...[-1, 1].flatMap((s) => [
    seg(P(0.2, s * 0.11, 0.09), P(0.05, s * 0.2, 0.068), { mat: "exo-alloy", w: 0.012, h: 0.01, round: 0.007, bevel: 0.004 }),
    seg(P(0.05, s * 0.2, 0.068), P(0.25, s * 0.28, 0.03), { mat: "exo-alloy", w: 0.012, h: 0.01, round: 0.007, bevel: 0.004 }),
    disc(P(0.05, s * 0.2, 0.072), { mat: "exo-alloy", r: 0.022, h: 0.012, bevel: 0.004 }),
    ...cord([P(0.08, s * 0.07, 0.06), P(-0.02, s * 0.12, 0.03), P(-0.1, s * 0.17, 0.03)], "rubber", 0.006),
  ]),
], 0.34);

export const HARD_PICKUPS: readonly ModelDef[] = [HEAVY, JUGGERNAUT, RIOT, EXO];
