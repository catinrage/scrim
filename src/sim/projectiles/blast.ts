import { control } from "../hooks/control";
/**
 * The `blast` payload (foundation §3.6; PLAN §4 "Grenades": today's HE, later
 * every explosive's — rockets, 40 mm rounds, shells, mines, satchels, barrels
 * and wrecks). Its numbers are its definition's (`BlastPayload`; the HE's are
 * HE_BLAST, content/projectiles.ts):
 *
 * - `explode`, then it blows a hole through any smoke it reaches
 *   (sim/smoke-carve.ts), which fills back in, and shoves the loose things
 *   about (sim/projectiles/blast-push.ts), when the definition says so; its
 *   heat melts the frost it reaches (sim/areas/apply.ts `thawBlast`).
 * - Its bang numbs the ears of everyone near — the thrower, teammates and bots
 *   too — by distance, half through a wall (sim/projectiles/bang.ts:
 *   `deafened`, so the audio muffles and rings and a bot hears less far for
 *   a few seconds), before the blow lands.
 * - Every body within its radius takes up to its damage, falling off
 *   linearly with the distance to the body's nearest point, if the blast
 *   reaches its torso (sim/projectiles/blast-reach.ts `blastReaches`: open
 *   lines through the tile height field and a little round an edge — walls
 *   stop it, a crate shields a blast on the floor, a grenade on a crate top
 *   reaches over the block). It hurts the thrower, and teammates only with
 *   friendly fire. Armour, god mode and deaths go through `applyDamage`
 *   (sim/damage/damage.ts), as an `explosive` blow of its penetration, `byId`
 *   what went off.
 * - The wall tiles it reaches take `tiles` of that (sim/damage/tiles.ts):
 *   none for today's HE, and nothing breaks until a material has hp.
 * - What it `leaves` burning starts round it (sim/projectiles/blast-leaves.ts:
 *   a meteor's patches of fire), when the definition says so.
 */
import * as smath from "../../core/smath";
import { tileRange } from "../collision";
import type { SimContext } from "../context";
import { applyDamage } from "../damage/damage";
import { damageTile } from "../damage/tiles";
import { DUMMY, type DummyEntity } from "../dummies";
import type { Target } from "../hitscan";
import { roofBetween } from "../roofs";
import { topOf } from "../shot-line";
import { blastReaches } from "./blast-reach";
import { carveBlast } from "../smoke-carve";
import { thawBlast } from "../areas/apply";
import { friendly, type Side } from "../teams/teams";
import { lineBlockers } from "../world/blockers";
import { LAYER, type Entity } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { localU, obb, obbNearest } from "../world/obb";
import { topAlong } from "../world/steps";
import { blastFacing, blastRadiusToward, blastReachOf } from "./blast-cone";
import { leaveBehind } from "./blast-leaves";
import { deafenAround } from "./bang";
import { pushLoose } from "./blast-push";
import type { PayloadSource } from "./payloads";
import type { BlastPayload } from "./types";

/** A blast's damage (whole points) at `reach` metres from the body: its damage at the body, 0 from its radius (or `radius`: a cone's reach). */
export function blastDamageAt(def: BlastPayload, reach: number, radius = def.radius): number {
  if (reach >= radius) return 0;
  return Math.round(def.damage * (1 - Math.max(0, reach) / radius));
}

/** A blast goes off at `at`. */
export function blast(ctx: SimContext, at: PayloadSource, def: BlastPayload): void {
  if (ctx.hooks.explode.size) {
    const p = control(ctx, "explode", { sourceId: at.id, ownerId: at.owner, item: at.item, x: at.x, y: at.y, z: at.z, radius: def.radius, damage: def.damage });
    if (!p) return;
    def = { ...def, radius: p.radius, damage: p.damage };
  }
  const facing = blastFacing(def, at);
  // A directional blast (a claymore) says which way it faces and how far its fan reaches.
  const dir = facing && def.cone ? { dirX: facing.x, dirY: facing.y, reach: def.cone.reach, spread: def.cone.half } : NO_DIR;
  ctx.emit("explode", { grenadeId: at.id, ownerId: at.owner, x: at.x, y: at.y, z: at.z, radius: def.radius, item: at.item, ...(at.def !== undefined ? { def: at.def } : {}), ...dir });
  if (def.carve) carveBlast(ctx, at.x, at.y, def.radius, at.z + def.lift);
  // Its heat melts frost it reaches (sim/areas/apply.ts: an area that `thaw`s).
  thawBlast(ctx, at.x, at.y, def.radius, at.z + def.lift);
  if (def.push) pushLoose(ctx, at);
  const oz = at.z + def.lift;
  // The bang numbs the ears of everyone near before the blow lands (one it kills goes down deafened: the ringing
  // fades while it is down), from where it went off (the audio rings from there).
  if (def.bang) deafenAround(ctx, at.x, at.y, oz, def.bang, { source: at.item, by: at.owner, fromX: at.x, fromY: at.y });
  const blockers = lineBlockers(ctx.world);
  for (const t of blastTargets(ctx, at, blastReachOf(def))) {
    if (t.box) {
      blastHull(ctx, at, def, oz, t);
      continue;
    }
    const distance = smath.hypot(t.x - at.x, t.y - at.y);
    // A body in a band of heights is as far as its band is, up or down (a drone overhead: Phase 7); and under a blast
    // shot out of the air (`at.air`: sim/projectiles/intercept.ts), any body is as far as its top is below it.
    const dz = t.band ? Math.max(0, t.band.z0 - oz, oz - t.band.z1) : at.air ? Math.max(0, oz - topOf(t)) : 0;
    const reach = dz > 0 ? smath.hypot(Math.max(0, distance - t.r), dz) : distance - t.r;
    const damage = blastDamageAt(def, reach, blastRadiusToward(def, at, t.x, t.y));
    // To the torso, crouched or not: a grenade on the low wall a soldier crouches behind still reaches him (one standing
    // up in a hull's ring: its torso up there). A body in a band of heights (a mine) is reached at the middle of its band.
    const tz = t.band ? (t.band.z0 + t.band.z1) / 2 : def.bodyZ + (t.lift ?? 0);
    if (damage <= 0 || !blastReaches(ctx.map, at.x, at.y, oz, t.x, t.y, tz, undefined, blockers)) continue;
    const angle = distance > 1e-6 ? smath.atan2(t.y - at.y, t.x - at.x) : 0;
    applyDamage(ctx, t.id, {
      attackerId: at.owner,
      // What made it: the kill feed's icon.
      source: at.item,
      damage,
      angle,
      x: t.x - smath.cos(angle) * t.r,
      y: t.y - smath.sin(angle) * t.r,
      z: tz,
      distance,
      type: "explosive",
      penetration: def.penetration,
      byId: at.id,
      fromAbove: false,
    });
  }
  if (def.tiles > 0) blastTiles(ctx, at, def, oz);
  // What it leaves burning behind it (a meteor's patches of fire: sim/projectiles/blast-leaves.ts).
  if (def.leaves) leaveBehind(ctx, at, def.leaves, oz);
}

const near: number[] = [];
const hull = obb();
const nearest = { x: 0, y: 0 };

/**
 * A hull (appended, Phase 8: a vehicle, a wreck) in a blast: the blow by the distance to its nearest point, if the
 * blast reaches that point at its middle height (as tall as it is there) — from above (its roof's armour) when it went off over its top; the
 * way the blow travels from the blast toward the hull's centre, so it strikes the face nearest it.
 */
function blastHull(ctx: SimContext, at: PayloadSource, def: BlastPayload, oz: number, t: Target): void {
  hull.x = t.x;
  hull.y = t.y;
  hull.angle = t.box!.angle;
  hull.hl = t.r;
  hull.hw = t.box!.hw;
  obbNearest(hull, at.x, at.y, nearest);
  // (As tall as it is there: a car's low bonnet or bed, sim/world/steps.ts.)
  const top = t.steps ? topAlong({ z1: t.top ?? 1.8, steps: t.steps }, localU(hull, nearest.x, nearest.y)) : (t.top ?? 1.8);
  const flat = smath.hypot(nearest.x - at.x, nearest.y - at.y);
  // (Under a blast shot out of the air, as far as its top is below it.)
  const reach = at.air && oz > top ? smath.hypot(flat, oz - top) : flat;
  const damage = blastDamageAt(def, reach, blastRadiusToward(def, at, nearest.x, nearest.y));
  const z = Math.min(top * 0.5, oz);
  if (damage <= 0 || (reach > 1e-6 && !blastReaches(ctx.map, at.x, at.y, oz, nearest.x, nearest.y, z, undefined, lineBlockers(ctx.world, { skip: t.id })))) return;
  const dx = t.x - at.x;
  const dy = t.y - at.y;
  const angle = smath.hypot(dx, dy) > 1e-6 ? smath.atan2(dy, dx) : 0;
  applyDamage(ctx, t.id, {
    attackerId: at.owner,
    source: at.item,
    damage,
    angle,
    x: nearest.x,
    y: nearest.y,
    z,
    distance: reach,
    type: "explosive",
    penetration: def.penetration,
    byId: at.id,
    fromAbove: oz >= top,
  });
}

/**
 * Bodies a blast can hurt: living soldiers (the thrower too; its allies only
 * with friendly fire: sim/teams/teams.ts), then standing dummies — those whose
 * reach comes within `radius` (the world's hash: ids ascending, soldiers in
 * roster order).
 */
function blastTargets(ctx: SimContext, at: PayloadSource, radius: number): Target[] {
  const st = ctx.state;
  const ff = st.rules.friendlyFire;
  const thrower: Side = { id: at.owner, team: at.team };
  const out: Target[] = [];
  const ids = ctx.world.near(at.x, at.y, radius, LAYER.Body, near);
  for (const id of ids) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || (!ff && s.id !== at.owner && friendly(st, thrower, s))) continue;
    if (s.lift > 0) out.push({ kind: "soldier", id: s.id, x: s.x, y: s.y, r: s.radius, lift: s.lift });
    else out.push({ kind: "soldier", id: s.id, x: s.x, y: s.y, r: s.radius });
  }
  for (const id of ids) {
    const d = ctx.world.get(id);
    if (d?.kind === DUMMY.id && (d as DummyEntity).resetTimer <= 0) out.push({ kind: "dummy", id: d.id, x: d.x, y: d.y, r: (d as DummyEntity).radius });
    else if (d && d.kind !== DUMMY.id && d.id !== at.id && !ctx.world.soldier(id)) {
      // A hull (Phase 8: a vehicle, a wreck): an entity whose body is a box; else a body in a band (a mine).
      const shape = kindOf(d).body?.(d);
      if (shape?.shape === "box" && shape.steps) out.push({ kind: d.kind, id: d.id, x: d.x, y: d.y, r: shape.r, box: { angle: d.angle, hw: shape.hw }, top: shape.z1, steps: shape.steps });
      else if (shape?.shape === "box") out.push({ kind: d.kind, id: d.id, x: d.x, y: d.y, r: shape.r, box: { angle: d.angle, hw: shape.hw }, top: shape.z1 });
      else bandedBody(d, out);
    }
  }
  return out;
}

/** Any other entity that is a body now and takes blows (appended, Phase 5: a mine, a tripwire's box), in its band. */
function bandedBody(e: Entity, out: Target[]): void {
  const kind = kindOf(e);
  const shape = kind.damage ? kind.body?.(e) : null;
  if (shape) out.push({ kind: e.kind, id: e.id, x: e.x, y: e.y, r: shape.r, band: { z0: shape.z0, z1: shape.z1 } });
}

/** A blast that faces nowhere adds nothing to its `explode`. */
const NO_DIR: { dirX?: number; dirY?: number; reach?: number; spread?: number } = {};

/** How far in front of a tile's face the blast's line to it ends (m): outside the tile, so the tile itself does not stop it. */
const FACE_GAP = 0.01;

/**
 * The wall tiles within the blast's radius whose nearest point it reaches
 * (the line rule from its centre to just in front of that point, no higher
 * than the tile's top; the tile it lies on is reached from above) take
 * `tiles` × its damage there, in tile order.
 */
function blastTiles(ctx: SimContext, at: PayloadSource, def: BlastPayload, oz: number): void {
  const map = ctx.map;
  const r = def.radius;
  const tx0 = Math.floor(at.x - r);
  const tx1 = Math.floor(at.x + r);
  const ty0 = Math.floor(at.y - r);
  const ty1 = Math.floor(at.y + r);
  // A blast that is nowhere (its place no number) reaches no wall: the loop over its tiles would never end.
  if (!tileRange(tx0, tx1, ty0, ty1)) return;
  const blockers = lineBlockers(ctx.world);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!map.inBounds(tx, ty) || !map.isSolid(tx, ty)) continue;
      const px = Math.min(tx + 1, Math.max(tx, at.x));
      const py = Math.min(ty + 1, Math.max(ty, at.y));
      const d = smath.hypot(px - at.x, py - at.y);
      const damage = Math.round(blastDamageAt(def, d) * def.tiles);
      if (damage <= 0) continue;
      const top = map.heightAt(tx, ty);
      // Just below the tile's top face (1 mm): a 2.2 m wall stored in float32 sits under a 2.2 m roof plane, not above it.
      const z = Math.min(oz, Math.max(0, top - 1e-3));
      if (d > FACE_GAP) {
        if (!blastReaches(map, at.x, at.y, oz, px + ((at.x - px) / d) * FACE_GAP, py + ((at.y - py) / d) * FACE_GAP, z, undefined, blockers)) continue;
      } else if (roofBetween(map, at.x, at.y, oz, tx + 0.5, ty + 0.5, z)) continue;
      const angle = d > 1e-6 ? smath.atan2(py - at.y, px - at.x) : 0;
      damageTile(ctx, tx, ty, {
        attackerId: at.owner,
        source: at.item,
        damage,
        angle,
        x: px,
        y: py,
        z,
        distance: d,
        type: "explosive",
        penetration: def.penetration,
        byId: at.id,
        fromAbove: oz >= top,
      });
    }
  }
}
