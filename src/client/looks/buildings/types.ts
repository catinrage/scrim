/**
 * How a building is drawn, by its definition's id (BUILDINGS, sim/content/buildings/): the models of its life — going
 * up, standing, wrecked —, its shadow, and what its works and its cloth are drawn with. A batch's looks file fills
 * these (client/looks/buildings/); the renderer (client/renderers/building.ts) and its parts (client/build/) read
 * them; code never names a building.
 *
 * A building's models are life size, in its own frame: the origin on the floor under its box's centre, x along its
 * facing, y to its right, z up (m). They are flagged `vehicle` (the atlas's hull flag): the draw then carries how
 * many of its parts are up, its side's colour (the `livery` material) and its scorch.
 */
import type { LaserLook } from "../../renderers/mine-beam";
import type { WPoint } from "../../rig/holds";
import type { IconId, ModelId } from "../types";

type Rgb = readonly [number, number, number];

/** A capsule of a building's sun shadow (its frame, m): from, to, radius. */
export interface ShadowCapsule {
  readonly a: WPoint;
  readonly b: WPoint;
  readonly r: number;
}

/** A lamp's head as the `light` work is drawn (client/build/draw-light.ts). */
export interface LampLook {
  /** Its lens (the building's frame, m): where its glare is, and where its light leaves. */
  readonly at: WPoint;
  /** How far below level it points (rad): its shaft of light comes down that steeply. */
  readonly tilt: number;
  /** Its glare's size at full (m). */
  readonly glare: number;
}

/**
 * A canvas over a frame (the `tent` entity shader, render/glsl/entity-tent.ts; client/build/canvas.ts): a ridge
 * along the building's facing, its cloth falling to the eaves either side, moving in the wind. It goes over the
 * frame as the site nears its end, hides what is under it from the camera until someone the player sees stands
 * there, and tears as the building is hurt.
 */
export interface CanvasLook {
  /** Its ridge's and its eaves' height (m), and how far it overhangs the building's box at the eaves (m). */
  readonly ridge: number;
  readonly eave: number;
  readonly overhang: number;
  /** The cloth's colour and its mark's (a cross on each slope), linear. */
  readonly color: Rgb;
  readonly mark: Rgb;
  /** From this much built it is drawn over the frame, unrolled along the ridge by the time the building is whole. */
  readonly from: number;
  /** A lantern hung under the ridge (its height, m), dim and warm: the cloth glows over it by night. */
  readonly lantern: number;
}

/**
 * A sentry's head (a building with a `sentry` work: client/build/draw-sentry.ts): what turns on its pivot. The model
 * is its gun's item look's (in the mode the gun is in: a second barrel), life size, flagged `vehicle`, its origin on
 * the pivot and its x along the barrel — so the muzzle a round's flash leaves from is that model's (its anchors'
 * `muzzle`, in the mounts' units: client/mounts.ts).
 */
export interface HeadLook {
  /** How high over the floor its origin is drawn (m): the top of what it turns on. */
  readonly z: number;
  /** From this share built on it is on its mount: the last of the building to go up. */
  readonly from: number;
  /** What each fitted module adds to it, in the modules' order: a model in the head's frame (null: nothing of its own — a mode of the gun). */
  readonly modules: readonly (ModelId | null)[];
  /** Where a spent case leaves it, and which way (its frame, m). Absent: it throws none. */
  readonly eject?: { readonly at: WPoint; readonly dir: WPoint };
  /** Its aim laser: where it leaves (its frame, m), and its line (client/renderers/mine-beam.ts `laserBeam`: a tripwire's light). Absent: none. */
  readonly laser?: { readonly at: WPoint; readonly beam: LaserLook };
  /** Its spotlight's lens (its frame, m: where the beam leaves) and its glare's size (m). Absent: it takes none. */
  readonly spot?: { readonly at: WPoint; readonly glare: number };
  /** Its status lamp (its frame, m). */
  readonly lamp: WPoint;
  /** How far a round kicks it back on its cradle (m), and how far its head hangs when it is dead (rad). */
  readonly kick: number;
  readonly droop: number;
  /** Its own sun shadow (its frame, m): capsules that turn with it. */
  readonly shadow: readonly ShadowCapsule[];
  // appended (a tube: the Spotter Mortar)
  /**
   * It stands at the pitch the arc to its aim point calls for (a mortar's tube: the sim's solved high arc), about its
   * origin — its trunnions: its mount's frame is then drawn there too (client/mounts.ts), so its muzzle is its
   * model's, up the pitched bore. Level when absent.
   */
  readonly arc?: boolean;
  /**
   * It is laid up at what it fires at (a gun that fires at what flies), about its origin — its trunnions, where its
   * mount's frame is then drawn too (client/mounts.ts): pitched from there to its aim point's height while it is
   * on something, at `rest` rad while it is not; `rate`: how fast it is drawn to a new pitch (rad/s). Level when absent.
   */
  readonly elevates?: { readonly rest: number; readonly rate: number };
  /**
   * Its barrels turn while it fires (its model's `spin` parts: a rotary gun's): at `rate` rad/s, running down over
   * `down` s after its last round; fired long, they glow (the model's heat) — `heat` s of fire to full glow.
   */
  readonly spins?: { readonly rate: number; readonly down: number; readonly heat: number };
  /**
   * Its charge is seen gathering (a gun whose magazine refills by itself: a coil's): its model's `light` parts burn
   * with it; at `at` (its frame, m) a glow of `color` (HDR) up to `size` m across and, by night, a light reaching
   * `reach` m; nearly full, streamers `corona` m long spit off its rim, `rim` m out from its middle.
   */
  readonly charge?: { readonly at: WPoint; readonly color: Rgb; readonly size: number; readonly reach: number; readonly rim: number; readonly corona: number };
  /** It hums while it works (audio/build-loops.ts): heard whole within `near` m, gone by `far`; its whine rises with its charge. */
  readonly hum?: { readonly near: number; readonly far: number; readonly gain: number };
  /** What turns with it and never pitches (a tube's cradle on its turntable, a gun's yoke): a model in the head's frame. */
  readonly cradle?: ModelId;
  /** Its launch (a tube's: client/systems/effects-mortar.ts): puffs of smoke up out of its muzzle, a ring of dust round its foot, the flash's light. */
  readonly launch?: { readonly smoke: number; readonly dust: number; readonly light: number };
  /**
   * The rounds standing ready on what it turns on: one model each, nose up, at a spot of the building's frame (m) —
   * as many as its gun has left, the first spots kept longest.
   */
  readonly rounds?: { readonly model: ModelId; readonly spots: readonly WPoint[] };
}

export interface BuildingLook {
  /** The building it dresses (a BUILDINGS id). */
  readonly id: string;
  /** Its icon in the build menu, and in the kill feed for what it does to someone. */
  readonly icon: IconId;
  /**
   * It standing whole: its parts in the order they go up (a site shows the first of them, as many as are built).
   * A tile building has none: its tiles are the map's own.
   */
  readonly model?: ModelId;
  /** What lies round it while it is a site (stakes and tape, the builder's things): gone as it is finished. */
  readonly site: ModelId;
  /** What it leaves wrecked (drawn charred, embers in it while it smoulders). A tile building: none. */
  readonly wreck?: ModelId;
  /** Its sun shadow (capsules, cut off at the height it is built to), and its contact shadow's strength. */
  readonly shadow: readonly ShadowCapsule[];
  readonly contact: number;
  /** What a blow knocks off it and how it rings: sheet metal, timber, cloth — bags of sand, cast concrete. */
  readonly surface: "metal" | "wood" | "canvas" | "sand" | "concrete";
  /** How charred its wreck is drawn (0..1): steel burns black, cloth and timber keep a little of their colour. */
  readonly char: number;
  /** How tall the flames over its wreck stand while it smoulders (m; 0: it only smokes). */
  readonly flames: number;
  /** Its lamp's head (a building with a `light` work). */
  readonly lamp?: LampLook;
  /** Its cloth (a tent). */
  readonly canvas?: CanvasLook;
  // appended (batch 2: guns that think for themselves)
  /** Its head (a building with a `sentry` work): what turns on its pivot, and what is seen of what it does. */
  readonly head?: HeadLook;
  // appended (batch 3: walls and ground)
  /**
   * What a tile building's `model` is to its tiles: "top" — it lies on them and rises with them (bags on a berm, a
   * wall's capping: written with its tiles whole, drawn that much lower while they are lower); "frame" — it stands
   * on the floor round them, part by part as it goes up (a gate's posts and leaves). Absent: an object's own body.
   */
  readonly dress?: "top" | "frame";
  /** Other models it may be dressed in instead of `model`, one by where it stands: a line of them does not repeat. */
  readonly variants?: readonly ModelId[];
  /**
   * What shows on it as it is hurt, drawn over it: as many of its parts as it is hurt (a bag torn, then sand spilled
   * from it, then another — written in the order they come). A model of its own, lying as `model` does.
   */
  readonly damage?: ModelId;
  /**
   * What its plan's ghost is drawn with instead of its `model`: a tile building's bulk, in light; an object whose model
   * the plan's light would leave a flat slab from above (a hut's roof), its frame.
   */
  readonly ghost?: ModelId;
  /**
   * A work that slides part of its model draws it turned this much from the building's facing (rad): a part's
   * `action` slides it along the model's own x, and a gate's leaves slide along its wall, across its facing.
   */
  readonly yaw?: number;
  /** Its steel is plate, not sheet (appended): a round on it clangs, low and long, where sheet pings (audio/cues-build.ts). */
  readonly plate?: boolean;
  // appended (batch 4: intel, power and stealth)
  /** A steady running hum while standing whole (a generator's diesel/mains hum: audio/build-loops.ts). */
  readonly hum?: { readonly near: number; readonly far: number; readonly gain: number; readonly pitch?: number };
}
