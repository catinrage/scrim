/**
 * Bots and doors (sim/doors/door.ts):
 *
 * - **Planning** (`doorGrid`): a shut door a bot can open — not locked, or it carries keys — is a tile it can walk,
 *   at a price (DOORS_NAV.cost tiles), so A* (sim/bot-nav.ts) goes through it unless a way round is about as short. A
 *   locked door without keys is wall to it. On a map without doors the grid is the one given: bots exactly as they
 *   were.
 * - **On the way** (`doorPress`): its move leading into a shut door it can open, in reach, it presses E — the sim's own
 *   rule for what E acts on (sim/world/interact.ts): if something else is nearer its hand, it does not.
 * - **Behind it**: on patrol it shuts the door it opened once it is through and clear of it (one try: a friend in the
 *   doorway keeps it open).
 * - **A guard's keys are for its rounds** (`keysOf`, `opensNow`): a guard-brained bot (sim/guards/) unlocks a door
 *   only on its rounds, and only where they lead nowhere else — its way is planned without a key first, with them
 *   only when there is no such way (sim/bot-nav.ts). Looking into something, or hunting, a locked door is as good as
 *   a wall to it — nobody went through it —, so an alarm never unlocks the house for the thief it is after.
 */
import * as smath from "../core/smath";
import { BUTTON, hasButton } from "./command";
import type { SimContext } from "./context";
import { DOOR, doorAt, isShut, opensFor } from "./doors/door";
import type { DoorEntity } from "./doors/types";
import { TASK } from "./guards/types";
import type { WalkGrid } from "./pathfinding";
import type { BotBrain, Soldier } from "./state";
import { interactable } from "./world/interact";
import type { Known } from "./known";

export const DOORS_NAV = {
  /** What a shut door costs a path, in tiles: a way round up to this much longer is taken instead. */
  cost: 3,
  /** How far ahead along its move (m) a bot looks for the door in its way. */
  ahead: 0.9,
  /** Clear of a door it came through (m from its centre), it shuts it; this far off, or after it has shut, it lets it be. */
  behind: 1.15,
  forget: 3,
} as const;

/** How bot `s` uses the keys it may carry: freely; only where there is no other way (a guard on its rounds); not at all (a guard off them). */
export const KEYS = { Free: 0, LastResort: 1, None: 2 } as const;
export type KeyUse = (typeof KEYS)[keyof typeof KEYS];

export function keysOf(s: Readonly<Soldier>): KeyUse {
  const guard = s.bot?.guard;
  if (guard === undefined || guard === null) return KEYS.Free;
  return guard.task === TASK.Patrol ? KEYS.LastResort : KEYS.None;
}

/**
 * Could bot `s` open door `d` now, and would it: not locked — or it carries keys, and is not a guard off its rounds
 * (see the header).
 */
export function opensNow(s: Readonly<Soldier>, d: Readonly<Known<DoorEntity>>): boolean {
  return !d.locked || (keysOf(s) !== KEYS.None && opensFor(s, d));
}

/**
 * The grid `base` with the shut doors `s` can open walkable, at a cost; `base` itself on a map without doors.
 * `locks` false: the locked ones left out, keys or none (the way without unlocking anything).
 */
export function doorGrid(ctx: SimContext, s: Soldier, base: WalkGrid, locks = true): WalkGrid {
  const doors = ctx.world.all(DOOR);
  if (doors.length === 0) return base;
  // The doors it can go through now, by tile.
  const open = new Set<number>();
  for (const d of doors) if (isShut(d) && (locks ? opensNow(s, d) : !d.locked)) open.add(d.ty * base.w + d.tx);
  if (open.size === 0) return base;
  return {
    w: base.w,
    h: base.h,
    isWalkable: (tx, ty) => base.isWalkable(tx, ty) || open.has(ty * base.w + tx),
    cost: (tx, ty) => (base.cost ? base.cost(tx, ty) : 0) + (open.has(ty * base.w + tx) ? DOORS_NAV.cost : 0),
  };
}

/** The shut door in the way of `s` moving along (mx, my) that it can open and E would act on now, or null. */
export function doorAhead(ctx: SimContext, s: Soldier, mx: number, my: number): DoorEntity | null {
  const len = smath.hypot(mx, my);
  if (len < 1e-6) return null;
  const d = doorAt(ctx, Math.floor(s.x + (mx / len) * DOORS_NAV.ahead), Math.floor(s.y + (my / len) * DOORS_NAV.ahead));
  if (!d || !isShut(d) || !opensNow(s, d)) return null;
  return interactable(ctx, s) === d ? d : null;
}

/**
 * The Use button (or 0) for bot `s` moving along (mx, my) this tick: a press to open the door in its way, or — on
 * patrol — to shut behind it the one it came through. A press is an edge: never on the tick after one.
 */
export function doorPress(ctx: SimContext, s: Soldier, b: BotBrain, mx: number, my: number): number {
  if (ctx.world.all(DOOR).length === 0) return 0;
  const fresh = !hasButton(s.buttons, BUTTON.Use);
  const ahead = doorAhead(ctx, s, mx, my);
  if (ahead) {
    if (!fresh) return 0;
    b.door = ahead.id;
    return BUTTON.Use;
  }
  return fresh && shutBehind(ctx, s, b) ? BUTTON.Use : 0;
}

/** On patrol, clear of the door it opened and with E on it: shut it (true: press). It forgets the door either way once it has tried, or left. */
function shutBehind(ctx: SimContext, s: Soldier, b: BotBrain): boolean {
  if (b.door < 0) return false;
  const d = ctx.world.get(b.door) as DoorEntity | undefined;
  // Gone, shut by someone else, or shutting: nothing left to do.
  if (!d || d.kind !== DOOR.id || !d.open) {
    b.door = -1;
    return false;
  }
  const dist = smath.hypot(d.x - s.x, d.y - s.y);
  if (dist > DOORS_NAV.forget || b.mode !== "patrol") {
    if (dist > DOORS_NAV.forget) b.door = -1;
    return false;
  }
  if (dist < DOORS_NAV.behind || d.swing < 1 || interactable(ctx, s) !== d) return false;
  b.door = -1;
  return true;
}
