/**
 * A guard and the lamps (docs/plan M14: "a lamp found dark is suspicious"; the level's first run: a blackout must be
 * a blackout, not a lure that empties every post).
 *
 * - **What it knows** (`learn`, a few times a second: `GuardMind.dark`): the lamps it has seen dark — it stands where
 *   one's light would fall on it, or the floor under one is in its field of view and on its screen with a clear line
 *   (the perception service's `canSeePoint`) —, with each of those the others that went out with it (the rest of its
 *   switch's lamps; every lamp, when it is the fuse), and those a fellow guard knows dark (they talk). One that burns
 *   again it forgets.
 * - **While a lamp of its beat is dark** (`darkened`; its beat: sim/guards/beat.ts) it is warier — its torch on
 *   whatever the night asks, and quicker to notice (its difficulty's `lampWary`) — and keeps its route.
 * - **Who puts it back** (`lampFound`): once a lamp of its beat has been dark for its difficulty's `lampWait` to its
 *   knowledge (`GuardMind.darkAt`), `lampHands` of the guards go: of those who walk a route and know a lamp of their
 *   own beat dark by it, the nearest to the switch that puts it back (`switchFor`: the lamp's own, or the fuse box).
 *   A guard that is not free — hunting, cuffing, looking into something — is passed over for the next nearest; one
 *   that keeps a post never leaves it for a lamp; one that found no way to the switch leaves it to the others
 *   (`GuardMind.left`). The one that goes says so (a suspicion: ALERT_WHY.Dark), throws the switch — a fuse box takes
 *   its held E — and goes back.
 *
 * By day, or under a moon that shows everything (the dark rule off: sim/dark-sight.ts), a lamp is nothing to a guard.
 *
 * Nothing here is known to a guard that none of them perceived: the state is asked only whether a lamp one of them
 * has seen dark still is, and which switch put it out.
 */
import * as smath from "../../core/smath";
import { SWITCHES } from "../content";
import type { SimContext } from "../context";
import { darkSightRange } from "../dark-sight";
import { LAMP, lampLit, lampsOn, mapLamps } from "../lamps/lamps";
import { SWITCH, switchOn } from "../lamps/switch";
import type { SwitchEntity } from "../lamps/types";
import { canSeePoint } from "../perception/sight";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { ALERT_WHY } from "./alert";
import { lampLights, walked } from "./beat";
import { facing } from "./eyes";
import type { Finding } from "./house";
import { know, unknow } from "./mind";
import { routeStops } from "./route";
import { TASK, type GuardDef, type GuardMind } from "./types";
import type { Known, KnownSoldier } from "../known";

const NONE: readonly number[] = [];

/**
 * The switch that puts lamp `i` back: one on its circuit that is off by its own bit (its lamps' switch, or their
 * power) while that bit keeps the lamp dark — the nearest to `s`, the first made on a tie; never one of `left` (those
 * it found no way to). Null: none does.
 */
export function switchFor(ctx: SimContext, s: Readonly<KnownSoldier>, i: number, left: readonly number[] = NONE): SwitchEntity | null {
  const bits = ctx.state.lamps[i] ?? 0;
  let best: SwitchEntity | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const e of ctx.world.all(SWITCH)) {
    const bit = SWITCHES.get(e.def).drives === "power" ? LAMP.Cut : LAMP.Off;
    if ((bits & bit) === 0 || left.includes(e.id) || switchOn(ctx, e) || !lampsOn(ctx.map, e.circuit).includes(i)) continue;
    const d = smath.hypot(e.x - s.x, e.y - s.y);
    if (d < bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

/** A fellow guard of `s` (alive, thinking) knows lamp `i` dark. */
function told(ctx: SimContext, s: Readonly<KnownSoldier>, i: number): boolean {
  for (const o of ctx.state.soldiers) if (o.id !== s.id && o.alive && o.bot?.guard?.dark.includes(i) && friendly(ctx.state, s, o)) return true;
  return false;
}

/** Lamp `i` is dark, guard `g` knows now — and with it the lamps that went out with it: all those of a switch that is off and works it. */
function outWith(ctx: SimContext, g: GuardMind, i: number): void {
  know(g.dark, i);
  for (const e of ctx.world.all(SWITCH)) {
    const works = lampsOn(ctx.map, e.circuit);
    if (!works.includes(i) || switchOn(ctx, e)) continue;
    for (const j of works) know(g.dark, j);
  }
}

/**
 * What guard `s` knows of the lamps, brought up to now: a dark one a fellow knows, whose light would fall on it
 * where it stands, or that it sees, it knows dark — with those that went out with it; one that burns again it
 * forgets — and with it the switch it found no way to, once that is on again. It keeps since when a lamp of its beat
 * has been dark (`GuardMind.darkAt`).
 */
export function learn(ctx: SimContext, s: Soldier, g: GuardMind, def: GuardDef): void {
  if (darkSightRange(ctx.state.rules) === Number.POSITIVE_INFINITY) {
    // No night to speak of: the lamps are nothing to it.
    g.dark.length = 0;
    g.darkAt = -1;
    return;
  }
  const lamps = mapLamps(ctx.map);
  for (let i = 0; i < lamps.length; i++) {
    if (lampLit(ctx.state, i)) {
      unknow(g.dark, i);
      continue;
    }
    if (g.dark.includes(i)) continue;
    const l = lamps[i]!;
    if (told(ctx, s, i) || lampLights(ctx.map, l, s.x, s.y) || (facing(s, def, l.x, l.y) && canSeePoint(ctx, s, l.x, l.y, 0))) outWith(ctx, g, i);
  }
  if (!darkened(g)) g.darkAt = -1;
  else if (g.darkAt < 0) g.darkAt = ctx.state.time;
  for (let k = g.left.length - 1; k >= 0; k--) {
    const e = ctx.world.get(g.left[k]!);
    if (!e || e.kind !== SWITCH.id || switchOn(ctx, e as SwitchEntity)) g.left.splice(k, 1);
  }
}

/** A lamp of its beat is dark, to its knowledge: it is warier, its torch on (see the file's comment). */
export function darkened(g: Readonly<GuardMind>): boolean {
  for (const i of g.dark) if (g.beat.includes(i)) return true;
  return false;
}

/** A guard with mind `m` keeps a post: it has no route to walk, and never leaves for a lamp. */
const keepsPost = (ctx: SimContext, m: Readonly<GuardMind>): boolean => !walked(routeStops(ctx.map, m.route, m.postX, m.postY));

/** A lamp that switch `e` works is dark on the beat of the guard with mind `m`, to its knowledge. */
function onBeat(ctx: SimContext, m: Readonly<GuardMind>, e: Readonly<Known<SwitchEntity>>): boolean {
  const works = lampsOn(ctx.map, e.circuit);
  for (const i of m.dark) if (m.beat.includes(i) && works.includes(i)) return true;
  return false;
}

/** The guard with mind `m` is on its way to a switch that works lamp `i`. */
function seeingTo(ctx: SimContext, m: Readonly<GuardMind>, i: number): boolean {
  const e = m.thing >= 0 ? ctx.world.get(m.thing) : undefined;
  return e?.kind === SWITCH.id && lampsOn(ctx.map, (e as SwitchEntity).circuit).includes(i);
}

/**
 * Is it guard `s`'s to go to switch `fix` for lamp `i` now? Yes while fewer than its difficulty's `lampHands` are
 * before it: the fellows already on their way to a switch for that lamp, and the free ones nearer `fix` than it is
 * (calm, walking a route they know the dark falls on, with a way to it; on a tie, the one made first).
 */
function mine(ctx: SimContext, s: Readonly<KnownSoldier>, def: GuardDef, fix: Readonly<Known<SwitchEntity>>, i: number): boolean {
  const own = smath.hypot(fix.x - s.x, fix.y - s.y);
  let before = 0;
  for (const o of ctx.state.soldiers) {
    const m = o.bot?.guard;
    if (!m || o.id === s.id || !o.alive || !friendly(ctx.state, s, o)) continue;
    if (seeingTo(ctx, m, i)) before++;
    else if (m.task === TASK.Patrol && !m.left.includes(fix.id) && !keepsPost(ctx, m) && onBeat(ctx, m, fix)) {
      const d = smath.hypot(fix.x - o.x, fix.y - o.y);
      if (d < own || (d === own && o.id < s.id)) before++;
    }
    if (before >= def.lampHands) return false;
  }
  return before < def.lampHands;
}

/**
 * The lamp calm guard `s` goes to put back now (null: none, or not its to do): the nearest dark one of its beat that
 * a switch puts back and that is its to see to (`mine`) — once its beat has been dark long enough, and never if it
 * keeps a post. (The wait is everyone's, the guard that happens to stand by the switch too: a blackout lasts.)
 */
export function lampFound(ctx: SimContext, s: Soldier, g: GuardMind, def: GuardDef): Finding | null {
  if (g.darkAt < 0 || ctx.state.time - g.darkAt < def.lampWait || keepsPost(ctx, g)) return null;
  const lamps = mapLamps(ctx.map);
  let lamp = -1;
  let thing = -1;
  let least = Number.POSITIVE_INFINITY;
  for (const i of g.dark) {
    if (!g.beat.includes(i)) continue;
    const l = lamps[i]!;
    const d = smath.hypot(l.x - s.x, l.y - s.y);
    if (d >= least) continue;
    const fix = switchFor(ctx, s, i, g.left);
    if (!fix || !mine(ctx, s, def, fix, i)) continue;
    lamp = i;
    thing = fix.id;
    least = d;
  }
  if (lamp < 0) return null;
  const l = lamps[lamp]!;
  return { x: l.x, y: l.y, why: ALERT_WHY.Dark, thing, quiet: false };
}

/** Guard with mind `g` found no way to switch `e`: it leaves it to the others while it stays off. */
export function leaveSwitch(g: GuardMind, e: Readonly<Known<SwitchEntity>>): void {
  know(g.left, e.id);
}
