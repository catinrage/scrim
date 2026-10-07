/**
 * Render interpolation: remember where things were at the previous tick so
 * frames between ticks are drawn smoothly (alpha from FixedStep).
 * Captures positions (and angles) by id — soldiers (their aim; their `z` is
 * how far down they are, `Soldier.crouch`: pass it as `z` to `pose` to blend
 * it) and every entity whose kind the client interpolates (sim/world:
 * grenades, weapons on the floor), and every crewed entity's mounts (where
 * each points: `mountKey`).
 *
 * The player's own soldier may be on a timeline of its own (`own`: a link
 * that takes time, where it is predicted ahead of the world —
 * client/net/prediction.ts): it is then blended between its own two ticks
 * by its own alpha, and what is left of a correction being eased in is added.
 * What its hands threw is ahead of the world too, for a moment (`ahead`).
 */
import { angleDiff, lerp } from "../core/math";
import type { SimEventMap } from "../sim/events";
import { kindOf } from "../sim/world/kinds";
import type { CrewedEntity } from "../sim/seats/types";
import type { SimEvents } from "../sim/view";
import type { Known, KnownState } from "../sim/known";
import type { OwnPose } from "./net/prediction";
import type { AheadPose } from "./net/prediction-stand-ins";

/** The key a crewed entity's mount `index` is interpolated under (never a soldier's or an entity's id). */
export const mountKey = (entityId: number, index: number): number => -(entityId * 8 + index + 1);

export interface Pose {
  x: number;
  y: number;
  z: number;
  angle: number;
}

/** Interpolate an angle along the shortest arc. */
export const lerpAngle = (a: number, b: number, t: number): number => a + angleDiff(a, b) * t;

export class Interpolator {
  private prev = new Map<number, Pose>();
  private spare = new Map<number, Pose>();
  /** The player's own soldier, when it is not drawn as the others are (see the header); null: it is. */
  own: OwnPose | null = null;
  /**
   * The things drawn ahead of the world, by entity id (client/net/prediction-stand-ins.ts: what the player's hands
   * threw): as their record stands, not between two states — or, once the picture has gone over to the server's own,
   * with what is left between the two added. Null: none.
   */
  ahead: ReadonlyMap<number, AheadPose> | null = null;

  /** Record the state as "previous" — call right before each sim step. */
  capture(state: KnownState): void {
    const next = this.spare;
    next.clear();
    const put = (id: number, x: number, y: number, z: number, angle: number) => {
      const p = this.prev.get(id) ?? { x, y, z, angle };
      p.x = x;
      p.y = y;
      p.z = z;
      p.angle = angle;
      next.set(id, p);
    };
    for (const s of state.soldiers) put(s.id, s.x, s.y, s.crouch, s.aim);
    for (const e of state.entities) {
      const kind = kindOf(e);
      if (kind.interpolate) put(e.id, e.x, e.y, e.z, e.angle);
      // A crewed thing's mounts (an MG's gun, a mortar's tube: sim/seats/): where each points (its `angle`) and how
      // far off its aim point is (its `z`), by `mountKey`.
      if (kind.crew) {
        const mounts = (e as Known<CrewedEntity>).mounts;
        for (let i = 0; i < mounts.length; i++) put(mountKey(e.id, i), e.x, e.y, mounts[i]!.aimDist, mounts[i]!.yaw);
      }
    }
    this.spare = this.prev;
    this.prev = next;
  }

  /** Forget history (teleports, map loads): the next frame draws the current state as is. */
  reset(): void {
    this.prev.clear();
  }

  /** Forget one entity's history: its next frame draws it where it is. */
  forget(id: number): void {
    this.prev.delete(id);
  }

  /**
   * Forget a soldier whenever the sim moves it by fiat: a respawn is a jump
   * across the map, not a glide from the corpse (the body, the fog eye and the
   * name tag would sit midway for a frame). Returns the unsubscribe.
   */
  follow(events: SimEvents): () => void {
    const offs = [
      events.on("spawn", (e) => this.forget(e.soldierId)),
      events.on("leave", (e) => this.forget(e.soldierId)),
      // Through a portal (the portal gun): out of the other end, not a glide across the map.
      events.on("transit", (e) => this.forget(e.id)),
      // A jump (a teleport, a swap, a rewind: sim/warp.ts): there at once, never a glide between the two.
      events.on("warp", (e) => this.forget(e.soldierId)),
    ];
    return () => offs.forEach((off) => off());
  }

  /** Blend an entity's previous pose toward its current one. */
  pose(id: number, x: number, y: number, z: number, angle: number, alpha: number, out: Pose): Pose {
    const own = this.own;
    if (own !== null && own.id === id) return this.ownPose(own, x, y, z, angle, alpha, out);
    const ahead = this.ahead?.get(id);
    // Predicted with the player's seat: between its own last two ticks (client/net/prediction-seat.ts).
    const from = ahead?.from;
    if (from) {
      const a = ahead!.alpha ?? 1;
      out.x = from.place ? lerp(from.x, x, a) : x;
      out.y = from.place ? lerp(from.y, y, a) : y;
      out.z = lerp(from.z, z, a);
      out.angle = lerpAngle(from.angle, angle, a);
      return out;
    }
    const p = ahead?.exact ? undefined : this.prev.get(id);
    if (!p) {
      out.x = x;
      out.y = y;
      out.z = z;
      out.angle = angle;
    } else {
      out.x = lerp(p.x, x, alpha);
      out.y = lerp(p.y, y, alpha);
      out.z = lerp(p.z, z, alpha);
      out.angle = lerpAngle(p.angle, angle, alpha);
    }
    if (ahead) {
      out.x += ahead.ox;
      out.y += ahead.oy;
      out.z += ahead.oz;
    }
    return out;
  }

  /**
   * The player's own soldier: predicted, between its own two ticks; else as any body; either way with what is left of a
   * correction — and, riding a hull (`OwnPose.hull`: a vehicle's crew), carried with the hull as it is drawn.
   */
  private ownPose(own: OwnPose, x: number, y: number, z: number, angle: number, alpha: number, out: Pose): Pose {
    const p = own.predicted ? own : this.prev.get(own.id);
    const a = own.predicted ? own.alpha : alpha;
    const hull = own.hull >= 0 ? this.prev.get(own.hull) : undefined;
    out.x = (p ? lerp(p.x, x, a) : x) + own.ox + (hull ? lerp(hull.x, own.hullX, alpha) - own.hullX : 0);
    out.y = (p ? lerp(p.y, y, a) : y) + own.oy + (hull ? lerp(hull.y, own.hullY, alpha) - own.hullY : 0);
    out.z = p ? lerp(p.z, z, a) : z;
    out.angle = p ? lerpAngle(p.angle, angle, a) : angle;
    return out;
  }
}
