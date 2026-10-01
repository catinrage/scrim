/**
 * A recoilless launcher's backblast (docs/ROADMAP.md Phase 5: the RPG;
 * foundation §4 "RPG": backblast damage and push). As a round leaves the tube
 * (sim/items/projectile.ts), hot gas and dust blow out of its back in a cone
 * (`ProjectileAction.backblast`, a `BackblastDef`):
 *
 * - Whoever stands in the cone is hurt and shoved away along it, by how near
 *   the tube's end it is and how near the cone's axis: enemies always,
 *   teammates as friendly fire allows (shoved either way), training dummies
 *   too — if the gas reaches them (the blasts' one reach rule from the tube's
 *   end, sim/projectiles/blast-reach.ts: a wall shields what is behind it). Its
 *   bang deafens them by the same share.
 * - A wall close behind the tube's end throws the blast back at the shooter —
 *   the classic "never fire it with your back to a wall": `reflect.damage`, a
 *   shove forward and the bang, all of it with the wall touching the end, less
 *   the further the wall is (rays across the cone), none from `reflect.reach`.
 *   Low cover under the tube does not reflect it (the gas goes over).
 *
 * `backblast` announces it (the client's cloud of dust and smoke blowing out
 * behind, splashing off the wall). Pure and deterministic: fixed rays, bodies
 * in roster and id order.
 */
import * as smath from "../../core/smath";
import { DUMMY, type DummyEntity } from "../dummies";
import { mayWrite, type SimContext } from "../context";
import { applyDamage } from "../damage/damage";
import { applyStatus, DEAFENED } from "../damage/status";
import { TILES_ONLY, traceLine, type Target } from "../hitscan";
import { blastReaches } from "../projectiles/blast-reach";
import { friendly, type Side } from "../teams/teams";
import { LAYER } from "../world/entity";
import type { BackblastDef, ItemDef } from "./types";
import { mountOf, type Wielder } from "./wielder";

/** Rays across the cone that look for a wall behind the tube (from edge to edge). */
const WALL_RAYS = 5;
/** The height the gas reaches bodies at (m): the torso, as a blast's does. */
const BODY_Z = 1;
/** How much of its force the cone's edge keeps (its axis keeps all). */
const EDGE = 0.5;
/** A tube's end pulled in short of a wall it would be inside (m). */
const WALL_GAP = 0.02;

/** What a backblast did: where the gas left, how far the wall behind is along its axis (-1: none within its length), the share thrown back. */
export interface BackblastResult {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly wall: number;
  readonly reflected: number;
}

/**
 * The share (0..1) of a backblast a wall behind the tube's end at (x, y, z) throws back, blowing along `angle`: the
 * rays across its cone, each as near a wall as it meets within `reach` (1 touching it, 0 at `reach` or none).
 */
export function reflectedShare(ctx: SimContext, x: number, y: number, z: number, angle: number, arc: number, reach: number): number {
  let sum = 0;
  for (let i = 0; i < WALL_RAYS; i++) {
    const a = angle + arc * ((2 * i) / (WALL_RAYS - 1) - 1);
    const hit = traceLine(ctx.map, x, y, z, smath.cos(a), smath.sin(a), 0, reach, TILES_ONLY);
    if (hit) sum += 1 - hit.t / reach;
  }
  return sum / WALL_RAYS;
}

/** Where the gas leaves a tube held by `w` along `aim`: `back` m behind it, or short of a wall it would be inside. */
function tubeEnd(ctx: SimContext, w: Wielder, bb: BackblastDef, aim: number): { x: number; y: number } {
  const ux = -smath.cos(aim);
  const uy = -smath.sin(aim);
  const back = bb.back ?? 0;
  const hit = back > 0 ? traceLine(ctx.map, w.x, w.y, w.muzzleZ, ux, uy, 0, back, TILES_ONLY) : null;
  const d = hit ? Math.max(0, hit.t - WALL_GAP) : back;
  return { x: w.x + ux * d, y: w.y + uy * d };
}

const near: number[] = [];

/** The bodies it may reach: living soldiers but the shooter (roster order), then standing dummies (id order). */
function bodiesBehind(ctx: SimContext, w: Wielder, x: number, y: number, reach: number): Target[] {
  const ids = ctx.world.near(x, y, reach, LAYER.Body, near);
  const out: Target[] = [];
  for (const id of ids) {
    const s = ctx.world.soldier(id);
    if (s && s.alive && s.id !== w.id) out.push({ kind: "soldier", id: s.id, x: s.x, y: s.y, r: s.radius });
  }
  for (const id of ids) {
    const d = ctx.world.get(id);
    if (d?.kind === DUMMY.id && (d as DummyEntity).resetTimer <= 0) out.push({ kind: "dummy", id: d.id, x: d.x, y: d.y, r: (d as DummyEntity).radius });
  }
  return out;
}

/**
 * How hard a cone of half-angle `arc` and `length` m, from (x, y) along the unit (ux, uy), reaches a body of radius
 * `r` at (tx, ty): 1 at the end on its axis, falling off with the distance to the body's nearest point and toward the
 * cone's edge (to EDGE there); 0 outside it.
 */
export function coneShare(x: number, y: number, ux: number, uy: number, arc: number, length: number, tx: number, ty: number, r: number): number {
  const dx = tx - x;
  const dy = ty - y;
  const along = dx * ux + dy * uy;
  if (along <= -r) return 0;
  const dist = Math.max(0, smath.hypot(dx, dy) - r);
  if (dist >= length) return 0;
  // Off its axis: the angle to the body's nearest edge (0 when the axis passes through it).
  const perp = Math.abs(dx * uy - dy * ux);
  const off = smath.atan2(Math.max(0, perp - r), Math.max(along, 1e-3));
  if (off > arc) return 0;
  const across = off / arc;
  const edge = 1 - (1 - EDGE) * (across * across);
  return (1 - dist / length) * edge;
}

/**
 * The backblast of `def`'s round fired by `w` along `aim`: whoever is behind hurt and shoved, the shooter too when a
 * wall throws it back; announced by `backblast`.
 */
export function fireBackblast(ctx: SimContext, w: Wielder, def: ItemDef, bb: BackblastDef, aim: number): BackblastResult {
  const st = ctx.state;
  const z = w.muzzleZ;
  const end = tubeEnd(ctx, w, bb, aim);
  const blow = aim + Math.PI;
  const ux = smath.cos(blow);
  const uy = smath.sin(blow);
  const axis = traceLine(ctx.map, end.x, end.y, z, ux, uy, 0, bb.length, TILES_ONLY);
  const reflected = bb.reflect ? reflectedShare(ctx, end.x, end.y, z, blow, bb.arc, bb.reflect.reach) : 0;
  const result: BackblastResult = { x: end.x, y: end.y, z, wall: axis ? axis.t : -1, reflected };
  ctx.emit("backblast", { soldierId: w.id, item: def.id, x: end.x, y: end.y, z, angle: blow, length: bb.length, arc: bb.arc, wall: result.wall, reflected, ...mountOf(w) });
  const shooter: Side = { id: w.id, team: w.team };
  const ff = st.rules.friendlyFire;
  const dose = { source: def.id, by: w.id, fromX: end.x, fromY: end.y };
  for (const t of bodiesBehind(ctx, w, end.x, end.y, bb.length + 1)) {
    const share = coneShare(end.x, end.y, ux, uy, bb.arc, bb.length, t.x, t.y, t.r);
    if (share <= 0 || !blastReaches(ctx.map, end.x, end.y, z, t.x, t.y, BODY_Z)) continue;
    const s = t.kind === "soldier" ? ctx.world.soldier(t.id) : undefined;
    if (s) {
      // Shoved away along the cone whoever it is; deafened by its bang. (A prediction shoves nobody: sim/predict.ts.)
      if (mayWrite(ctx, s.id)) {
        s.vx += ux * (bb.push ?? 0) * share;
        s.vy += uy * (bb.push ?? 0) * share;
      }
      if (bb.deafen) applyStatus(ctx, s, DEAFENED, bb.deafen * share, dose);
      if (!ff && friendly(st, shooter, s)) continue;
    }
    const damage = Math.round(bb.damage * share);
    if (damage <= 0) continue;
    const angle = smath.atan2(t.y - end.y, t.x - end.x);
    const distance = smath.hypot(t.x - end.x, t.y - end.y);
    applyDamage(ctx, t.id, { attackerId: w.id, source: def.id, damage, angle, x: t.x - smath.cos(angle) * t.r, y: t.y - smath.sin(angle) * t.r, z: BODY_Z, distance, type: "explosive", penetration: 0.1, byId: -1, fromAbove: false });
  }
  if (reflected > 0 && bb.reflect) throwBack(ctx, w, def, bb, aim, reflected, dose);
  return result;
}

/** A wall behind threw the blast back: the shooter (its own hands only) shoved forward, deafened and hurt by the share. */
function throwBack(ctx: SimContext, w: Wielder, def: ItemDef, bb: BackblastDef, aim: number, share: number, dose: { source: string; by: number; fromX: number; fromY: number }): void {
  const s = w.soldier;
  const reflect = bb.reflect!;
  if (!s || !s.alive) return;
  s.vx += smath.cos(aim) * reflect.push * share;
  s.vy += smath.sin(aim) * reflect.push * share;
  if (bb.deafen) applyStatus(ctx, s, DEAFENED, bb.deafen * share, dose);
  const damage = Math.round(reflect.damage * share);
  if (damage <= 0) return;
  applyDamage(ctx, s.id, { attackerId: w.id, source: def.id, damage, angle: aim, x: s.x - smath.cos(aim) * s.radius, y: s.y - smath.sin(aim) * s.radius, z: BODY_Z, distance: 0, type: "explosive", penetration: 0.1, byId: -1, fromAbove: false });
}
