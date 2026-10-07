/**
 * Mounts (docs/design/foundation.md §3.8; sim/seats/types.ts): a weapon on a pivot, as the state holds it and as the
 * hand code sees it. `newMount` makes its state (an item instance and a pair of hands at rest), `pivotOf` / `seatSpot`
 * say where its pivot and its crew are in the world, `aimInArc` / `traverse` turn it, and `mountWielder` hands the
 * trigger, reload and heat code (sim/items/) a `Wielder` for it — the same code a soldier's own gun fires through,
 * its events naming the mount (`mountId`).
 */
import { angleDiff, wrapAngle } from "../../core/math";
import * as smath from "../../core/smath";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { statusMod } from "../damage/status";
import { coolDown } from "../items/heat";
import { TICK_DT } from "../types";
import { newItem, type ItemUids } from "../items/inventory";
import type { Wielder } from "../items/wielder";
import type { Soldier } from "../state";
import type { CrewedEntity, MountDef, MountState, Point3, SeatDef } from "./types";
import type { Known } from "../known";

/** A fresh mount of `def`'s item, pointing along `yaw`: its magazine full, its hands at rest. */
export function newMount(uids: ItemUids, def: MountDef, yaw: number): MountState {
  return {
    drawTimer: 0,
    fireCooldown: 0,
    reloadTimer: 0,
    reloadStage: "idle",
    burst: 0,
    spread: 0,
    recoil: 0,
    shotCount: 0,
    sinceShot: 10,
    scope: 0,
    actionTimer: 0,
    triggerArmed: false,
    grenadeHold: 0,
    burstLeft: 0,
    charge: 0,
    item: newItem(uids, def.item),
    yaw,
    aimDist: 20,
    latched: false,
    brass: 0,
  };
}

/** The most rounds a brass pile counts: past every layer a look piles (client/looks/emplacements/looks.ts `brass`). */
export const BRASS_MOST = 1000;

/** Mount `m` fired the rounds its hands counted since `before` (its `shotCount` then): its brass pile shows them. */
export function pileBrass(m: MountState, before: number): void {
  if (m.shotCount > before) m.brass = Math.min(BRASS_MOST, m.brass + (m.shotCount - before));
}

/** A point of a frame at (x, y) turned `angle`: its `p` in world axes (x forward, y right). */
export function inFrame(x: number, y: number, angle: number, p: Readonly<Pick<Point3, "x" | "y">>, out: { x: number; y: number }): { x: number; y: number } {
  const c = smath.cos(angle);
  const s = smath.sin(angle);
  out.x = x + c * p.x - s * p.y;
  out.y = y + s * p.x + c * p.y;
  return out;
}

/** Where mount `def` of entity `e` pivots (world, on the floor plane). */
export const pivotOf = (e: Readonly<Known<CrewedEntity>>, def: MountDef, out = { x: 0, y: 0 }): { x: number; y: number } => inFrame(e.x, e.y, e.angle, def.at, out);

/**
 * Where a seat's soldier stands (world): in its first mount's frame — the pivot, turned with the gun, so a gunner
 * stays behind the grips as it traverses — or the entity's, for a seat with no mount.
 */
export function seatSpot(e: Readonly<Known<CrewedEntity>>, mounts: readonly MountDef[], seat: SeatDef, out = { x: 0, y: 0 }): { x: number; y: number } {
  const first = seat.mounts[0];
  if (first === undefined) return inFrame(e.x, e.y, e.angle, seat.at, out);
  const pivot = pivotOf(e, mounts[first]!, out);
  return inFrame(pivot.x, pivot.y, e.mounts[first]!.yaw, seat.at, out);
}

/** The nearest direction to `want` inside a mount's arc: `arc` rad either side of `facing` (π or more: any). */
export function aimInArc(want: number, facing: number, arc: number): number {
  if (arc >= Math.PI) return wrapAngle(want);
  const off = angleDiff(facing, want);
  return wrapAngle(facing + Math.max(-arc, Math.min(arc, off)));
}

/** Turn from `from` toward `to` by at most `max` rad (the short way round). */
export function traverse(from: number, to: number, max: number): number {
  const d = angleDiff(from, to);
  return wrapAngle(Math.abs(d) <= max ? to : from + Math.sign(d) * max);
}

/** Whether `angle` lies inside a mount's arc round `facing` (a little slack for the float). */
export const inArc = (angle: number, facing: number, arc: number): boolean => arc >= Math.PI || Math.abs(angleDiff(facing, angle)) <= arc + 1e-9;

type Scratch = { -readonly [K in keyof Wielder]: Wielder[K] };

/** Hands at rest for the scratch wielder until its first use (no item: nothing reads it before `mountWielder` fills it). */
const IDLE_HANDS = {
  drawTimer: 0,
  fireCooldown: 0,
  reloadTimer: 0,
  reloadStage: "idle",
  burst: 0,
  spread: 0,
  recoil: 0,
  shotCount: 0,
  sinceShot: 0,
  scope: 0,
  actionTimer: 0,
  triggerArmed: false,
  grenadeHold: 0,
  burstLeft: 0,
  charge: 0,
} as const;

const scratch: Scratch = {
  hands: { ...IDLE_HANDS },
  id: -1,
  mountId: -1,
  jitterId: -1,
  team: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  aim: 0,
  aimDist: 0,
  aimZ: null,
  muzzleZ: 0,
  reach: 0,
  soldier: null,
  steady: 1,
  pace: 1,
};
const at = { x: 0, y: 0 };

/**
 * Mount `index` of `e`, worked by `s`, as a wielder: its hands, the gunner credited (`id`), the mount named in the
 * events (`mountId`) and seeding its jitter, its pivot, where it points (jolted by the gunner's aim punch: a hit
 * shakes the gun), its muzzle's height and reach. Valid until the next call: never keep it.
 */
export function mountWielder(_ctx: SimContext, e: CrewedEntity, def: MountDef, index: number, s: Soldier): Wielder {
  const m = e.mounts[index]!;
  const w = scratch;
  pivotOf(e, def, at);
  w.hands = m;
  w.id = s.id;
  w.mountId = e.id;
  w.jitterId = e.id * 8 + index;
  w.team = s.team;
  w.x = at.x;
  w.y = at.y;
  w.vx = 0;
  w.vy = 0;
  w.aim = m.yaw + s.punch;
  w.aimDist = m.aimDist;
  w.aimZ = null;
  w.muzzleZ = def.at.z;
  w.reach = def.reach;
  w.soldier = null;
  // A tripod is steady; a dazed or gassed gunner still spoils its aim.
  w.steady = statusMod(s, "accuracy");
  // A chilled gunner's hands work it slower (exactly 1 with none).
  w.pace = statusMod(s, "fireRate");
  return w;
}

/**
 * A tick of mount `m`'s heat, after the soldiers (its entity's own step: an emplacement's, a vehicle's): one not being
 * fired — none this tick, its cycle over — cools, manned or not (sim/items/heat.ts: an overheated gun frees itself as
 * it cools). `gunner`: who works it (-1: nobody).
 */
export function coolMount(ctx: SimContext, gunner: number, m: MountState): void {
  if (m.sinceShot > 0 && m.fireCooldown <= 0) coolDown(ctx, gunner, m.item, ITEMS.get(m.item.def), TICK_DT);
}
