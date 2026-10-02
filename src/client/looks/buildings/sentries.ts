/**
 * Buildings, batch 2's looks (the definitions: sim/content/buildings/sentries.ts): the sentries' guns as items — the
 * flash, tracers, brass and voice of each, by the item its mount carries (P7a's recipe, as a nest's M2) —, their
 * icons (side views in the kill feed's 64 × 20 frame: the build menu's, and the kill feed's for what a sentry does
 * to someone), their models, and how each building is drawn: what stands, and the head that turns on it.
 */
import { SENTRIES } from "../../../sim/content/buildings/sentries";
import type { SplashLook } from "../../wall-splash";
import type { IconDef, ItemLook, ShotVoice } from "../types";
import type { BuildingLooksBatch } from "./index";
import { siteModel } from "./model-kit";
import { BORE, HEAD_Z, KICK, SENTRY_BASE, SENTRY_HEAD, SENTRY_HEAD_TWIN, SENTRY_MODELS, SENTRY_OPTIC, SENTRY_SPOT, SENTRY_WRECK, SPOT_AT } from "./sentry-models";
import type { BuildingLook } from "./types";

const P = (x: number, y: number, z: number) => ({ x, y, z });
const BRASS: [number, number, number] = [0.88, 0.56, 0.16];

/** A 5.56's exit wound, as a rifle's. */
const SPLASH: SplashLook = { spread: 0.42, wound: 0.2, count: 120, size: 0.016, mist: 0.8, core: 0.55, drips: [2, 4], dripLength: [0.25, 0.8], dripWidth: 0.008, foot: 0.3, footChance: 1 };

/** The Sentry Turret's gun: a tight, hard, mechanical bark — little low end, a short tail, its bolt loud in it: a burst reads as a rattle. */
const SENTRY_VOICE: ShotVoice = {
  crack: { freq: 3500, decay: 0.008, gain: 1.05 },
  body: { freq: 1550, to: 640, q: 1.05, decay: 0.07, gain: 2.25 },
  thump: { f0: 145, f1: 62, decay: 0.065, gain: 0.5 },
  tail: { freq: 1150, to: 300, decay: 0.34, gain: 0.25 },
  action: { at: 0.02, freq: 3700, gain: 0.16 },
};

/** The Sentry Turret's gun as an item: a narrow flash, a bright tracer every other round, brass out of its chute; its twin's head with two barrels. */
const SENTRY_GUN_LOOK: ItemLook = {
  id: "sentry-gun",
  model: SENTRY_HEAD.id,
  hold: "rifle",
  reload: "none",
  fire: "gun",
  gun: { flash: 0.3, stretch: 1.95, light: 1.15, reach: 6.5, kick: 0, shake: 0, casing: { width: 0.026, stretch: 1.4, color: BRASS, delay: 0 }, mag: null, smoke: 2, tracer: 1.1, splash: SPLASH },
  sound: { shot: SENTRY_VOICE, casing: "brass", casingDelay: 0.3, draw: "rifle", clatter: 1.4 },
  icon: "sentry-turret",
  modes: [{ mode: "twin", model: SENTRY_HEAD_TWIN.id }],
};

const ICONS: readonly IconDef[] = [
  {
    // A sentry turret side on, its gun to the right: the tripod's legs and column, the can at the receiver's back, the
    // sensor pod over it, the shield's plate, the barrel and its flash hider.
    id: "sentry-turret",
    path: [
      "M14 4.2H31V8.6H14Z",
      "M8.4 5.4H13.4V10.6H8.4Z",
      "M18.6 2H26.6V3.8H18.6Z",
      "M31.6 0.8H34V12H31.6Z",
      "M34 5.4H52.4V7H34Z",
      "M52.4 4.4H57V8H52.4Z",
      "M20.8 8.6H24.2V11.6H20.8Z",
      "M20.6 11.2H24.4L34.4 18.2V19.6H31.2L22.5 13.6L13.8 19.6H10.6V18.2Z",
    ].join(""),
  },
];

/** The site of each of the batch's buildings: stakes and tape round its footprint (its definition's box). */
const SITES = SENTRIES.buildings.map((d) => siteModel(`${d.id}-site`, d.geometry.length, d.geometry.width));

const BUILDING_LOOKS: readonly BuildingLook[] = [
  {
    id: "sentry-turret",
    icon: "sentry-turret",
    model: SENTRY_BASE.id,
    site: "sentry-turret-site",
    wreck: SENTRY_WRECK.id,
    // The column and the three legs; the head throws its own (it turns).
    shadow: [
      { a: P(0, 0, 0.1), b: P(0, 0, 0.86), r: 0.075 },
      { a: P(0.05, -0.04, 0.48), b: P(0.38, -0.35, 0.03), r: 0.03 },
      { a: P(0.05, 0.04, 0.48), b: P(0.38, 0.35, 0.03), r: 0.03 },
      { a: P(-0.05, 0, 0.48), b: P(-0.41, 0, 0.03), r: 0.03 },
      { a: P(-0.2, 0, 0.7), b: P(-0.08, 0, 0.7), r: 0.1 },
    ],
    contact: 0.45,
    surface: "metal",
    char: 0.9,
    flames: 0.5,
    head: {
      z: HEAD_Z,
      from: 0.72,
      // (The twin gun is the head's own model in that mode: its gun's item look says which.)
      modules: [null, SENTRY_OPTIC.id, SENTRY_SPOT.id],
      eject: { at: P(-0.09, 0.115, BORE - 0.02), dir: P(-0.15, 1, 0.25) },
      laser: { at: P(0.1, 0.062, BORE + 0.107), beam: { color: [5, 0.06, 0.03], width: 0.008, day: 0.34, night: 1, haze: 1 } },
      spot: { at: SPOT_AT, glare: 0.3 },
      lamp: P(-0.2, 0, BORE + 0.105),
      kick: KICK * 0.45,
      droop: 0.42,
      // The receiver and barrel, and the shield across them.
      shadow: [
        { a: P(-0.38, 0, BORE), b: P(0.62, 0, BORE), r: 0.085 },
        { a: P(0.1, -0.38, BORE + 0.02), b: P(0.1, 0.38, BORE + 0.02), r: 0.15 },
      ],
    },
  },
];

/** Batch 2: the sentries' guns, and the sentries. */
export const SENTRY_LOOKS: BuildingLooksBatch = {
  id: "sentries",
  icons: ICONS,
  looks: [SENTRY_GUN_LOOK],
  models: [...SENTRY_MODELS, ...SITES],
  buildings: BUILDING_LOOKS,
};
