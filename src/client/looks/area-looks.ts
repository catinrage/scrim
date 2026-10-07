/**
 * Area looks (foundation F7 for F5's areas): how each area definition is
 * drawn, keyed by its id as ITEM_LOOKS are by item — a style (what draws it:
 * the areas client system's, client/systems/areas.ts) and its numbers. A new
 * area is a definition (sim/content/areas.ts) and a look here.
 *
 *  - cloud: a smoke grenade's cloud (client/systems/effects-clouds.ts) — and a rocket's smoke, the same puffs, fewer
 *    of them and no canister (its `cloud`);
 *  - fire: a burning pool — its fuel burning on the ground, its flames in
 *    slices over it (leaning downwind; seen from above, out of the view as
 *    they rise), embers, smoke rising, heat haze, a flickering shadowed
 *    light, a scorch;
 *  - gas: a thin, sickly volume rolling and swirling on the wind, lit as smoke, what is inside it always seen;
 *  - flare: a hot red core spitting sparks, drifting red smoke, a red light;
 *  - none: invisible (a mode's zone);
 *  - frost (appended: the freeze grenade): a thin white-blue vapour rolling out low and curling, lit as the gas is;
 *    feathery frost spreading over the ground and up the foot of the walls under it, sparkling, melting back to wet
 *    ground after it (client/systems/area-frost.ts);
 *  - mark (appended: Heist's way out): a mark on the ground the size of the area — a model laid at its radius — and a
 *    soft light over it, breathing (client/systems/area-mark.ts).
 *  - dark (appended: light and shadow): a dome of darkness over an area that swallows light — black at its heart
 *    whatever shines there, tendrils reaching out of its rim, the light round it eaten (render/dark.ts draws the
 *    volume, client/systems/arcana/dark-fx.ts what moves round it).
 *  - column (appended: light and shadow): a column of light from the sky — a shaft with dust in it and a blazing
 *    footprint (render/column.ts draws the volume), its light and the shadows it throws outward, the sparks, smoke
 *    and scorch where it burns (client/systems/arcana/column-fx.ts).
 */
import type { RGB } from "../../core/math";
import type { ModelId } from "./model-types";
import type { StreamVoice } from "./types";
import type { HedgeLook } from "./types-nature";
import { ARCANA_AREA_LOOKS } from "./arcana";

export type AreaStyle = "cloud" | "fire" | "gas" | "flare" | "none" | "frost" | "mark" | "dark" | "column";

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
  /** How tall its flames stand burning fully (m): lower as it dies down, taller where they lick up a wall. */
  readonly height: number;
  /** Its turbulence's grain (per m): a small patch's tongues are finer than a pool's. */
  readonly grain: number;
  /** Steps down each ray through its flames (client/fire-volume.ts): fewer for a small, low fire. */
  readonly steps: number;
  /** How far its flames lean downwind per m/s of wind (m per m of height). */
  readonly lean: number;
  /** Brightness (HDR) of its flames and their heat at the root (0..1: a sooty red .. white-hot). */
  readonly bright: number;
  readonly heat: number;
  /** How dark the crown of soot over its flames is (0..1). */
  readonly soot: number;
  /** A soft glow round it for the bloom at night; 0: none. */
  readonly glow: number;
  /** Embers rising per second per m² of pool. */
  readonly embers: number;
  /** Its smoke rising off it, and the light under it at night (HDR: its low puffs glow so). */
  readonly smoke: PlumeLook;
  readonly smokeGlow: RGB;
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
  /** Its colour: the albedo of its haze, lit by the sun, the sky and the lamps (render/glsl/gas.ts). */
  readonly color: RGB;
  /** How thick it is: optical depth per metre of full-density gas (thin: what is inside it always shows). */
  readonly opacity: number;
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

/**
 * Freezing vapour and the frost it lays (the freeze grenade's area: client/systems/area-frost.ts): the vapour a thin
 * lit volume as the gas is (render/gas.ts) — lower, rolling outward from its heart and curling —, and under it the
 * ground freezing (render/frost.ts): feathery ice spreading out from the heart, up the foot of the walls, sparkling;
 * melting back to wet ground once the vapour is gone.
 */
export interface FrostLook {
  /** The vapour: its colour (albedo) and opacity (per m of full-density vapour); how high it reaches (m). */
  readonly color: RGB;
  readonly opacity: number;
  readonly top: number;
  /** How fast it rolls outward from its heart (m/s at its rim) and how fast it turns round it (rad/s). */
  readonly roll: number;
  readonly swirl: number;
  /** The frost on the ground: its colour (albedo); how far out it spreads (a share of the vapour's full radius) and how fast (s to its edge). */
  readonly rime: RGB;
  readonly reach: number;
  readonly creep: number;
  /** How high it climbs the foot of a wall (m); how much it sparkles (0..1). */
  readonly climb: number;
  readonly sparkle: number;
  /** Seconds the ground stays wet after it melts. */
  readonly wet: number;
  /** Ice crystals glinting in the vapour, a second at its fullest. */
  readonly glints: number;
  // appended (surfaces: the rime round a sheet of ice)
  /**
   * How much the frost on the ground keeps to its rim (0, or absent: all over, a glassy patch at its heart; 1: its
   * feathers only round its outer third, the heart left to what lies there — an ice sheet's glaze).
   */
  readonly fringe?: number;
}

/**
 * A mark on the ground round a mode's area (Heist's way out: client/systems/area-mark.ts): a model made for a radius
 * of 1 m, laid at the area's own, and a soft shadowed light over its middle that breathes — brighter by night.
 */
export interface MarkLook {
  readonly model: ModelId;
  /** Its light: colour (HDR, at night; by day `day` of it), reach (× the area's radius) and height (m). */
  readonly light: RGB;
  readonly reach: number;
  readonly lightZ: number;
  readonly day: number;
  /** How much it breathes (0..1 of its light) and how often (a second). */
  readonly pulse: number;
  readonly rate: number;
}

/**
 * A sheet of ice on the ground (appended, surfaces: an area whose ground gives little grip): stamped into the snow
 * layer where the area floods (client/frost-stamps.ts → the melt map's frost channel; the scene's snow draws it: a
 * glazed sheet, blue and glassy at its heart, white with rime at its ragged rim and along its cracks, under any sky),
 * swelling out with the area and thinning away once it is gone. It goes with a `frost` look for what creeps round it
 * (the rime's feathers at its rim and up the walls' feet, a breath of mist low over it).
 */
export interface IceLook {
  /** How far the sheet reaches, as a share of the area's radius as it is now. */
  readonly reach: number;
}

/**
 * Standing water (appended, surfaces: an area that wets its ground): a pool of it where the area floods, stamped onto
 * the ground as the ice is (the scene draws it as the rain's standing water: dark, flat and mirror-bright; in the
 * hollows first as it drains, wet ground after it) — ringed by ripples, thrown up by whoever wades through it, and
 * steaming where it meets fire (client/systems/arcana/water-fx.ts).
 */
export interface WaterLook {
  /** How far it reaches, as a share of the area's radius as it is now. */
  readonly reach: number;
  /** Ripples a second across it at its fullest, how wide a ring spreads (m), how long it lives (s) and the light it catches (HDR). */
  readonly ripples: number;
  readonly ring: number;
  readonly life: number;
  readonly glint: RGB;
  /** What wading through it throws up: drops per metre moved, their colour (lit albedo). */
  readonly wade: number;
  readonly water: RGB;
  /** Steam where it meets a fire: puffs a second off each fire it reaches, their colour (lit albedo). */
  readonly steam: number;
  readonly vapour: RGB;
}

/**
 * Darkness (appended, light and shadow: an area that swallows light). The volume is the renderer's (render/dark.ts,
 * glsl/dark.ts: sheets of black stacked up a dome over the area's disc, only where it floods, less the holes a searing
 * light burns through it); round it, motes of light are drawn in and die at its rim, and where a light sears it its
 * edge spits embers (client/systems/arcana/dark-fx.ts).
 */
export interface DarkLook {
  /** The little of the sun and the sky its crests give back (an albedo: no lamp lights it). */
  readonly tint: RGB;
  /** The glow along the rim of a hole a searing light burns through it (HDR), and the sparks thrown off it each beat. */
  readonly ember: RGB;
  readonly sparks: number;
  /** How far its tendrils reach past its rim (a share of its radius) and how fast they crawl round it (1/s). */
  readonly tendrils: number;
  readonly crawl: number;
  /** The light it eats round itself: how far past its rim (a share of its radius), and how much of it (0..1). */
  readonly halo: number;
  readonly dim: number;
  /** Motes of light drawn in at its rim, a second at its fullest, and their colour (HDR; × the light there is: fewer show at night). */
  readonly motes: number;
  readonly mote: RGB;
  /** As it breaks out: wisps of black flung from where it started, and shards of what held it (their albedo). */
  readonly wisps: number;
  readonly shards: number;
  readonly glass: RGB;
  /** The glow of its own in the veins over its crests (in the sun's units: what shows of them on a moonless night). */
  readonly veins: number;
}

/**
 * A column of light from the sky (an area that comes down from it: `AreaDef.sky` — sunlight called down): the shaft
 * and the footprint are the renderer's (render/column.ts, glsl/column.ts); round them, client/systems/arcana/
 * column-fx.ts puts its light — low over where it lands, so everything round it throws a long shadow outward: the
 * walls and the props through the light's own row, the bodies through shadows of their own (client/light-shadows.ts)
 * —, the dust that glints in it, the sparks and the smoke off what it burns, the heat's shimmer and the scorch it
 * drags over the ground. It is heard as a fire's loop is, in its own voice (its area look's `voice`).
 */
export interface ColumnLook {
  /** The shaft's light and the footprint's heart (HDR), how high the shaft is drawn (m), how much dust shows in it (0..1). */
  readonly shaft: RGB;
  readonly heart: RGB;
  readonly height: number;
  readonly dust: number;
  /** Its light (HDR): how far it reaches (m), how high over where it lands it hangs (m), and its fall-off with distance². */
  readonly light: RGB;
  readonly reach: number;
  readonly lightZ: number;
  readonly falloff: number;
  /** How dark the shadows the bodies round it throw are, at most (0..1 of the light's share of the floor's light), and their penumbra a metre of throw (m). */
  readonly shadow: number;
  readonly penumbra: number;
  /** Motes of dust glinting in the shaft, sparks off the ground at its rim and wisps of smoke off what it burns: a second, at its full size. */
  readonly motes: number;
  readonly sparks: number;
  readonly smoke: number;
  readonly spark: RGB;
  /** The heat's shimmer over it (the shock pass's haze: strength). */
  readonly haze: number;
  /** The scorch it leaves (0..1), a stamp every `step` m it is dragged. */
  readonly scorch: number;
  readonly step: number;
  /** As it comes down: a ring of light racing out over the ground (HDR), this far (× its radius). */
  readonly flash: RGB;
  readonly ring: number;
  /**
   * How much of its light and of its footprint is added in full daylight (1: as at night): the sun is on the ground
   * already, and what stands in it — the rim it burns, what it scorches, a darkness it eats — is to be seen.
   */
  readonly day: number;
}

/**
 * A cloud's own numbers (appended, a rocket's smoke: sim/projectiles/trail.ts): how many of the smoke grenade's puffs
 * it is drawn with (client/systems/effects-clouds.ts: a small cloud needs fewer for the same look), and whether a
 * canister lies at its heart — drawn there (client/renderers/projectile.ts), hissing out its first seconds — or none
 * (a rocket's trail, a backblast's cloud).
 */
export interface CloudLook {
  readonly puffs: number;
  readonly canister: boolean;
}

export interface AreaLook {
  readonly style: AreaStyle;
  readonly fire?: FireLook;
  readonly gas?: GasLook;
  readonly flare?: FlareLook;
  // appended (the freeze grenade)
  readonly frost?: FrostLook;
  // appended (Heist: the way out)
  readonly mark?: MarkLook;
  // appended (surfaces: ice and standing water on the ground)
  readonly ice?: IceLook;
  readonly water?: WaterLook;
  // appended (light and shadow: darkness)
  readonly dark?: DarkLook;
  // appended (light and shadow: a column of light)
  readonly column?: ColumnLook;
  /**
   * The loop it is heard by while it stands (audio/fire-loops.ts: a rumble, a rushing band of noise, a crackle — as
   * loud as it is big, strong and dense), when it has one of its own: a column of light's searing roar. Absent: a
   * fire's own roar for the `fire` style, silence for the rest.
   */
  readonly voice?: StreamVoice;
  // appended (what grows: an area that raises tiles — client/systems/arcana/hedge-fx.ts)
  readonly hedge?: HedgeLook;
  // appended (a rocket's smoke)
  /** A `cloud`'s own numbers: a smoke grenade's (28 puffs, a canister at its heart) when absent. */
  readonly cloud?: CloudLook;
}

/** A Molotov's pool: a sheet of burning fuel, its flames licking up off it under a dark crown. */
const POOL: FireLook = {
  height: 0.95,
  grain: 3.0,
  steps: 22,
  lean: 0.35,
  bright: 2.1,
  heat: 0.76,
  soot: 0.25,
  glow: 0.1,
  embers: 1.6,
  smoke: { puffs: 16, life: [2.8, 4.4], from: 1.1, rise: 0.95, size: [0.5, 2.3], drift: 0.4, wander: 0.3, color: [0.06, 0.055, 0.05], alpha: 0.5 },
  smokeGlow: [0.5, 0.17, 0.04],
  light: [3.4, 1.45, 0.42],
  lightRadius: 7.5,
  lightZ: 0.9,
  flicker: 0.38,
  haze: 0.7,
  scorch: 0.55,
};

/** Scattered small flames: a patch of the same fire, lower and finer. */
const PATCH: FireLook = {
  ...POOL,
  height: 0.62,
  grain: 3.8,
  steps: 12,
  bright: 1.95,
  heat: 0.72,
  soot: 0.45,
  embers: 2,
  smoke: { puffs: 4, life: [2.2, 3.2], from: 0.7, rise: 0.8, size: [0.25, 1.1], drift: 0.35, wander: 0.25, color: [0.06, 0.055, 0.05], alpha: 0.34 },
  light: [1.7, 0.7, 0.2],
  lightRadius: 3.6,
  lightZ: 0.5,
  haze: 0.35,
  scorch: 0.45,
  mark: "fuel",
};

/** A toxic cloud: a sickly yellow-green haze. */
const GAS: GasLook = {
  color: [0.3, 0.55, 0.1],
  opacity: 0.66,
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

/** A freeze grenade's vapour: a thin white-blue haze rolling out low over feathery frost. */
const FROST: FrostLook = {
  color: [0.7, 0.83, 1.0],
  opacity: 0.42,
  top: 1.1,
  roll: 0.35,
  swirl: 0.05,
  rime: [0.84, 0.92, 1.0],
  reach: 1.05,
  creep: 1.6,
  climb: 0.6,
  sparkle: 1,
  wet: 6,
  glints: 26,
};

/** The way out: a ring and chevrons sprayed on the ground, green light sticks round it and their glow, breathing slowly. */
const EXIT: MarkLook = {
  model: "exit-mark",
  light: [0.16, 1.05, 0.34],
  reach: 1.9,
  lightZ: 0.45,
  day: 0.25,
  pulse: 0.22,
  rate: 0.35,
};

export const AREA_LOOKS: Readonly<Record<string, AreaLook>> = {
  smoke: { style: "cloud" },
  fire: { style: "fire", fire: POOL },
  "fire-patch": { style: "fire", fire: PATCH },
  gas: { style: "gas", gas: GAS },
  flare: { style: "flare", flare: FLARE },
  zone: { style: "none" },
  // appended (the freeze grenade)
  frost: { style: "frost", frost: FROST },
  // appended (Heist: the way out)
  extraction: { style: "mark", mark: EXIT },
  // appended (Arcana: client/looks/arcana/, batch by batch)
  ...ARCANA_AREA_LOOKS,
  // appended (a rocket's smoke: its trail and its tube's backblast) The smoke grenade's cloud, small: 16 of its puffs
  // fill a puff of trail as its 28 fill a grenade's cloud; no canister.
  "rocket-smoke": { style: "cloud", cloud: { puffs: 16, canister: false } },
};

const NONE: AreaLook = { style: "none" };

/** A smoke grenade's cloud: 28 puffs, its canister at its heart. */
export const GRENADE_CLOUD: CloudLook = { puffs: 28, canister: true };

/** A cloud's own numbers (its area's look's `cloud`), for sight blocker `c`: a smoke grenade's by default (one made by hand, with no definition, too). */
export function cloudLookOf(c: object): CloudLook {
  const def = (c as { readonly def?: string }).def;
  return (def === undefined ? undefined : areaLookOf(def).cloud) ?? GRENADE_CLOUD;
}

/** The look of area definition `def` (an unknown one: invisible). */
export const areaLookOf = (def: string): AreaLook => AREA_LOOKS[def] ?? NONE;
