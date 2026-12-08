/**
 * What a building shows of what it does (Buildings; sim/build/README.md): a work that is seen has a drawer of its
 * kind here — WORK_DRAWERS (client/build/drawers.ts), found by the work's kind as the sim finds its mechanic —, made
 * once per game by the building renderer (client/renderers/building.ts), which calls it for each building it draws
 * that has such a work: `pose` before the building's model is drawn (what of the model the work moves: a lens lit,
 * a lid knocked up), `draw` for what it adds to the frame (a light, a glare, sparks).
 */
import type { CameraView } from "../../render/frame";
import type { BuildSpot, BuildingDef, BuildingEntity, WorkDef, WorkKind, WorkState } from "../../sim/build/types";
import type { DrawLists } from "../frame-builder";
import type { BuildingLook } from "../looks/buildings";
import type { ClientContext, FrameInfo } from "../system";
import type { Known } from "../../sim/known";

/** Draw orders: the site's stakes and the building among the bodies (a vehicle's body is 4.9). */
export const BUILDING_ORDER = { site: 4.6, body: 4.85 } as const;

/** A building as it is drawn this frame (the renderer's scratch: read at once). */
export interface BuildingView {
  e: Readonly<Known<BuildingEntity>>;
  def: BuildingDef;
  look: BuildingLook;
  /** Where it stands and the way it faces. */
  x: number;
  y: number;
  angle: number;
  /** It stands whole: its works run. */
  whole: boolean;
  /** How hurt it shows, 0 sound .. 1 at its end (from its definition's `damaged` share of its hit points down). */
  hurt: number;
}

/** The model's animation a work may move: action, light, spin, heat (client/looks/model-draw.ts ModelPlace.anim). */
export type ModelAnim = [number, number, number, number];

export interface WorkDrawer<W extends WorkDef = WorkDef> {
  /** The kind of work it shows (a WORKS kind). */
  readonly kind: W["kind"] & WorkKind;
  /** Once, as the game starts: its own events. */
  attach?(ctx: ClientContext): void;
  /** Once a frame, before anything is drawn. */
  update?(ctx: ClientContext, frame: FrameInfo): void;
  /** What of the building's model the work moves this frame. */
  pose?(ctx: ClientContext, frame: FrameInfo, v: Readonly<BuildingView>, work: W, state: Readonly<WorkState>, anim: ModelAnim): void;
  /** What it adds to the frame: lights, glows, particles. */
  draw?(ctx: ClientContext, frame: FrameInfo, v: Readonly<BuildingView>, work: W, state: Readonly<WorkState>, out: DrawLists, cam: CameraView): void;
  /**
   * What the work would reach, shown with a plan held up at `spot` (client/build/ghost.ts): lines of the plan's
   * light, `color`, on the floor — a lamp's cone, a store's ring.
   */
  plan?(ctx: ClientContext, spot: Readonly<BuildSpot>, work: W, color: readonly [number, number, number]): void;
  /** Forget what it keeps for building `id` (it left the world), or everything (a restart). */
  forget?(id: number): void;
  reset?(): void;
  dispose?(): void;
}

/** A drawer is made once per game (it may keep per-building state). */
export type WorkDrawerFactory = () => WorkDrawer;
