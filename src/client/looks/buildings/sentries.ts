/**
 * Buildings, batch 2's looks (the definitions: sim/content/buildings/sentries.ts): the sentries' guns as items — the
 * flash, tracers, brass and voice of each, by the item its mount carries (P7a's recipe, as a nest's M2) —, their
 * icons (side views in the kill feed's 64 × 20 frame: the build menu's, and the kill feed's for what a sentry does
 * to someone), their models, and how each building is drawn: what stands, and the head that turns on it.
 */
import { SENTRIES } from "../../../sim/content/buildings/sentries";
import type { SplashLook } from "../../wall-splash";
import { FIRE_GAS_LOOKS } from "../fire-gas/looks";
import type { IconDef, ItemLook, ProjectileLook, ShotVoice } from "../types";
import { FLAME_BASE, FLAME_BORE, FLAME_HEAD, FLAME_HEAD_Z, FLAME_MODELS, FLAME_WRECK } from "./flame-models";
import type { BuildingLooksBatch } from "./index";
import { siteModel } from "./model-kit";
import { GUN_Z, INTERCEPTOR_BASE, INTERCEPTOR_CRADLE, INTERCEPTOR_GUN_MODEL, INTERCEPTOR_MODELS, INTERCEPTOR_WRECK } from "./interceptor-models";
import { MORTAR_BASE, MORTAR_CRADLE, MORTAR_MODELS, MORTAR_ROUND, MORTAR_TUBE, MORTAR_WRECK, ROUND_SPOTS, TUBE_Z } from "./mortar-models";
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

/** The flamethrower's own stream and voice (client/looks/fire-gas/): the Flame Sentry pours the same fuel. */
const FLAMER = FIRE_GAS_LOOKS.find((l) => l.id === "flamethrower")!;

/**
 * The Flame Sentry's nozzle as an item: the flamethrower's stream — a little slower and smaller: its reach is
 * shorter —, its pilot light at the nozzle, its loops (the roar while it pours); nothing of a gun's.
 */
const FLAME_NOZZLE_LOOK: ItemLook = {
  id: "flame-nozzle",
  model: FLAME_HEAD.id,
  hold: "hip",
  reload: "none",
  fire: "stream",
  sound: { stream: FLAMER.sound.stream!, draw: "rifle", clatter: 1.6 },
  icon: "flame-sentry",
  stream: { ...FLAMER.stream!, speed: 15, size: [0.1, 0.62], lightRadius: 8.5, pilot: { size: 0.055, color: [1.7, 0.85, 0.5], light: [1, 0.5, 0.22], reach: 2.2 } },
};

/**
 * The Spotter Mortar's tube as an item: a launcher's (the `projectile` style) — the shell's clank down the tube and
 * the thoomp are its launch's sound (audio/synth-mortar.ts), the puff out of its muzzle and the dust round its foot
 * its head's (`launch`: client/systems/effects-mortar.ts).
 */
const SPOTTER_TUBE_LOOK: ItemLook = {
  id: "spotter-tube",
  model: MORTAR_TUBE.id,
  hold: "rifle",
  reload: "none",
  fire: "projectile",
  sound: { draw: "rifle", clatter: 1.6, launch: "mortar" },
  icon: "spotter-mortar",
};

/**
 * Its shell in flight: the finned bomb larger than life (it reads from the camera's height), turning slowly; a
 * burst a third bigger than a grenade's; its whistle; and where it will land marked on the ground while it
 * whistles — a red ring as wide as most of its burst, closing.
 */
const SPOTTER_SHELL_LOOK: ProjectileLook = {
  id: "spotter-shell",
  model: MORTAR_ROUND.id,
  scale: 2.6,
  spin: 4,
  blast: { size: 1.35, light: 1.6, burning: 6 },
  incoming: "whistle",
  warn: { color: [2.4, 0.13, 0.05], share: 0.72 },
};

/** The Interceptor's gun: a short, hard, dry crack — twenty-five a second run into a rasp —, nothing low in it, no tail to speak of. */
const FLAK_VOICE: ShotVoice = {
  crack: { freq: 4300, decay: 0.006, gain: 0.85 },
  body: { freq: 1950, to: 920, q: 1.2, decay: 0.034, gain: 1.5 },
  thump: { f0: 185, f1: 92, decay: 0.04, gain: 0.4 },
  tail: { freq: 1500, to: 520, decay: 0.11, gain: 0.1 },
};

/**
 * The Interceptor's gun as an item: a rotary gun's stream (the `minigun` style: a flame at the muzzle every round,
 * its light, its brass and its smoke with every few), every round a bright tracer — they climb in a stream to what
 * it fires at —; no casing's clink of its own (twenty-five a second would be a hiss).
 */
const INTERCEPTOR_GUN_LOOK: ItemLook = {
  id: "interceptor-gun",
  model: INTERCEPTOR_GUN_MODEL.id,
  hold: "rifle",
  reload: "none",
  fire: "minigun",
  gun: { flash: 0.24, stretch: 2.5, light: 1.25, reach: 6.5, kick: 0, shake: 0, casing: { width: 0.022, stretch: 1.7, color: BRASS, delay: 0 }, mag: null, smoke: 1, tracer: 1.5, splash: SPLASH },
  sound: { shot: FLAK_VOICE, casing: "none", draw: "rifle", clatter: 1.5 },
  icon: "interceptor",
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
  {
    // A flame sentry side on, its nozzle to the right: the sled, a fuel bottle with its valve standing on it, the
    // pedestal, the burner's housing, the guard's plate, the flared nozzle, and a tongue of flame out of it.
    id: "flame-sentry",
    path: [
      "M5 17.6H34V19.4H5Z",
      "M7.6 6.4Q7.6 4.6 9.6 4.6H14.4Q16.4 4.6 16.4 6.4V17.6H7.6Z",
      "M10.6 2.6H13.4V4.6H10.6Z",
      "M22 10.4H26V17.6H22Z",
      "M17.4 4.6H33V10.4H17.4Z",
      "M33.6 2.4H36V12.6H33.6Z",
      "M36 6.2H41.4L44.4 5V10L41.4 8.8H36Z",
      "M45.4 7.6Q50.4 3.2 56.4 6Q61 8 60 8.4Q54.8 9.6 51 12Q47.4 13 45.4 10.2Z",
    ].join(""),
  },
  {
    // A spotter mortar side on: the deck on its outriggers, the cradle, the tube leaning up to the right with its
    // flared muzzle, the link's mast and its scanner at the back, and a shell on its way down ahead of it.
    id: "spotter-mortar",
    path: [
      "M7 16.6H39L41.6 19.4H4.4Z",
      "M17.6 14.4H30.4V16.6H17.6Z",
      "M20.4 8.6H27.6V14.4H20.4Z",
      "M20.6 11.6L23 14.8L40.6 4.4L38.6 1.4Z",
      "M37.6 0.8L42.6 3.4L41.2 5.6L36.4 2.8Z",
      "M9.6 4.2H11.4V16.6H9.6Z",
      "M6 2.4H15V4.2H6Z",
      "M52.2 6.6L54.4 4.2L57.6 7.4L59.4 11.4L55.4 9.8L52.2 9.4L50 11L49.4 8.2Z",
    ].join(""),
  },
  {
    // An interceptor side on: the pallet, the pedestal and the yoke, the radome's dome behind the gun, the barrels laid
    // up to the right, two rounds on their way and the burst of what they met.
    id: "interceptor",
    path: [
      "M6 17.8H40V19.6H6Z",
      "M16 11.6H30V17.8H16Z",
      "M19.6 8.8H26.4V11.6H19.6Z",
      "M9.4 6.4Q9.4 1.4 14.4 1.4Q19.4 1.4 19.4 6.4V9.6H9.4Z",
      "M22.4 9L24 11.4L40.8 6.4L40 3.8Z",
      "M43.6 3.4L46.6 2.5L47 3.7L44 4.6Z",
      "M49.4 1.7L52 0.9L52.4 2.1L49.8 2.9Z",
      "M58 0.6L59.2 3.6L62.4 2.6L60.6 5.4L63.4 7.2L60.2 7.6L60.6 10.8L58.2 8.6L55.8 10.8L56.2 7.6L53 7.2L55.8 5.4L54 2.6L57.2 3.6Z",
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
  {
    id: "flame-sentry",
    icon: "flame-sentry",
    model: FLAME_BASE.id,
    site: "flame-sentry-site",
    wreck: FLAME_WRECK.id,
    // The pump and pedestal, the two bottles; the head throws its own.
    shadow: [
      { a: P(0.06, 0, 0.15), b: P(0.06, 0, 0.78), r: 0.12 },
      { a: P(-0.27, -0.135, 0.12), b: P(-0.27, -0.135, 0.72), r: 0.11 },
      { a: P(-0.27, 0.135, 0.12), b: P(-0.27, 0.135, 0.72), r: 0.11 },
      { a: P(-0.38, -0.38, 0.03), b: P(0.38, 0.38, 0.03), r: 0.05 },
      { a: P(-0.38, 0.38, 0.03), b: P(0.38, -0.38, 0.03), r: 0.05 },
    ],
    contact: 0.55,
    surface: "metal",
    char: 0.92,
    flames: 1.5,
    head: {
      z: FLAME_HEAD_Z,
      from: 0.72,
      modules: [],
      lamp: P(-0.02, 0.04, FLAME_BORE + 0.085),
      kick: 0,
      droop: 0.38,
      // The burner and its nozzle, the guard across them.
      shadow: [
        { a: P(-0.24, 0, FLAME_BORE), b: P(0.6, 0, FLAME_BORE), r: 0.085 },
        { a: P(0.38, -0.3, FLAME_BORE), b: P(0.38, 0.3, FLAME_BORE), r: 0.12 },
      ],
    },
  },
  {
    id: "spotter-mortar",
    icon: "spotter-mortar",
    model: MORTAR_BASE.id,
    site: "spotter-mortar-site",
    wreck: MORTAR_WRECK.id,
    // The deck and its outriggers, the mast; the tube throws its own.
    shadow: [
      { a: P(-0.05, 0, 0.09), b: P(0.05, 0, 0.09), r: 0.45 },
      { a: P(-0.5, -0.5, 0.04), b: P(0.5, 0.5, 0.04), r: 0.05 },
      { a: P(-0.5, 0.5, 0.04), b: P(0.5, -0.5, 0.04), r: 0.05 },
      { a: P(-0.43, -0.43, 0.2), b: P(-0.43, -0.43, 1.18), r: 0.035 },
      { a: P(-0.46, 0.45, 0.1), b: P(-0.46, 0.45, 0.18), r: 0.15 },
    ],
    contact: 0.6,
    surface: "metal",
    char: 0.9,
    flames: 0.7,
    head: {
      z: TUBE_Z,
      from: 0.7,
      modules: [],
      arc: true,
      cradle: MORTAR_CRADLE.id,
      launch: { smoke: 11, dust: 16, light: 1.8 },
      rounds: { model: MORTAR_ROUND.id, spots: ROUND_SPOTS },
      lamp: P(-0.02, -0.185, 0.05),
      kick: 0,
      droop: 0.5,
      // The tube as it stands at a middling arc, and the cradle under it.
      shadow: [
        { a: P(-0.06, 0, -0.18), b: P(0.28, 0, 0.84), r: 0.065 },
        { a: P(0, -0.12, -0.18), b: P(0, 0.12, -0.18), r: 0.17 },
      ],
    },
  },
  {
    id: "interceptor",
    icon: "interceptor",
    model: INTERCEPTOR_BASE.id,
    site: "interceptor-site",
    wreck: INTERCEPTOR_WRECK.id,
    // The pedestal, the drum behind it, the pallet's skids; the gun and its radome throw their own.
    shadow: [
      { a: P(0.04, 0, 0.16), b: P(0.04, 0, 0.62), r: 0.23 },
      { a: P(-0.33, -0.28, 0.29), b: P(-0.33, 0.28, 0.29), r: 0.15 },
      { a: P(-0.44, -0.34, 0.1), b: P(0.44, -0.34, 0.1), r: 0.05 },
      { a: P(-0.44, 0.34, 0.1), b: P(0.44, 0.34, 0.1), r: 0.05 },
      { a: P(0.16, 0.36, 0.2), b: P(0.36, 0.36, 0.2), r: 0.1 },
    ],
    contact: 0.6,
    surface: "metal",
    char: 0.9,
    flames: 0.6,
    head: {
      z: GUN_Z,
      from: 0.7,
      modules: [],
      elevates: { rest: 0.62, rate: 10 },
      spins: { rate: 40, down: 0.9, heat: 2.2 },
      cradle: INTERCEPTOR_CRADLE.id,
      eject: { at: P(-0.02, 0.1, -0.03), dir: P(-0.25, 1, -0.2) },
      // Its lamp on the radome's crown.
      lamp: P(-0.3, 0, 0.62),
      kick: 0,
      droop: 0.5,
      // The gun as it lies at rest, and the radome behind it.
      shadow: [
        { a: P(-0.26, 0, -0.03), b: P(0.6, 0, 0.42), r: 0.07 },
        { a: P(-0.3, 0, 0.18), b: P(-0.3, 0, 0.44), r: 0.2 },
      ],
    },
  },
];

/** Batch 2: the sentries' guns and what they launch, and the sentries. */
export const SENTRY_LOOKS: BuildingLooksBatch = {
  id: "sentries",
  icons: ICONS,
  looks: [SENTRY_GUN_LOOK, FLAME_NOZZLE_LOOK, SPOTTER_TUBE_LOOK, INTERCEPTOR_GUN_LOOK],
  models: [...SENTRY_MODELS, ...FLAME_MODELS, ...MORTAR_MODELS, ...INTERCEPTOR_MODELS, ...SITES],
  buildings: BUILDING_LOOKS,
  projectiles: [SPOTTER_SHELL_LOOK],
};
