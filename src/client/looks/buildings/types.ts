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
  /** What a blow knocks off it and how it rings: sheet metal, timber, cloth. */
  readonly surface: "metal" | "wood" | "canvas";
  /** How charred its wreck is drawn (0..1): steel burns black, cloth and timber keep a little of their colour. */
  readonly char: number;
  /** How tall the flames over its wreck stand while it smoulders (m; 0: it only smokes). */
  readonly flames: number;
  /** Its lamp's head (a building with a `light` work). */
  readonly lamp?: LampLook;
  /** Its cloth (a tent). */
  readonly canvas?: CanvasLook;
}
