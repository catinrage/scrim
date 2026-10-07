/**
 * Riot gear: dark navy fatigues (suits.ts `suit-riot`) under satin black hard shells — a glossy navy helmet with its smoked visor
 * raised over the brow and a neck guard behind; a padded chest protector, hard plates in three bands across the front
 * and one across the back; hard shoulder caps two lames deep; cups over the elbows, guards down the forearms; knee cups
 * and shin guards. The side's colour is a band round each upper arm and a stripe across the back of the helmet. No
 * words, no badge: no organisation's.
 */
import { box, disc } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";
import { mirrorModel } from "./mirror";
import { P, seam, seg, shell, type Ellipsoid } from "./kit";
import type { ArmourLook } from "./types";

/** The helmet's dome and its visor (raised, standing proud of the dome over the brow and the temples). */
const DOME: Ellipsoid = { c: P(-0.005, 0, 0.028), r: P(0.15, 0.14, 0.136) };
const VISOR: Ellipsoid = { c: P(0.05, 0, 0.015), r: P(0.13, 0.155, 0.13) };

/**
 * The riot helmet (the head's frame; a pickup's too): the neck guard behind, the glossy dome and its rubber rim, the
 * smoked visor raised over the brow — from overhead a glassy crescent over the front of the dome, a rubber lip where
 * it meets it —, its pivots either side.
 */
export function riotHelmet(): PartDef[] {
  return [
    shell(P(-0.105, 0, -0.07), P(0.07, 0.13, 0.075), "cordura-black"),
    shell(DOME.c, DOME.r, "shell-riot"),
    shell(P(-0.005, 0, -0.005), P(0.154, 0.144, 0.08), "rubber"),
    shell(VISOR.c, VISOR.r, "visor-smoke"),
    ...seam(DOME, VISOR, -1.75, 1.75, 10, { mat: "rubber", w: 0.006, h: 0.005, round: 0.005 }),
    { ...disc(P(0.005, 0.15, 0.03), { mat: "black", r: 0.026, h: 0.008, bevel: 0.004 }), turn: { yaw: 0, pitch: 0, roll: Math.PI / 2 } },
    { ...disc(P(0.005, -0.15, 0.03), { mat: "black", r: 0.026, h: 0.008, bevel: 0.004 }), turn: { yaw: 0, pitch: 0, roll: Math.PI / 2 } },
  ];
}

const HELMET: ModelDef = {
  id: "armour-riot-helmet",
  dressed: true,
  // The side's colour across the back of the shell.
  parts: [...riotHelmet(), box(-0.16, -0.11, { mat: "team-band", w: 0.11, h: 0.012, z: 0.07, round: 0.01 })],
};

const CHEST: ModelDef = {
  id: "armour-riot-chest",
  dressed: true,
  parts: [
    // The padded protector, then its hard bands across the front and the plate across the back.
    shell(P(0, 0, -0.02), P(0.208, 0.29, 0.25), "cordura-navy", undefined, "ribs", 5),
    ...[0.1, -0.02, -0.14].map((z, i) => box(0.19, 0.238, { mat: "shell-navy", w: 0.16 - i * 0.012, h: 0.052, z, round: 0.035, bevel: 0.012, turn: { pitch: 0.06 * (i - 1) } })),
    box(-0.245, -0.19, { mat: "shell-navy", w: 0.175, h: 0.16, z: 0.0, round: 0.05, bevel: 0.014 }),
    // The padded collar.
    disc(P(-0.02, 0, 0.255), { mat: "cordura-navy", r: 0.14, h: 0.03, bevel: 0.022 }),
  ],
};

/** A hard shoulder cap (the right cap's frame), two lames deep. */
const RIOT_SHOULDER: ModelDef = {
  id: "armour-riot-shoulder-r",
  dressed: true,
  parts: [
    shell(P(0, 0.04, 0.025), P(0.115, 0.1, 0.06), "shell-black"),
    seg(P(-0.085, 0.04, 0.08), P(0.085, 0.04, 0.08), { mat: "rubber", w: 0.009, h: 0.008, round: 0.007 }),
    shell(P(0, 0.1, -0.05), P(0.1, 0.07, 0.038), "shell-black", { roll: 0.55 }),
    shell(P(0, 0.06, -0.1), P(0.06, 0.07, 0.014), "webbing-black", { roll: 0.6 }),
  ],
};

/** The right forearm's guard down its outer face, the elbow's cup at its root (the forearm's frame starts at the elbow). */
const RIOT_FOREARM: ModelDef = {
  id: "armour-riot-forearm-r",
  dressed: true,
  parts: [shell(P(0.14, 0, 0.03), P(0.12, 0.062, 0.05), "shell-black"), shell(P(-0.005, 0, 0.02), P(0.065, 0.068, 0.068), "shell-black")],
};

/** The right shin's guard and its knee cup (the shin's frame starts at the knee). */
const RIOT_SHIN: ModelDef = {
  id: "armour-riot-shin-r",
  dressed: true,
  parts: [shell(P(0.21, 0, 0.04), P(0.19, 0.072, 0.06), "shell-black"), shell(P(0.0, 0, 0.055), P(0.075, 0.08, 0.062), "shell-black"), box(0.1, 0.13, { mat: "webbing-black", w: 0.075, h: 0.012, z: 0.0, round: 0.01 })],
};

/** The side's colour round the right upper arm. */
const BAND: ModelDef = {
  id: "armour-riot-band-r",
  dressed: true,
  parts: [shell(P(0.12, 0, 0), P(0.024, 0.07, 0.07), "team-band")],
};

export const RIOT_MODELS: readonly ModelDef[] = [
  HELMET,
  CHEST,
  RIOT_SHOULDER,
  mirrorModel(RIOT_SHOULDER, "armour-riot-shoulder-l"),
  RIOT_FOREARM,
  mirrorModel(RIOT_FOREARM, "armour-riot-forearm-l"),
  RIOT_SHIN,
  mirrorModel(RIOT_SHIN, "armour-riot-shin-l"),
  BAND,
  mirrorModel(BAND, "armour-riot-band-l"),
];

export const RIOT_LOOK: ArmourLook = {
  id: "riot-gear",
  // The shoulder lamp on the shoulder cap.
  lamp: P(0, 0, 0.047),
  suit: "suit-riot",
  hood: true,
  gait: "heavy",
  bulk: 1.12,
  pieces: [
    { model: "armour-riot-shin-r", on: "shinR" },
    { model: "armour-riot-shin-l", on: "shinL" },
    { model: "armour-riot-chest", on: "chest" },
    { model: "armour-riot-band-r", on: "upperArmR" },
    { model: "armour-riot-band-l", on: "upperArmL" },
    { model: "armour-riot-forearm-r", on: "forearmR" },
    { model: "armour-riot-forearm-l", on: "forearmL" },
    { model: "armour-riot-shoulder-r", on: "shoulderR" },
    { model: "armour-riot-shoulder-l", on: "shoulderL" },
    { model: "armour-riot-helmet", on: "head" },
  ],
};
