/**
 * A guard's mind as it begins, and the ways its alert changes (docs/plan M14: "suspicion … he walks over, sweeps his
 * light, then goes back"; "a clear sight raises the alarm"):
 *
 * - **Suspicious** (`suspect`): something it perceived — a glimpse, a noise, a lamp gone dark, a door found open —
 *   becomes the place it looks into. It reports it (sim/heist/alarm.ts `reportSuspicion`: the mode keeps the last
 *   few, the HUD and the other guards may read them) and says so (`alert`). A guard that is hunting takes a noise as
 *   a new lead instead, and never steps down for it; one that keeps its route through an alarm goes and looks, and
 *   stays alarmed.
 * - **An errand** (`errand`): a thing to see to that is nothing to wonder at (a door it left open itself): it goes,
 *   as calm as it was.
 * - **Calm again** (`calm`): it found nothing, or what it saw to is done: back to its route — alarmed still while an
 *   alarm is on.
 * - **Alarmed**: the brain's own (sim/guards/brain.ts).
 *
 * The mind is plain data in the brain (`BotBrain.guard`); what a guard does about it is sim/guards/brain.ts.
 */
import * as smath from "../../core/smath";
import { DEFAULT_DIFFICULTY, difficultyOf } from "../bot-difficulty";
import type { BotBrain } from "../bot-brain";
import { setGoal } from "../bot-nav";
import { GUARDS } from "../content";
import type { SimContext } from "../context";
import { DOOR, isShut } from "../doors/door";
import { reportSuspicion } from "../heist/alarm";
import type { SimRules, Soldier } from "../state";
import { ALERT, ALERT_WHY, setAlert, type AlertWhy } from "./alert";
import { beatLamps } from "./beat";
import { postAt, routeOf, routeStops } from "./route";
import { TASK, type GuardDef, type GuardMind } from "./types";
import type { KnownSoldier } from "../known";

export const MIND = {
  /** A new suspicion this far (m) from the one it is looking into is reported anew — and no sooner than `every` s after the last. */
  relook: 3,
  every: 1,
} as const;

/** How well guard `s` does its job: its difficulty's definition (GUARDS; one the table lacks: Normal's). */
export function guardDef(rules: Pick<SimRules, "botDifficulty" | "teamBotDifficulty">, s: Pick<KnownSoldier, "team">): GuardDef {
  return GUARDS.find(difficultyOf(rules, s).id) ?? GUARDS.get(DEFAULT_DIFFICULTY);
}

/**
 * The mind of a guard that begins to think where it stands: that is its post (the map's `guard-post` there names its
 * route), it is calm, and it knows the house as it is — every door that is shut now it believes shut, and the lamps
 * that light its way are its beat (sim/guards/beat.ts).
 */
export function createGuardMind(ctx: SimContext, s: Soldier): GuardMind {
  const shut: number[] = [];
  for (const d of ctx.world.all(DOOR)) if (isShut(d)) shut.push(d.id);
  const route = routeOf(postAt(ctx.map, s.x, s.y));
  return {
    task: TASK.Patrol,
    postX: s.x,
    postY: s.y,
    postAim: s.aim,
    route,
    beat: beatLamps(ctx, s, routeStops(ctx.map, route, s.x, s.y), s.x, s.y),
    stop: 0,
    way: 1,
    waiting: false,
    wait: 0,
    x: s.x,
    y: s.y,
    why: "",
    since: -1,
    thing: -1,
    pause: 0,
    linger: 0,
    reported: -1,
    thief: -1,
    clearAt: -1,
    alarmNo: 0,
    responds: false,
    reached: false,
    searched: [],
    spot: -1,
    made: 0,
    aimed: 0,
    shut,
    dark: [],
    darkAt: -1,
    left: [],
    ajar: [],
    doorTime: 0,
    heardAt: -1,
    out: false,
  };
}

/** `id` goes into a sorted list of ids (nothing if it is there). */
export function know(list: number[], id: number): void {
  let i = 0;
  while (i < list.length && list[i]! < id) i++;
  if (list[i] !== id) list.splice(i, 0, id);
}

/** `id` goes out of a list of ids (nothing if it is not there). */
export function unknow(list: number[], id: number): void {
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
}

/**
 * Guard `s` noticed something at (x, y) — `why`; `target` the thief half seen (-1: none), `thing` what there is to
 * see to there (a switch, a door: an entity id; -1: nothing). Calm or looking into something else, it turns
 * suspicious of this; hunting, a sound is a new place to hunt from and anything else is nothing new.
 */
export function suspect(ctx: SimContext, s: Soldier, g: GuardMind, def: GuardDef, x: number, y: number, why: AlertWhy, target = -1, thing = -1): void {
  const now = ctx.state.time;
  if (g.task === TASK.Hunt || g.task === TASK.Arrest) {
    if (why !== ALERT_WHY.Noise || g.task === TASK.Arrest) return;
    lead(g, x, y, now);
    return;
  }
  // (On an errand it was calm: this is the first it wonders at.)
  const fresh = g.task !== TASK.Look || g.why === "";
  const anew = fresh || why !== g.why || smath.hypot(x - g.x, y - g.y) > MIND.relook;
  g.task = TASK.Look;
  g.x = x;
  g.y = y;
  g.why = why;
  g.since = now;
  g.thing = thing;
  if (fresh) g.pause = def.pause;
  if (anew) g.linger = 0;
  if (fresh || (anew && now - g.reported >= MIND.every)) {
    g.reported = now;
    reportSuspicion(ctx, s.id, x, y, why);
  }
  // (Keeping its route through an alarm, it stays alarmed while it looks.)
  if (s.alert !== ALERT.Alarmed) setAlert(ctx, s, ALERT.Suspicious, x, y, why, target);
}

/**
 * Guard `s`, calm, has `thing` at (x, y) to see to that is nothing to wonder at (a door it left open itself): it
 * goes there and sees to it — no suspicion reported, its alert as it was.
 */
export function errand(ctx: SimContext, g: GuardMind, x: number, y: number, thing: number): void {
  g.task = TASK.Look;
  g.x = x;
  g.y = y;
  g.why = "";
  g.since = ctx.state.time;
  g.thing = thing;
  g.pause = 0;
  g.linger = 0;
}

/** A new place to hunt from, known since `at`: it runs there and searches afresh. */
export function lead(g: GuardMind, x: number, y: number, at: number): void {
  g.x = x;
  g.y = y;
  g.since = at;
  g.reached = false;
  g.searched.length = 0;
  g.spot = -1;
  g.linger = 0;
}

/**
 * Guard `s` has done with what it was looking into: back to its post or its route (its path is planned afresh), calm
 * again — or, while an alarm it has made up its mind about is on, alarmed as before.
 */
export function calm(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind): void {
  g.task = TASK.Patrol;
  g.thing = -1;
  g.pause = 0;
  g.linger = 0;
  g.waiting = false;
  setGoal(b, -1, -1);
  if (g.alarmNo === 0) setAlert(ctx, s, ALERT.Calm, s.x, s.y, ALERT_WHY.Clear);
}
