/**
 * Entity renderers (foundation §3.10, F7, P7c): how each entity kind of the
 * sim's world (sim/world/: `state.entities`) is drawn — one renderer per
 * kind, found by the kind's id, in per-track lists (renderers-<track>.ts)
 * merged by ENTITY_RENDERERS (index.ts), as client systems are. The
 * `entities` client system (client/systems/entities.ts) walks the world in id
 * order, interpolates each entity whose kind asks (the Interpolator, by
 * `kindOf(e).interpolate`), applies the fog of war once and calls its
 * renderer; it drops a renderer's per-entity state when its entity comes and
 * goes (`entity`, `entityEnd`) and on a restart (`reset`).
 */
import type { CameraView } from "../../render/frame";
import type { EntityKindId } from "../../sim/world/entity";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import type { ClientContext, FrameInfo } from "../system";
import type { KnownEntity } from "../../sim/known";

export interface EntityRenderer<E extends KnownEntity = KnownEntity> {
  /** The entity kind it draws (an ENTITY_KINDS id: "dummy", "pickup", "projectile" …). */
  readonly kind: EntityKindId;
  /** Loose things that a consuming field may retain briefly for their visual finish. */
  devourable?(e: E): boolean;
  /** Once, when the game starts: its own events (a dummy's wobble; later a mine's click, a hull going up). */
  attach?(ctx: ClientContext): void;
  /** Once a frame, before anything is drawn, seen or not: what it animates between ticks (a dummy's rig, a clock). */
  update?(ctx: ClientContext, frame: FrameInfo): void;
  /**
   * Is it drawn? Default (the system's, renderers/fog.ts): unless the local eye cannot see it at its height
   * (`Visibility.canSee`) and it is not the local player's own or a friend's; what belongs to no team (-1) always is.
   * `pose`: interpolated.
   */
  visible?(ctx: ClientContext, e: E, pose: Pose): boolean;
  /** Draw one entity at its interpolated pose (the renderer may move `pose`: it is the frame's scratch); `cam`: the frame's view. */
  draw(ctx: ClientContext, frame: FrameInfo, e: E, pose: Pose, out: DrawLists, cam: CameraView): void;
  /**
   * Once a frame after the world's entities: what they left behind that no renderer draws — the smoke grenade's
   * canister under its cloud, until an `area` renderer draws the clouds (index.ts).
   */
  drawAfter?(ctx: ClientContext, frame: FrameInfo, out: DrawLists, cam: CameraView): void;
  /** Forget what it keeps for entity `id`: it joined the world (an id reused after a restart) or left it. */
  forget?(id: number, ended: boolean): void;
  /** A restart: forget everything kept. */
  reset?(): void;
  /** What it keeps (per-entity entries), for the debug stats and the bounded-memory tests. */
  held?(): number;
  dispose?(): void;
}

/** A renderer is made once per game (it may keep per-entity state). */
export type RendererFactory = () => EntityRenderer;
