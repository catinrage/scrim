/**
 * Explosions move loose things (user feedback). A blast that pushes (its
 * payload's `push`: today's HE) shoves every weapon lying loose on the floor
 * (the pickups, not the ones on racks), then every loose projectile in the
 * world (whatever its motion lets blasts shove: a grenade resting, rolling or
 * flying, a dud; not a rocket or a shell in flight: MOTIONS `pushable`)
 * straight away from it, with a bit of lift, harder the nearer they are
 * (falling off to nothing at PUSH.radius), if the blast reaches them (the
 * same rule as its damage, sim/projectiles/blast-reach.ts: open lines and a
 * little round an edge — walls stop it, a crate shields a floor blast behind
 * it). They then fly, tumble, bounce
 * and settle with their own physics (sim/drops.ts,
 * sim/projectiles/motion-bounce.ts); `push` announces each shove. Living
 * soldiers get no knockback (gunplay stays crisp): only their flinch and the
 * camera shake.
 *
 * `blastPush` and `pushVelocity` are pure, so the client pushes what only it
 * has — corpses, casings, magazines, chips, debris — by the same rule, with
 * the speeds PUSH suggests for them.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { PICKUP } from "../drops";
import type { LineBlockers } from "../hitscan";
import type { HeightQuery } from "../los";
import { lineBlockers } from "../world/blockers";

import { blastReaches } from "./blast-reach";
import { pushable } from "./motions";
import type { PayloadSource } from "./payloads";
import { PROJECTILE } from "./projectile";

export const PUSH = {
  /** Nothing is pushed beyond this reach (m). */
  radius: 6,
  /** Horizontal speed (m/s) a shove gives right at the blast, by what is pushed (the client's are suggestions). */
  drop: 6.5,
  grenade: 8,
  corpse: 3.5,
  particle: 12,
  /** The upward share of a shove (a bit of lift). */
  lift: 0.45,
  /** Spin (rad/s) a shoved weapon picks up per m/s of shove. */
  spin: 1.6,
  /** Tumble (rad/s) of a shoved grenade in the air. */
  tumble: 14,
  /** The blast's centre above the grenade, and the height it must reach over the thing's base (m). */
  fromZ: 0.2,
  toZ: 0.15,
} as const;

/** How a blast pushes a thing: strength 0..1 (1 at the blast) along the unit floor direction (dx, dy). */
export interface BlastPush {
  strength: number;
  dx: number;
  dy: number;
}

const GOLDEN_ANGLE = 2.399963229728653;

/**
 * How hard a blast at (bx, by), bz above the floor, pushes a thing whose base
 * is at (x, y, z): null when it is out of reach or the blast cannot reach it
 * (walls, a crate between a floor blast and it). Straight on top of the
 * blast it goes the way `seed` picks (deterministic).
 */
export function blastPush(map: HeightQuery, bx: number, by: number, bz: number, x: number, y: number, z: number, seed = 0, out?: BlastPush, blockers?: LineBlockers): BlastPush | null {
  const dist = smath.hypot(x - bx, y - by);
  if (dist >= PUSH.radius) return null;
  if (!blastReaches(map, bx, by, bz + PUSH.fromZ, x, y, z + PUSH.toZ, undefined, blockers)) return null;
  const o = out ?? { strength: 0, dx: 0, dy: 0 };
  o.strength = 1 - dist / PUSH.radius;
  if (dist > 1e-3) {
    o.dx = (x - bx) / dist;
    o.dy = (y - by) / dist;
  } else {
    o.dx = smath.cos(seed * GOLDEN_ANGLE);
    o.dy = smath.sin(seed * GOLDEN_ANGLE);
  }
  return o;
}

/** The velocity (m/s) a push gives something whose full shove is `speed`. */
export function pushVelocity(p: Readonly<BlastPush>, speed: number, out = { vx: 0, vy: 0, vz: 0 }): { vx: number; vy: number; vz: number } {
  const v = speed * p.strength;
  out.vx = p.dx * v;
  out.vy = p.dy * v;
  out.vz = v * PUSH.lift;
  return out;
}

const push: BlastPush = { strength: 0, dx: 0, dy: 0 };
const vel = { vx: 0, vy: 0, vz: 0 };

/** A blast went off at `g`: shove the weapons on the floor and the loose projectiles about. */
export function pushLoose(ctx: SimContext, g: PayloadSource): void {
  const blockers = lineBlockers(ctx.world);
  for (const d of ctx.world.all(PICKUP)) {
    if (d.rack >= 0 || !blastPush(ctx.map, g.x, g.y, g.z, d.x, d.y, d.z, d.id, push, blockers)) continue;
    pushVelocity(push, PUSH.drop, vel);
    d.vx += vel.vx;
    d.vy += vel.vy;
    d.vz += vel.vz;
    // It tumbles away, turning one way or the other by which side of it the blast was.
    d.spin += PUSH.spin * smath.hypot(vel.vx, vel.vy) * (d.id % 2 === 0 ? 1 : -1);
    ctx.emit("push", { grenadeId: g.id, targetKind: "drop", targetId: d.id, x: d.x, y: d.y, z: d.z, ...vel });
  }
  for (const o of ctx.world.all(PROJECTILE)) {
    if (o.attachment) continue;
    if (o.id === g.id || !pushable(o) || !blastPush(ctx.map, g.x, g.y, g.z, o.x, o.y, o.z, o.id, push, blockers)) continue;
    pushVelocity(push, PUSH.grenade, vel);
    o.vx += vel.vx;
    o.vy += vel.vy;
    o.vz += vel.vz;
    o.resting = false;
    o.spinRate = PUSH.tumble;
    ctx.emit("push", { grenadeId: g.id, targetKind: "grenade", targetId: o.id, x: o.x, y: o.y, z: o.z, ...vel });
  }
}
