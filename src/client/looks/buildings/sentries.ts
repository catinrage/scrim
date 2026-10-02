/**
 * Buildings, batch 2's looks (the definitions: sim/content/buildings/sentries.ts): the sentries' guns as items — the
 * flash, tracers, brass and voice of each, by the item its mount carries (P7a's recipe, as a nest's M2) —, their
 * icons (sentries-icons.ts), their models (a file a building, beside this one), and how each building is drawn: what
 * stands, and the head that turns on it.
 */
import { SENTRIES } from "../../../sim/content/buildings/sentries";
import type { SplashLook } from "../../wall-splash";
import { STORM_LIGHTNING } from "../element-looks";
import { FIRE_GAS_LOOKS } from "../fire-gas/looks";
import type { ItemLook, ProjectileLook, ShotVoice } from "../types";
import { COIL_BASE, COIL_MATERIALS, COIL_MODELS, COIL_RIM, COIL_TOP, COIL_TOP_Z, COIL_WRECK } from "./coil-models";
import { FLAME_BASE, FLAME_BORE, FLAME_HEAD, FLAME_HEAD_Z, FLAME_MODELS, FLAME_WRECK } from "./flame-models";
import type { BuildingLooksBatch } from "./index";
import { siteModel } from "./model-kit";
import { SENTRY_ICONS } from "./sentries-icons";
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

/**
 * The Tesla Coil's discharge as an item: a bolt of the storm's own lightning (client/looks/element-looks.ts
 * STORM_LIGHTNING: the one a storm-caller's staff throws) — the same channel, forks, strokes and light — from its
 * toroid's rim to what it strikes, and the same arcs chaining on. Its own: it leaves with a coil's snap, not a
 * storm's thunder, and lights the picture less for an eye near it (one goes every 2.5 s).
 */
const COIL_BOLT_LOOK: ItemLook = {
  id: "coil-bolt",
  model: COIL_TOP.id,
  hold: "rifle",
  reload: "none",
  fire: "beam",
  elements: { lightning: { ...STORM_LIGHTNING, flash: STORM_LIGHTNING.flash * 0.35, sound: "zap" } },
  sound: { draw: "rifle", clatter: 1.3 },
  icon: "tesla-coil",
};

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
  {
    id: "tesla-coil",
    icon: "tesla-coil",
    model: COIL_BASE.id,
    site: "tesla-coil-site",
    wreck: COIL_WRECK.id,
    // The cabinet, the column, the strike rail's posts; its top throws its own.
    shadow: [
      { a: P(-0.05, 0, 0.14), b: P(0.05, 0, 0.14), r: 0.36 },
      { a: P(0, 0, 0.3), b: P(0, 0, 1.6), r: 0.1 },
      { a: P(0.21, 0.36, 0.3), b: P(0.21, 0.36, 1.02), r: 0.02 },
      { a: P(-0.42, 0, 0.3), b: P(-0.42, 0, 1.02), r: 0.02 },
      { a: P(0.21, -0.36, 0.3), b: P(0.21, -0.36, 1.02), r: 0.02 },
    ],
    contact: 0.6,
    surface: "metal",
    char: 0.9,
    flames: 0.5,
    head: {
      z: COIL_TOP_Z,
      from: 0.72,
      modules: [],
      charge: { at: P(0, 0, 0.075), color: [1.3, 2.0, 5.6], size: 0.62, reach: 5.5, rim: COIL_RIM, corona: 0.3 },
      hum: { near: 2, far: 13, gain: 0.07 },
      // Its lamp on its crown, on its axis (its top is the same all round: nothing of it is seen to turn).
      lamp: P(0, 0, 0.16),
      kick: 0,
      droop: 0,
      shadow: [{ a: P(-0.16, 0, 0), b: P(0.16, 0, 0), r: 0.2 }],
    },
  },
];

/** Batch 2: the sentries' guns and what they launch, and the sentries. */
export const SENTRY_LOOKS: BuildingLooksBatch = {
  id: "sentries",
  icons: SENTRY_ICONS,
  looks: [SENTRY_GUN_LOOK, FLAME_NOZZLE_LOOK, SPOTTER_TUBE_LOOK, INTERCEPTOR_GUN_LOOK, COIL_BOLT_LOOK],
  models: [...SENTRY_MODELS, ...FLAME_MODELS, ...MORTAR_MODELS, ...INTERCEPTOR_MODELS, ...COIL_MODELS, ...SITES],
  buildings: BUILDING_LOOKS,
  projectiles: [SPOTTER_SHELL_LOOK],
  materials: COIL_MATERIALS,
};
