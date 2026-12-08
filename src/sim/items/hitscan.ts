/**
 * The hitscan behaviour (a gun's Fire): the trigger gate
 * (sim/items/trigger.ts), then a round. A round is the `shot` (muzzle flash,
 * sound, casing, kick), then for each bullet or pellet a hitscan ray, the
 * `whizz` of soldiers it passed close to, its `bullet` (tracer), and what it
 * did at the end — an `impact` on a wall or the floor, or a `hit` on a body
 * (or it is sent on: through a portal, off a plate that reflects — sim/items/
 * round-legs.ts).
 * A bullet through a smoke cloud carves a tunnel along its line
 * (`smokeCarve`, sim/smoke-carve.ts). A round that hits a soldier jolts its
 * aim by its ammunition's `punch` (sim/punch.ts); the rounds leave along the
 * wielder's aim, the shooter's own punch included.
 *
 * Bullets leave the wielder's muzzle height (a soldier's chest: AIM_HEIGHT
 * standing, lower crouched, sim/stance.ts) and fly through the aim point
 * (sim/shot-line.ts `traceShot`) under the one line rule (sim/hitscan.ts
 * `traceLine`): by default chest to chest — level between standing soldiers,
 * over crates, sandbags and low walls, into walls, tall blocks and thin posts
 * (palm trunks, the floodlight's pole), and down to a crouched body's chest,
 * or up from a crouched shooter's, which a low wall in between then stops;
 * or through the height the command gave (`Command.aimZ`). One that runs out
 * of range over a low block comes down on its top.
 */
import * as smath from "../../core/smath";
import { AMMO } from "../content";
import type { SimContext } from "../context";
import { applyDamage, falloffDamage } from "../damage/damage";
import { damageTile, tileHp } from "../damage/tiles";
import { nearMisses, traceLine, type LineHit, type RayResult, type Target } from "../hitscan";
import { PUNCH } from "../punch";
import { traceShot } from "../shot-line";
import { carveBullet } from "../smoke-carve";
import { runSpeedOf } from "./scoped-speed";
import { afterShot, coneOf, shotDirections } from "./spread";
import type { ActionBehaviour } from "./behaviour-registry";
import type { ItemInstance } from "./inventory";
import { listeners, shotTargets, standing } from "./targets";
import { botPressOf, pullTrigger } from "./trigger";
import type { HitscanAction, ItemDef, ItemId } from "./types";
import { ROOF_SURFACE } from "../roofs";
import { mountOf, type Wielder } from "./wielder";
import { roundInto } from "../portals/rounds";
import { blockRound } from "../melee/shield";
import { plateAlong, plateHit, type PlateHit } from "../melee/shield-plate";
import { reflectOff, type Mirrored } from "../melee/reflect";
import { roundOn } from "./round-legs";
import { spendRound } from "./reload";
import { afterRound } from "./clip";
import { ALOFT, flakTargets, flies, intercept } from "../projectiles/intercept";

/** What an item without modes adds to its events: nothing. */
const NO_MODE = {} as const;

/** A bullet passing within this distance of a soldier's centre whizzes by them (m). */
export const WHIZZ_RADIUS = 1.0;
/** Hits this close to parallel with a wall face (|cos| of the incidence) may ricochet. */
export const RICOCHET_COS = 0.35;

/** Guns: the trigger gate, then a round of bullets or pellets from the magazine in hand. */
export const hitscanBehaviour: ActionBehaviour<HitscanAction> = {
  kind: "hitscan",
  onPress: false,
  use: (ctx, w, item, def, action, button) => item !== null && pullTrigger(ctx, w, item, def, action, button, fireGun),
  botPress: (action) => botPressOf(action.trigger),
};

/** Fire one round of `action` from `item` (the caller checked the trigger, timers and magazine). */
export function fireGun(ctx: SimContext, w: Wielder, def: ItemDef, action: HitscanAction, item: ItemInstance): void {
  const h = w.hands;
  const weapon = def.id;
  const z = w.muzzleZ;
  const shotIndex = h.shotCount++;
  const cone = coneOf(h, action, smath.hypot(w.vx, w.vy), runSpeedOf(def, h.scope), w.steady, w.aimDist);
  const { center, rays } = shotDirections(ctx.state.salt, w.jitterId, h, action, w.aim, shotIndex, cone);
  if (!spendRound(ctx.state.rules, item, ctx, w.id)) return;
  const tracer = action.tracerEvery > 0 && shotIndex % action.tracerEvery === 0;
  const cx = smath.cos(center);
  const cy = smath.sin(center);
  const wall = traceLine(ctx.map, w.x, w.y, z, cx, cy, 0, w.reach);
  const muzzle = wall ? Math.max(0, wall.t - 0.02) : w.reach;
  const mx = w.x + cx * muzzle;
  const my = w.y + cy * muzzle;
  // An item with modes says which it fired in (its look may differ: a suppressor on or off).
  const mode = def.modes ? { mode: item.mode } : NO_MODE;
  ctx.emit("shot", { soldierId: w.id, weapon, x: mx, y: my, z, angle: center, burst: h.burst, mag: item.mag, tracer, spread: cone, ...mountOf(w), ...mode });
  // The last round of an en-bloc clip throws the clip out: its ping (sim/items/clip.ts).
  afterRound(ctx, w, item, def);

  let spread = 0;
  for (const a of rays) spread = Math.max(spread, Math.abs(a - center));
  let targets = shotTargets(ctx, w, center, spread, action.range);
  // A gun that looks for what flies: the projectiles in the air its rounds may meet (sim/projectiles/intercept.ts).
  if (action.flak) flakTargets(ctx, w, w.x, w.y, action.range, action.flak.pad, targets);
  let ears = listeners(ctx, w);
  const heard = new Set<number>();
  // Through the aim point the command gave (Command.aimZ), else chest to chest (sim/shot-line.ts).
  const aimAt = w.aimZ === null ? null : { dist: w.aimDist, z: w.aimZ };
  for (const angle of rays) {
    // Chest to chest by default: level between standing soldiers, down to a crouched one's chest, up from one's own.
    const r = traceShot(ctx.map, targets, w.x, w.y, z, angle, action.range, aimAt);
    // A shield's plate in its line (in front, aside, on a back) first stops it (sim/melee/shield-plate.ts) — or, one
    // that reflects, throws it back (sim/melee/reflect.ts).
    const plate = plateAlong(ctx, w.id, w.x, w.y, z, smath.cos(angle), smath.sin(angle), r.rise, r.t, PLATE);
    if (plate) stopOnPlate(r, plate);
    const mirrored = plate ? reflectOff(plate, smath.cos(angle), smath.sin(angle), 0, MIRRORED) : null;
    for (const m of nearMisses(ears, w.x, w.y, angle, r.t, WHIZZ_RADIUS)) {
      if (heard.has(m.id) || (r.target?.kind === "soldier" && r.target.id === m.id) || plate?.soldier.id === m.id) continue;
      heard.add(m.id);
      ctx.emit("whizz", { soldierId: m.id, shooterId: w.id, x: m.x, y: m.y, distance: m.distance });
    }
    // The tracer starts at the muzzle distance along its own ray, so it draws exactly the path that was traced.
    const start = Math.min(muzzle, r.t);
    const x0 = w.x + smath.cos(angle) * start;
    const y0 = w.y + smath.sin(angle) * start;
    // Into a linked portal's opening: it flies on out of the other end (sim/portals/rounds.ts).
    const link = roundInto(ctx, r);
    ctx.emit("bullet", { soldierId: w.id, weapon, x0, y0, x1: r.x, y1: r.y, z, tracer, end: r.end, ...mountOf(w), z1: r.z, ...mode, ...(link ? { portal: link.from.id } : mirrored ? { mirror: plate!.soldier.id } : NO_PORTAL) });
    // Through smoke it carves a tunnel for a moment (CS2); the damage ignores smoke.
    carveBullet(ctx, w.x, w.y, r.x, r.y);
    // Sent on — out of the portal's other end, or off the plate, mirrored —: its further legs (sim/items/round-legs.ts).
    if (link || mirrored) {
      roundOn(ctx, w, def, action, item, r, angle, link, plate, mirrored, tracer, mode, heard);
      continue;
    }
    if (r.target) {
      const target = r.target;
      // What flies is shot out of the air (its definition says how); a body takes the round.
      if (flies(target)) intercept(ctx, target.id, { attackerId: w.id, source: def.id, mountId: w.mountId });
      else roundHits(ctx, w, def, action, item, target, r, angle, w.x, w.y, r.t);
      // A body that just fell no longer stops (or hears) the next pellet.
      if (!standing(ctx, target)) {
        targets = targets.filter((t) => t !== target);
        if (target.kind === "soldier") ears = ears.filter((t) => t.id !== target.id);
      }
    } else if (plate) {
      blockRound(ctx, w, def, action.damageType, falloffDamage(action, plate.t), plate, angle);
    } else if (!(action.flak && spentAloft(ctx, r))) {
      emitImpact(ctx, w, weapon, r, angle);
      // A tile that takes blows (one somebody raised: sandbags, a built wall) takes the round.
      if (r.end === "wall" && r.wall && !r.wall.post && !r.wall.roof) roundStrikesTile(ctx, w, def, action, r.wall, angle);
    }
  }
  afterShot(h, action);
}

/** A round ran out of range up in the air, having struck nothing: spent there (a flak round's end: no impact under it). */
function spentAloft(ctx: SimContext, r: RayResult & { z: number }): boolean {
  return r.end === "floor" && r.z - ctx.map.heightAt(Math.floor(r.x), Math.floor(r.y)) >= ALOFT;
}

/** Where a round met a shield's plate, and how one that reflects throws it back (reused: a line at a time). */
const PLATE = plateHit();
const MIRRORED: Mirrored = { nx: 0, ny: 0, dx: 0, dy: 0 };

/** The round's line ends where it met the plate: struck there, as a body is (its tracer ends on the plate). */
export function stopOnPlate(r: RayResult & { z: number }, p: PlateHit): void {
  r.end = "body";
  r.t = p.t;
  r.x = p.x;
  r.y = p.y;
  r.z = p.z;
  r.target = null;
  r.wall = null;
}

/** Nothing sends a bullet on (most rounds): nothing appended to its event. */
const NO_PORTAL: { readonly portal?: number; readonly mirror?: number } = {};

/**
 * A round of `action` from `item` strikes body `target` where line `r` ended, flying along `angle` from (ox, oy) —
 * the muzzle's ray, or a portal's other end —, `distance` m in all (its falloff).
 */
export function roundHits(
  ctx: SimContext,
  w: Wielder,
  def: ItemDef,
  action: HitscanAction,
  item: ItemInstance,
  target: Target,
  r: RayResult & { z: number },
  angle: number,
  ox: number,
  oy: number,
  distance: number,
): void {
  applyDamage(ctx, target.id, {
    attackerId: w.id,
    source: def.id,
    damage: falloffDamage(action, distance),
    angle,
    // (A body judged where its shooter saw it is struck where it stands now: sim/rewind.ts.)
    x: target.dx === undefined ? r.x : r.x + target.dx,
    y: target.dy === undefined ? r.y : r.y + target.dy,
    z: r.z,
    distance,
    type: action.damageType,
    penetration: penetrationOf(def),
    byId: w.mountId,
    fromAbove: false,
    // How far off its centre the ray passed: the body's hit zone (sim/damage/profiles.ts).
    offset: rayOffset(target, ox, oy, angle),
    ...(action.armourPierce !== undefined ? { armourPierce: action.armourPierce } : {}),
    // The round jolts the aim of a soldier it hits (sim/punch.ts).
    punch: punchOf(def, item),
  });
}

/** A round of `action` struck the solid tile `hit` names, flying along `angle`: the tile takes it if it takes blows (sim/damage/tiles.ts). */
export function roundStrikesTile(ctx: SimContext, w: Wielder, def: ItemDef, action: HitscanAction, hit: LineHit, angle: number): void {
  if (tileHp(ctx, hit.tx, hit.ty) <= 0) return;
  damageTile(ctx, hit.tx, hit.ty, {
    attackerId: w.id,
    source: def.id,
    damage: falloffDamage(action, hit.t),
    angle,
    x: hit.x,
    y: hit.y,
    z: hit.z,
    distance: hit.t,
    type: action.damageType,
    penetration: penetrationOf(def),
    byId: w.mountId,
    fromAbove: hit.nz > 0,
  });
}

/**
 * How far off the centre of body `t` a ray from (x, y) along `angle` passes,
 * as a share of its radius: 0 dead centre .. 1 a graze (the perpendicular
 * distance from the centre to the ray's line in plan).
 */
export function rayOffset(t: Readonly<Pick<Target, "x" | "y" | "r">>, x: number, y: number, angle: number): number {
  const across = Math.abs((t.x - x) * smath.sin(angle) - (t.y - y) * smath.cos(angle));
  return Math.min(1, across / Math.max(t.r, 1e-9));
}

/** What a round of this gun beats of facing armour: the penetration of the round it loads (its first ammo type). */
function penetrationOf(def: ItemDef): number {
  const round = def.ammo?.types[0];
  return round === undefined ? 0 : AMMO.get(round).penetration;
}

/** The aim punch per point of damage of the round `item` is loaded with (its ammunition's; else its first type's, else PUNCH's). */
function punchOf(def: ItemDef, item: ItemInstance): number {
  const round = AMMO.find(item.ammo) ?? AMMO.find(def.ammo?.types[0] ?? "");
  return round?.punch ?? PUNCH.perPoint;
}

/**
 * A bullet that ended on a solid (its face, where it met it — or its top, had
 * it come down into one) or, at the end of its range, on the ground under it:
 * the floor, or the top of a low block it was passing over.
 */
export function emitImpact(ctx: SimContext, w: Wielder, weapon: ItemId, r: RayResult, angle: number): void {
  const map = ctx.map;
  const hit = r.wall;
  if (r.end === "wall" && hit) {
    const incidence = Math.abs(smath.cos(angle) * hit.nx + smath.sin(angle) * hit.ny);
    ctx.emit("impact", {
      soldierId: w.id,
      weapon,
      x: r.x,
      y: r.y,
      z: hit.z,
      nx: hit.nx,
      ny: hit.ny,
      nz: hit.nz,
      surface: hit.roof ? ROOF_SURFACE : (hit.post?.surface ?? map.wallSurface(hit.tx, hit.ty)),
      ricochet: hit.nz === 0 && incidence < RICOCHET_COS,
      ...mountOf(w),
    });
    return;
  }
  const tx = Math.floor(r.x);
  const ty = Math.floor(r.y);
  const ground = map.heightAt(tx, ty);
  ctx.emit("impact", {
    soldierId: w.id,
    weapon,
    x: r.x,
    y: r.y,
    z: ground,
    nx: 0,
    ny: 0,
    nz: 1,
    surface: ground > 0 ? map.wallSurface(tx, ty) : map.floorSurface(tx, ty),
    ricochet: false,
    ...mountOf(w),
  });
}
