/**
 * Area looks (foundation F7 for F5's areas): how each area definition is
 * drawn, keyed by its id as ITEM_LOOKS are by item — a style (what draws it:
 * the areas client system's, client/systems/areas.ts) and its numbers. A new
 * area is a definition (sim/content/areas.ts) and a look here.
 *
 *  - cloud: a smoke grenade's cloud (client/systems/effects-clouds.ts);
 *  - fire: a burning pool — its fuel burning on the ground, its flames in
 *    slices over it (leaning downwind; seen from above, out of the view as
 *    they rise), embers, smoke rising, heat haze, a flickering shadowed
 *    light, a scorch;
 *  - gas: a low, sickly cloud of wisps swirling on the wind, lit as smoke;
 *  - flare: a hot red core spitting sparks, drifting red smoke, a red light;
 *  - none: invisible (a mode's zone).
 */
import type { RGB } from "../../core/math";

export type AreaStyle = "cloud" | "fire" | "gas" | "flare" | "none";

/** A column of smoke rising off an area (client/systems/area-plume.ts). */
export interface PlumeLook {
  /** Puffs rising at once (burning fully), how long each rises (s), from what height (m) and how fast (m/s). */
  readonly puffs: number;
  readonly life: readonly [number, number];
  readonly from: number;
  readonly rise: number;
  /** Their size (m) as they leave and as they fade. */
  readonly size: readonly [number, number];
  /** How far they drift downwind (m per s per m/s of wind), and wander across it (m/s either way at most). */
  readonly drift: number;
  readonly wander: number;
  /** Their colour (lit) and opacity. */
  readonly color: RGB;
  readonly alpha: number;
}

export interface FireLook {
  /** Quads per layer per m² of burning pool (at most `maxSheets`): its fuel and each slice of its flames lie on them. */
  readonly sheets: number;
  readonly maxSheets: number;
  /** The heights (m) of the slices of its flames over the fuel, burning fully (lower as it dies down). */
  readonly slices: readonly number[];
  /** How far its flames lean downwind per m/s of wind (m per m of height). */
  readonly lean: number;
  /** Brightness (HDR) of its flames and their heat low down (0..1: a sooty red .. white-hot). */
  readonly bright: number;
  readonly heat: number;
  /** Its fuel burning on the ground: brightness (× bright) and heat. */
  readonly fuelBright: number;
  readonly fuelHeat: number;
  /** A soft glow over each sheet for the bloom: its strength at night (by day a third); 0: none. */
  readonly glow: number;
  /** Embers rising per second per m² of pool. */
  readonly embers: number;
  /** Its smoke rising off it. */
  readonly smoke: PlumeLook;
  /** Its light: colour (HDR), reach (m) and height (m over the pool); how much it flickers (0..1). */
  readonly light: RGB;
  readonly lightRadius: number;
  readonly lightZ: number;
  readonly flicker: number;
  /** Heat haze over it (a screen warp), its strength; 0: none. */
  readonly haze: number;
  /** The scorch it leaves (0: none): its alpha. */
  readonly scorch: number;
  /**
   * What the scorch is (appended, the burn paths round): "soot", a blast of soot raying out (a Molotov's pool, the
   * default); "fuel", burnt fuel — an oily black-brown splat with a lobed, dripping edge (a flamethrower's patches).
   */
  readonly mark?: "soot" | "fuel";
}

export interface GasLook {
  /** Wisps drawn per cloud each frame, their size (share of its radius) and height band (m). */
  readonly wisps: number;
  readonly size: readonly [number, number];
  readonly z: readonly [number, number];
  /** Its colour (lit), how opaque at full density, how fast its wisps swirl (rad/s either way). */
  readonly color: RGB;
  readonly alpha: number;
  readonly swirl: number;
  /** Tendrils peeling off its edge per second, carried on the wind. */
  readonly tendrils: number;
}

export interface FlareLook {
  /** The burning core: its colour (HDR), size (m) and how white-hot its heart (0..1). */
  readonly core: RGB;
  readonly coreSize: number;
  readonly heart: number;
  /** The glow round it for the bloom: its colour (HDR, at night; by day 0.4 of it) and size (m). */
  readonly halo: RGB;
  readonly haloSize: number;
  /** Sparks it spits per second, their colour (HDR). */
  readonly sparks: number;
  readonly sparkColor: RGB;
  /** Its smoke drifting off it. */
  readonly smoke: PlumeLook;
  /** Its light: colour (HDR), reach (m), height (m); how much it sputters (0..1). */
  readonly light: RGB;
  readonly lightRadius: number;
  readonly lightZ: number;
  readonly flicker: number;
}

export interface AreaLook {
  readonly style: AreaStyle;
  readonly fire?: FireLook;
  readonly gas?: GasLook;
  readonly flare?: FlareLook;
}

/** A Molotov's pool: its fuel burning on the ground, a sheet of flames licking up off it. */
const POOL: FireLook = {
  sheets: 0.5,
  maxSheets: 12,
  slices: [0.22, 0.5, 0.85],
  lean: 0.06,
  bright: 2,
  heat: 0.66,
  fuelBright: 0.5,
  fuelHeat: 0.3,
  glow: 0.25,
  embers: 1.4,
  smoke: { puffs: 14, life: [2.8, 4.2], from: 0.9, rise: 0.9, size: [0.45, 2.1], drift: 0.35, wander: 0.3, color: [0.075, 0.068, 0.062], alpha: 0.42 },
  light: [3.4, 1.45, 0.42],
  lightRadius: 7.5,
  lightZ: 0.9,
  flicker: 0.35,
  haze: 0.7,
  scorch: 0.55,
};

/** Scattered small flames: a patch of the same fire, lower. */
const PATCH: FireLook = {
  ...POOL,
  sheets: 2.5,
  maxSheets: 5,
  slices: [0.15, 0.35, 0.6],
  bright: 1.9,
  heat: 0.55,
  embers: 2,
  smoke: { puffs: 4, life: [2.2, 3.2], from: 0.6, rise: 0.8, size: [0.25, 1.1], drift: 0.35, wander: 0.25, color: [0.075, 0.068, 0.062], alpha: 0.3 },
  light: [1.7, 0.7, 0.2],
  lightRadius: 3.6,
  lightZ: 0.5,
  haze: 0.35,
  scorch: 0.45,
  mark: "fuel",
};

/** A toxic cloud: a sickly yellow-green haze. */
const GAS: GasLook = {
  wisps: 22,
  size: [0.42, 0.62],
  z: [0.15, 1.3],
  color: [0.36, 0.58, 0.16],
  alpha: 0.6,
  swirl: 0.35,
  tendrils: 3,
};

/** A road flare: a hot red core, sparks, red smoke. */
const FLARE: FlareLook = {
  core: [3.2, 0.14, 0.2],
  coreSize: 0.3,
  heart: 0.6,
  halo: [0.5, 0.04, 0.035],
  haloSize: 1.1,
  sparks: 34,
  sparkColor: [6, 1.8, 1],
  smoke: { puffs: 14, life: [3.5, 5], from: 0.25, rise: 0.4, size: [0.2, 1.8], drift: 0.4, wander: 0.15, color: [0.9, 0.25, 0.28], alpha: 0.5 },
  light: [3.2, 0.3, 0.2],
  lightRadius: 10,
  lightZ: 0.6,
  flicker: 0.45,
};

export const AREA_LOOKS: Readonly<Record<string, AreaLook>> = {
  smoke: { style: "cloud" },
  fire: { style: "fire", fire: POOL },
  "fire-patch": { style: "fire", fire: PATCH },
  gas: { style: "gas", gas: GAS },
  flare: { style: "flare", flare: FLARE },
  zone: { style: "none" },
};

const NONE: AreaLook = { style: "none" };

/** The look of area definition `def` (an unknown one: invisible). */
export const areaLookOf = (def: string): AreaLook => AREA_LOOKS[def] ?? NONE;
