/**
 * A guard and the house it guards (docs/plan M14: "guards close doors behind them and treat a door found open, like
 * a lamp found dark, as suspicious"): its doors, and what it sees to. (Its lamps: sim/guards/lamps.ts.)
 *
 * - **What it knows**: the doors it believes shut (`GuardMind.shut`: those shut as it began, those it has seen shut
 *   or shut itself since).
 * - **What it finds** (`inspect`, a few times a second): calm, a door it believes shut standing open — not the one it
 *   opened itself, nor one a fellow guard did (that one is his). Only what it sees: the doorway in its field of view
 *   and on its screen with a clear line (the perception service's `canSeePoint`). What a fellow guard is already
 *   seeing to (`seenTo`) it leaves to him. It goes on believing the door shut until it has shut it, or given it up
 *   (`giveUpOn`): called away meanwhile, it finds it again. Then a door it left open itself in a hurry
 *   (`GuardMind.ajar`): its to go back and shut, nothing to wonder at (a quiet finding). Then its lamps.
 * - **What it does there** (`tend`): throws the switch (a fuse box: E held), shuts the door.
 * - **Behind it** (`doorBehind`): through a door it opened — or, calm, any door it finds open on its way — and clear
 *   of it, it turns and shuts it — unless it is in a hurry (an alarm: it remembers it left it), or something keeps the
 *   doorway (it gives up after HOUSE.patience s).
 *
 * Nothing here reads what a guard could not perceive: the state is asked only whether a thing it sees is as it knew it.
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import { doorAhead, DOORS_NAV } from "../bot-doors";
import { BUTTON, hasButton } from "../command";
import type { SimContext } from "../context";
import { DOOR, DOOR_REACH, doorAt, isShut, occupied } from "../doors/door";
import type { DoorEntity } from "../doors/types";
import { SWITCH, switchOn } from "../lamps/switch";
import type { SwitchEntity } from "../lamps/types";
import { canSeePoint } from "../perception/sight";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import type { Entity } from "../world/entity";
import { HOLD, interactable } from "../world/interact";
import { ALERT_WHY, type AlertWhy } from "./alert";
import { facing } from "./eyes";
import { lampFound, learn, leaveSwitch } from "./lamps";
import { know, unknow } from "./mind";
import { TASK, type GuardDef, type GuardMind } from "./types";
import type { Known, KnownSoldier } from "../known";

export const HOUSE = {
  /** It looks the house over every this many ticks (each guard on its own tick). */
  every: 8,
  /** How far it makes out a doorway (m), and the height it is judged at (m). */
  door: 10,
  doorZ: 1,
  /** It stands this far in front of a switch (m), and this far from a door's middle, to see to it. */
  atSwitch: 0.7,
  atDoor: 1.2,
  /** Seconds it tries to shut the door behind it before it lets it be. */
  patience: 3,
  /** It shuts the door behind it once it has turned to within this of it (rad). */
  turned: 1.1,
} as const;

/**
 * Something in the house that is not as it should be: where, what, and the thing to see to (-1: nothing). `quiet`:
 * nothing to wonder at (a door it left open itself) — it goes and sees to it, calm.
 */
export interface Finding {
  readonly x: number;
  readonly y: number;
  readonly why: AlertWhy;
  readonly thing: number;
  readonly quiet: boolean;
}

/** The point of door `d`'s tile nearest guard `s`: its near face (open, the doorway's edge). */
function faceOf(d: Readonly<Known<DoorEntity>>, s: Readonly<KnownSoldier>, out: { x: number; y: number }): void {
  out.x = Math.min(d.tx + 1, Math.max(d.tx, s.x));
  out.y = Math.min(d.ty + 1, Math.max(d.ty, s.y));
  const dx = s.x - out.x;
  const dy = s.y - out.y;
  const len = smath.hypot(dx, dy);
  if (len > 1e-6) {
    out.x += (dx / len) * 0.05;
    out.y += (dy / len) * 0.05;
  }
}

const face = { x: 0, y: 0 };

/** Guard `s` sees door `d` — its near face: near enough, in its field of view, on its screen, the line clear. */
function seesDoor(ctx: SimContext, s: Soldier, d: Readonly<Known<DoorEntity>>, def: GuardDef): boolean {
  if (smath.hypot(d.x - s.x, d.y - s.y) > HOUSE.door || !facing(s, def, d.x, d.y)) return false;
  faceOf(d, s, face);
  return canSeePoint(ctx, s, face.x, face.y, HOUSE.doorZ);
}

/** A fellow guard of `s` (alive, thinking) is already seeing to thing `id` (a switch, a door). */
function seenTo(ctx: SimContext, s: Readonly<KnownSoldier>, id: number): boolean {
  for (const o of ctx.state.soldiers) if (o.id !== s.id && o.alive && o.bot?.guard?.thing === id && friendly(ctx.state, s, o)) return true;
  return false;
}

/**
 * A door it believes shut that it sees open: one a fellow guard opened is his (it believes it open from now); any
 * other is found — and believed shut until it has shut it, or given it up. A shut one it sees, it learns.
 */
function doorFound(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef): Finding | null {
  for (const d of ctx.world.all(DOOR)) {
    if (d.id === b.door) continue;
    const known = g.shut.includes(d.id);
    if (isShut(d)) {
      if (!known && seesDoor(ctx, s, d, def)) know(g.shut, d.id);
      continue;
    }
    if (!known || !d.open || seenTo(ctx, s, d.id) || !seesDoor(ctx, s, d, def)) continue;
    const by = ctx.world.soldier(d.by);
    if (by && friendly(ctx.state, s, by)) {
      unknow(g.shut, d.id);
      continue;
    }
    return { x: d.x, y: d.y, why: ALERT_WHY.Door, thing: d.id, quiet: false };
  }
  return null;
}

/**
 * The nearest door it left open in a hurry that still stands open (and no fellow is seeing to): its to go back and
 * shut, now that it is calm. One shut meanwhile, or gone, it forgets.
 */
function ajarFound(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind): Finding | null {
  let best: DoorEntity | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (let k = g.ajar.length - 1; k >= 0; k--) {
    const d = ctx.world.get(g.ajar[k]!) as DoorEntity | undefined;
    if (!d || d.kind !== DOOR.id || !d.open) {
      g.ajar.splice(k, 1);
      continue;
    }
    if (d.id === b.door || seenTo(ctx, s, d.id)) continue;
    const dist = smath.hypot(d.x - s.x, d.y - s.y);
    if (dist < least) {
      best = d;
      least = dist;
    }
  }
  return best ? { x: best.x, y: best.y, why: ALERT_WHY.Door, thing: best.id, quiet: true } : null;
}

/**
 * Guard `s` looks the house over (on its own tick; null: not its tick, or nothing): what it knows of the lamps is
 * brought up to now whatever it is doing; calm, it finds what is not as it should be — a door, then a lamp.
 */
export function inspect(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef): Finding | null {
  if ((ctx.state.tick + s.id * 3) % HOUSE.every !== 0) return null;
  learn(ctx, s, g, def);
  if (g.task !== TASK.Patrol) return null;
  return doorFound(ctx, s, b, g, def) ?? ajarFound(ctx, s, b, g) ?? lampFound(ctx, s, g, def);
}

/** It gives `e` up (it found no way to it, or its time ran out): a switch it leaves to the others, a door it lets be — open, as far as it knows. */
export function giveUpOn(g: GuardMind, e: Readonly<Entity>): void {
  if (e.kind === SWITCH.id) leaveSwitch(g, e as SwitchEntity);
  if (e.kind !== DOOR.id) return;
  unknow(g.shut, e.id);
  unknow(g.ajar, e.id);
}

/** Where guard `s` stands to see to `e`: in front of a switch; a door's near side (the other one when that is no floor). */
export function standAt(ctx: SimContext, s: Readonly<KnownSoldier>, e: Readonly<Entity>, out: { x: number; y: number }): void {
  const ux = smath.cos(e.angle);
  const uy = smath.sin(e.angle);
  if (e.kind !== DOOR.id) {
    out.x = e.x + ux * HOUSE.atSwitch;
    out.y = e.y + uy * HOUSE.atSwitch;
    return;
  }
  const side = (s.x - e.x) * ux + (s.y - e.y) * uy >= 0 ? 1 : -1;
  const near = ctx.map.isWalkable(Math.floor(e.x + ux * side * HOUSE.atDoor), Math.floor(e.y + uy * side * HOUSE.atDoor)) ? side : -side;
  out.x = e.x + ux * near * HOUSE.atDoor;
  out.y = e.y + uy * near * HOUSE.atDoor;
}

/**
 * What E would do for guard `s` now: held on while a channel of its own runs; else a press when it was up last tick —
 * once it stands (a held E stops short at a walk: sim/world/interact.ts HOLD).
 */
function useButton(s: Readonly<Pick<Soldier, "busy" | "buttons" | "vx" | "vy">>): number {
  if (s.busy !== null) return BUTTON.Use;
  return !hasButton(s.buttons, BUTTON.Use) && smath.hypot(s.vx, s.vy) <= HOLD.speed ? BUTTON.Use : 0;
}

/**
 * Guard `s`, standing by `e`, sees to it: the buttons for this tick, or -1 when there is nothing (more) to do — the
 * switch's lamps burn again, the door is shut or shutting (it believes it shut from now), or the thing is gone.
 */
export function tend(ctx: SimContext, s: Soldier, g: GuardMind, e: Readonly<Entity> | undefined): number {
  if (!e) return -1;
  if (e.kind === SWITCH.id) {
    if (switchOn(ctx, e as SwitchEntity)) return -1;
    return s.busy !== null || interactable(ctx, s) === e ? useButton(s) : 0;
  }
  if (e.kind !== DOOR.id) return -1;
  const d = e as DoorEntity;
  if (!d.open) {
    know(g.shut, d.id);
    unknow(g.ajar, d.id);
    return -1;
  }
  return d.swing >= 1 && !occupied(ctx, d) && interactable(ctx, s) === d ? useButton(s) : 0;
}

/** What the doors on a guard's way ask of it this tick: nothing, a press, or to hold its ground by the one behind it. */
export interface DoorStep {
  /** It leaves its way for the door: it moves along (mx, my) — nowhere, or back to within reach — and turns to `aim`. */
  hold: boolean;
  mx: number;
  my: number;
  aim: number;
  buttons: number;
}

const NO_STEP: DoorStep = { hold: false, mx: 0, my: 0, aim: 0, buttons: 0 };
const step: DoorStep = { hold: false, mx: 0, my: 0, aim: 0, buttons: 0 };
/** `GuardMind.doorTime` while it has not yet been in the doorway of the door it opened. */
const NOT_THROUGH = -1;

/**
 * Guard `s` moving along (mx, my) and the doors on its way: a shut one ahead that it can open, E (it is `b.door`
 * from then, and no longer believed shut); the one it opened, once it has been through its doorway and is clear of
 * it (or has walked away from it instead), shut behind it — it stands, turns to it and presses E, a step back first
 * if it is out of reach. `hurry` (an alarm): it leaves it open.
 */
export function doorBehind(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, mx: number, my: number, hurry: boolean): DoorStep {
  if (ctx.world.all(DOOR).length === 0) return NO_STEP;
  const fresh = !hasButton(s.buttons, BUTTON.Use);
  const ahead = doorAhead(ctx, s, mx, my);
  if (ahead) {
    if (!fresh) return NO_STEP;
    b.door = ahead.id;
    g.doorTime = NOT_THROUGH;
    unknow(g.shut, ahead.id);
    unknow(g.ajar, ahead.id);
    step.hold = false;
    step.buttons = BUTTON.Use;
    return step;
  }
  if (b.door < 0) {
    // Calm, in the doorway of a door that stands open (whoever opened it): its to shut behind it, like its own.
    const under = hurry ? null : doorAt(ctx, Math.floor(s.x), Math.floor(s.y));
    if (under?.open) {
      b.door = under.id;
      g.doorTime = 0;
    }
    return NO_STEP;
  }
  const d = ctx.world.get(b.door) as DoorEntity | undefined;
  if (!d || d.kind !== DOOR.id || !d.open || hurry) {
    // Gone, shut again (by it, or by someone else: it believes it shut), or left open in a hurry (it remembers).
    if (d && d.kind === DOOR.id) {
      know(d.open ? g.ajar : g.shut, d.id);
      if (!d.open) unknow(g.ajar, d.id);
    }
    b.door = -1;
    return NO_STEP;
  }
  const dx = d.x - s.x;
  const dy = d.y - s.y;
  const dist = smath.hypot(dx, dy);
  if (dist < DOORS_NAV.behind) {
    // In its doorway: on its way through.
    g.doorTime = 0;
    return NO_STEP;
  }
  // Not through yet, and still at its threshold: it goes on.
  if (g.doorTime === NOT_THROUGH && dist <= DOOR_REACH) return NO_STEP;
  g.doorTime = Math.max(0, g.doorTime) + TICK_DT;
  if (g.doorTime > HOUSE.patience) {
    b.door = -1;
    return NO_STEP;
  }
  step.hold = true;
  step.aim = smath.atan2(dy, dx);
  // Out of reach (it overshot, or walked off): a step back toward it.
  const back = dist > DOOR_REACH - 0.15;
  step.mx = back ? dx / dist : 0;
  step.my = back ? dy / dist : 0;
  const turned = Math.abs(angleDiff(s.aim, step.aim)) <= HOUSE.turned;
  // (Never while a body stands in it: the door would only swing back.)
  step.buttons = turned && fresh && d.swing >= 1 && !occupied(ctx, d) && interactable(ctx, s) === d ? BUTTON.Use : 0;
  return step;
}
