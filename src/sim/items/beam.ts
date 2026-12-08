/**
 * The beam behaviour (Phase 4: the laser rifle; foundation §3.5 `BeamAction`): a continuous beam while Fire is held.
 *
 * Every tick it is on (the trigger gate, sim/items/trigger.ts: a `hold` trigger at a round a tick — overheated or
 * with an empty cell it is off) the beam is a line under the one line rule (sim/shot-line.ts `traceShot`, as a
 * round's: chest to chest, or through the command's aim point) from the muzzle along the aim — wandering a little
 * while the soldier moves (`BeamAction.wander`) — to the first solid, the floor or the first body within its range,
 * stopped by a raised riot shield's plate, and on out of a linked portal's other end (MAX_HOPS of them, as a round):
 * a `beam` event per stretch. Each tick spends a round of the magazine (the cell's charge) and heats the item.
 *
 * What it is on takes `damage` every `pulse` (a pulse the tick it touches, then one each pulse it stays on: the
 * pulses keep time whatever it is on, so flicking it on and off a body deals no more), through `applyDamage` —
 * no hit zones, no aim punch: a beam burns where it is held. Held on the same body `burn.after` s, each pulse doses
 * it `burn.status` (burning). A plate takes the pulse (it melts). Walls and the floor take nothing: the look scorches
 * them. Contact is kept on the item (`ItemInstance.beam`): the body it is on and for how long; a tick off it takes
 * two ticks back, and a pause in the firing breaks it.
 *
 * A beam of one tick a press is a bolt (the elements: a storm's): its pulse may stun the soldier it strikes (`stun`),
 * arc on from the body it struck to the bodies near it (`chain`: sim/damage/chain.ts) and go off with a report bots
 * hear as a shot (`report`).
 *
 * Bots hear it hum within its `heard` metres (sim/bot-senses.ts).
 */
import * as smath from "../../core/smath";
import { AMMO, ITEMS } from "../content";
import type { SimContext } from "../context";
import { chain } from "../damage/chain";
import { applyDamage } from "../damage/damage";
import { applyStatus, STUNNED } from "../damage/status";
import { traceLine, type Target } from "../hitscan";
import { blockRound } from "../melee/shield";
import { plateAlong, plateHit } from "../melee/shield-plate";
import { MAX_HOPS, roundInto } from "../portals/rounds";
import { throughPoint, turnOf } from "../portals/transit";
import { traceAlong, traceShot, type ShotLine } from "../shot-line";
import type { Surface } from "../map-types";
import { TICK_DT } from "../types";
import type { ActionBehaviour } from "./behaviour-registry";
import type { BeamContact, ItemInstance } from "./inventory";
import { runSpeedOf } from "./scoped-speed";
import { movingFactor } from "./spread";
import { shotTargets } from "./targets";
import { spendRound } from "./reload";
import { pullTrigger } from "./trigger";
import type { BeamAction, ItemDef } from "./types";
import { mountOf, type Wielder } from "./wielder";

/** The beam: held down, a tick of it every tick the trigger lets through. */
export const beamBehaviour: ActionBehaviour<BeamAction> = {
  kind: "beam",
  onPress: false,
  use: (ctx, w, item, def, action, button) => item !== null && pullTrigger(ctx, w, item, def, action, button, fireBeam),
  botPress: () => "hold",
};

/** How far out of a portal's other face (m) the beam goes on, clear of its wall. */
const OFF_FACE = 1e-4;
/** A beam running out this high over the ground (m) ends in the air ("range"), not on it. */
const AIR = 0.02;
/** Ticks a tick off its body takes back from a beam's contact. */
const MISS_COST = 2;

/** Where a beam met a riot shield's plate (reused: a line at a time). */
const PLATE = plateHit();
const at = { x: 0, y: 0 };

/** How far bots hear item `id`'s beam hum (m; 0: silent, or not a beam). */
export function beamHeard(id: string): number {
  const fire = ITEMS.find(id)?.fire;
  return fire?.kind === "beam" ? (fire.heard ?? 0) : 0;
}

/** How far bots hear item `id`'s beam go off, every discharge (m; 0: it has no report). */
export function beamReport(id: string): number {
  const fire = ITEMS.find(id)?.fire;
  return fire?.kind === "beam" ? (fire.report ?? 0) : 0;
}

/** Bots hear a beam once in this many ticks (a hum heard, not a sound every tick). */
export const HEARD_EVERY = 8;

/** Ticks between a beam's pulses (at least one). */
export const pulseTicks = (action: Pick<BeamAction, "pulse">): number => Math.max(1, Math.round(action.pulse / TICK_DT));

/** The beam's contact on `item`, fresh after a pause (it did not fire last tick). */
function contactOf(ctx: SimContext, item: ItemInstance): BeamContact {
  const tick = ctx.state.tick;
  let c = item.beam;
  if (!c) item.beam = c = { on: -1, ticks: 0, next: 0, tick };
  else if (c.tick < tick - 1) {
    c.on = -1;
    c.ticks = 0;
    c.next = 0;
  }
  c.tick = tick;
  return c;
}

/** How far the beam wanders off the aim now (rad): with the wielder's speed, at the stance's and statuses' steadiness. */
function wanderOf(ctx: SimContext, w: Wielder, def: ItemDef, action: BeamAction): number {
  const most = action.wander ?? 0;
  if (most <= 0) return 0;
  const k = movingFactor(smath.hypot(w.vx, w.vy), runSpeedOf(def, w.hands.scope)) * w.steady;
  if (k <= 0) return 0;
  // Two slow sways of the arms (smooth from tick to tick), each wielder its own.
  const t = ctx.state.time;
  return most * k * (0.7 * smath.sin(t * 7.3 + w.jitterId * 1.7) + 0.3 * smath.sin(t * 12.9 + w.jitterId * 0.9));
}

/** One tick of the beam from `item` (the trigger gate let it through): its line, what it is on, the pulse. */
export function fireBeam(ctx: SimContext, w: Wielder, def: ItemDef, action: BeamAction, item: ItemInstance): void {
  const h = w.hands;
  h.shotCount++;
  // The hands fired this tick (the bots' burst clock, the rig).
  h.sinceShot = 0;
  // A unit of its cell, as a round leaves a magazine (none under the sandbox's "No reloads": sim/items/reload.ts).
  if (!spendRound(ctx.state.rules, item, ctx, w.id)) return;
  const c = contactOf(ctx, item);
  const angle = w.aim + wanderOf(ctx, w, def, action);
  const z = w.muzzleZ;
  const cx = smath.cos(angle);
  const cy = smath.sin(angle);
  // The muzzle, or closer when a wall is nearer.
  const wall = traceLine(ctx.map, w.x, w.y, z, cx, cy, 0, w.reach);
  const muzzle = wall ? Math.max(0, wall.t - 0.02) : w.reach;
  const aimAt = w.aimZ === null ? null : { dist: w.aimDist, z: w.aimZ };
  let r = traceShot(ctx.map, shotTargets(ctx, w, angle, 0, action.range), w.x, w.y, z, angle, action.range, aimAt);
  let x0 = w.x + cx * Math.min(muzzle, r.t);
  let y0 = w.y + cy * Math.min(muzzle, r.t);
  let z0 = z;
  let ox = w.x;
  let oy = w.y;
  let heading = angle;
  let flown = 0;
  for (let hop = 0; ; hop++) {
    // A raised riot shield in its line stops it on the plate (sim/melee/shield-plate.ts).
    const plate = plateAlong(ctx, w.id, ox, oy, z0, smath.cos(heading), smath.sin(heading), r.rise, r.t, PLATE);
    const link = !plate && hop < MAX_HOPS ? roundInto(ctx, r) : null;
    if (link) {
      emitBeam(ctx, w, def, item, x0, y0, z0, r, hop, "portal", -1, false, false);
      flown += r.t;
      const left = action.range - flown;
      if (left <= 1e-6) break;
      // Out of the other end, the same place on its face, the heading turned (sim/portals/rounds.ts).
      throughPoint(link, r.x, r.y, at);
      ox = x0 = at.x + link.to.nx * OFF_FACE;
      oy = y0 = at.y + link.to.ny * OFF_FACE;
      z0 = r.z;
      heading += turnOf(link);
      const rise = r.rise;
      r = traceAlong(ctx.map, shotTargets(ctx, { id: w.id, team: w.team, x: x0, y: y0 }, heading, 0, left), x0, y0, z0, heading, rise, left);
      continue;
    }
    if (plate) {
      r.end = "body";
      r.t = plate.t;
      r.x = plate.x;
      r.y = plate.y;
      r.z = plate.z;
      r.target = null;
      r.wall = null;
    }
    const on = r.target ? r.target.id : plate ? plate.soldier.id : -1;
    touch(c, on);
    const pulse = on >= 0 && c.next <= 0;
    let burning = false;
    if (pulse) {
      c.next = pulseTicks(action);
      if (plate) blockRound(ctx, w, def, action.damageType, action.damage, plate, heading);
      else if (r.target) {
        burning = burn(ctx, w, def, action, r, heading, flown + r.t, c);
        if (action.stun !== undefined || action.chain) bolt(ctx, w, def, action, r.target);
      }
    }
    const end = plate || r.target ? "body" : r.end === "floor" && r.z > groundAt(ctx, r.x, r.y) + AIR ? "range" : r.end;
    emitBeam(ctx, w, def, item, x0, y0, z0, r, hop, end, on, pulse, burning);
    break;
  }
  c.next = Math.max(0, c.next - 1);
}

/** The contact goes on: another tick on body `on` (-1: none), or a miss that takes some of it back. */
function touch(c: BeamContact, on: number): void {
  if (on >= 0 && on === c.on) {
    c.ticks++;
    return;
  }
  if (on >= 0) {
    c.on = on;
    c.ticks = 1;
    return;
  }
  c.ticks = Math.max(0, c.ticks - MISS_COST);
  if (c.ticks === 0) c.on = -1;
}

/**
 * A pulse on the body the beam is on: its damage, and — held on it long enough — the burn. True when it set it
 * burning (a dose this pulse).
 */
function burn(ctx: SimContext, w: Wielder, def: ItemDef, action: BeamAction, r: ShotLine, angle: number, distance: number, c: BeamContact): boolean {
  const target = r.target!;
  applyDamage(ctx, target.id, {
    attackerId: w.id,
    source: def.id,
    damage: action.damage,
    angle,
    x: r.x,
    y: r.y,
    z: r.z,
    distance,
    type: action.damageType,
    penetration: penetrationOf(def),
    byId: w.mountId,
    fromAbove: false,
    ...(action.armourPierce !== undefined ? { armourPierce: action.armourPierce } : {}),
  });
  const b = action.burn;
  if (!b || target.kind !== "soldier" || c.ticks * TICK_DT < b.after - 1e-9) return false;
  const s = ctx.state.soldiers.find((o) => o.id === target.id);
  if (!s?.alive) return false;
  return applyStatus(ctx, s, b.status, b.dose, { source: def.id, by: w.id, hold: b.hold, fromX: w.x, fromY: w.y }) !== null;
}

/** A bolt's pulse on `target` (its damage is dealt): the stun on a soldier it did not kill, and the chain on from it. */
function bolt(ctx: SimContext, w: Wielder, def: ItemDef, action: BeamAction, target: Target): void {
  if (action.stun !== undefined && action.stun > 0 && target.kind === "soldier") {
    const s = ctx.world.soldier(target.id);
    if (s?.alive) applyStatus(ctx, s, STUNNED, 1, { source: def.id, by: w.id, hold: action.stun });
  }
  if (action.chain) chain(ctx, { shooter: w, item: def.id, first: target, damage: action.damage, damageType: action.damageType, byId: w.mountId }, action.chain);
}

/** What a beam's cell beats of facing armour: the penetration of what it loads (its first ammo type). */
function penetrationOf(def: ItemDef): number {
  const round = def.ammo?.types[0];
  return round === undefined ? 0 : AMMO.get(round).penetration;
}

/** The ground's height under (x, y): the floor, or a low block's top. */
function groundAt(ctx: SimContext, x: number, y: number): number {
  return Math.max(0, ctx.map.heightAt(Math.floor(x), Math.floor(y)));
}

/** A stretch of the beam this tick. */
function emitBeam(
  ctx: SimContext,
  w: Wielder,
  def: ItemDef,
  item: ItemInstance,
  x0: number,
  y0: number,
  z0: number,
  r: ShotLine,
  hop: number,
  end: "wall" | "floor" | "body" | "portal" | "range",
  targetId: number,
  pulse: boolean,
  burning: boolean,
): void {
  const hit = r.wall;
  let surface: Surface = "flesh";
  let nx = 0;
  let ny = 0;
  let nz = 0;
  if ((end === "wall" || end === "portal") && hit) {
    surface = hit.post?.surface ?? ctx.map.wallSurface(hit.tx, hit.ty);
    nx = hit.nx;
    ny = hit.ny;
    nz = hit.nz;
  } else if (end === "floor" || end === "range") {
    const tx = Math.floor(r.x);
    const ty = Math.floor(r.y);
    surface = ctx.map.heightAt(tx, ty) > 0 ? ctx.map.wallSurface(tx, ty) : ctx.map.floorSurface(tx, ty);
    if (end === "floor") nz = 1;
  }
  ctx.emit("beam", {
    soldierId: w.id,
    item: def.id,
    x0,
    y0,
    z0,
    x1: r.x,
    y1: r.y,
    z1: r.z,
    hop,
    end,
    targetId,
    nx,
    ny,
    nz,
    surface,
    pulse,
    burning,
    ...mountOf(w),
    // Its colour (the laser's modes): the look draws the beam in it.
    ...(def.modes ? { mode: item.mode } : {}),
  });
}
