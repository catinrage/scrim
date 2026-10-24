/**
 * The guard brain (docs/plan M14: "the guards"; BRAINS "guard", sim/brains.ts): a bot that keeps a place instead of
 * fighting for one. Each tick, from the state as the last tick left it and through the same perception as everyone
 * (sim/perception/), a guard:
 *
 * 1. **watches** (sim/guards/eyes.ts): a thief in its view fills its meter (`Soldier.notice`), faster the more
 *    exposed, the nearer and the more in the middle of its view; nobody in view drains it. Past its difficulty's
 *    mark it is a **glimpse** — suspicious —; full, a **clear sight**: it reports it (sim/heist/alarm.ts
 *    `reportSight`: the alarm), and remembers it (sim/bot-memory.ts);
 * 2. **answers the alarm** (the mode's: a heist's, while its clock runs; where no mode keeps one, its own for
 *    BRAIN.hunt s after its last clear sight): as many guards as its difficulty says — the nearest, and whoever sees
 *    the thief — run to where it was last seen and search from there (sim/guards/search.ts); the rest keep their
 *    routes, alarmed. When it runs out they are calm again, and wary: quicker to notice, their routes the other way
 *    round;
 * 3. **listens**: a sound its ears took in (the hearing service, through sim/bot-senses.ts into its memory) is a
 *    place to go and look at — never a target; hunting, a new place to hunt from;
 * 4. **looks the house over** (sim/guards/house.ts, lamps.ts), calm: a door it believes shut found open, one it left
 *    open in a hurry, a lamp of its beat gone dark that is its to put back. While one is dark it is warier;
 * 5. **does its task** (sim/guards/tasks.ts, arrest.ts): patrol, look, hunt, or the arrest of a thief it clearly sees
 *    this tick — the only thing its taser and its cuffs are ever for;
 * 6. **finds its fellows out cold** (sim/guards/bodies.ts: a thief's sap) and raises the alarm where they lie — and,
 *    out cold itself, does nothing until it comes to, when it raises the alarm itself.
 *
 * Its command is built as the soldier brain's is: round what is in its way (sim/bot-traffic.ts), out of what would
 * hurt it (sim/bot-hazards.ts), turning at its difficulty's rate; it walks unless it is alarmed, carries its light
 * as the night asks (and whenever a lamp of its beat is dark), opens the doors on its way and shuts them behind it
 * (unless it runs).
 *
 * Its mind is `BotBrain.guard` (sim/guards/types.ts): plain state. Nothing random is drawn.
 */
import { angleDiff, wrapAngle } from "../../core/math";
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import { steerClear } from "../bot-hazards";
import { lastHeard, lastSeen, see } from "../bot-memory";
import { setGoal } from "../bot-nav";
import { unstick } from "../bot-traffic";
import { BUTTON, hasButton, idleCommand, type Command } from "../command";
import type { SimContext } from "../context";
import { statusMod } from "../damage/status";
import { reportSight } from "../heist/alarm";
import { alarmOn, heistOf } from "../heist/state";
import { HEIST_PHASE } from "../heist/types";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { ALERT, ALERT_WHY, setAlert, type AlertWhy } from "./alert";
import { arrest, inHand, kitOf } from "./arrest";
import { findBodies, outCold } from "./bodies";
import { watch } from "./eyes";
import { doorBehind, inspect } from "./house";
import { darkened } from "./lamps";
import { calm, createGuardMind, errand, guardDef, lead, suspect } from "./mind";
import { answers, NO_SPOT } from "./search";
import { giveUp, hunt, look, patrol, type Step } from "./tasks";
import { TASK, type GuardDef, type GuardMind } from "./types";
import type { KnownSoldier } from "../known";
import { wornLamp } from "../lamp";

export { GUARD_BRAIN_ID } from "./types";

export const BRAIN = {
  /** Where no mode keeps an alarm, a guard keeps its own: it hunts this long (s) after its last clear sight. */
  hunt: 20,
  /** The thief seen this far (m) from where a guard last knew it: it runs there and searches afresh. */
  moved: 4,
} as const;

/** An alarm as a guard goes by it: which (a count; 0 is none), where the thief was last seen, when, and which thief. */
interface Alarm {
  no: number;
  x: number;
  y: number;
  at: number;
  thief: number;
}

const alarm: Alarm = { no: 0, x: 0, y: 0, at: 0, thief: -1 };

/**
 * The alarm guard `g` goes by now, or null: the mode's (a heist's, while its clock runs: the place of its last clear
 * sight) — or, where no mode keeps one, its own, for BRAIN.hunt s after its last clear sight. (One record: read at once.)
 */
function alarmOf(ctx: SimContext, b: BotBrain, g: GuardMind): Alarm | null {
  const st = heistOf(ctx.state);
  if (st) {
    if (!alarmOn(st) || st.seenAt < 0) return null;
    alarm.no = st.alarms;
    alarm.x = st.seenX;
    alarm.y = st.seenY;
    alarm.at = st.seenAt;
    alarm.thief = st.seenId;
    return alarm;
  }
  const seen = lastSeen(b.memory);
  if (!seen || g.clearAt < 0 || ctx.state.time - g.clearAt > BRAIN.hunt) return null;
  alarm.no = 1;
  alarm.x = seen.x;
  alarm.y = seen.y;
  alarm.at = seen.at;
  alarm.thief = seen.id;
  return alarm;
}

/** An alarm has run out and left the guards wary: the mode's caution — or, where no mode says, the guard's own (its route turned round). */
function wary(ctx: SimContext, g: GuardMind): boolean {
  const st = heistOf(ctx.state);
  return st ? st.phase === HEIST_PHASE.Caution : g.way < 0;
}

/** A clear sight of thief `t`: into its memory, and reported — the alarm is raised, or its clock starts again. */
function sighted(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, t: Readonly<KnownSoldier>): void {
  const now = ctx.state.time;
  g.clearAt = now;
  see(b.memory, t.id, t.x, t.y, now);
  reportSight(ctx, s.id, t.id);
}

/** It takes up the hunt from where the alarm says the thief was last seen. */
function begin(b: BotBrain, g: GuardMind, on: Alarm): void {
  g.thing = -1;
  g.pause = 0;
  g.aimed = 0;
  lead(g, on.x, on.y, on.at);
  setGoal(b, -1, -1);
}

/** The alarm has run out: calm again (suspicious still, of what it is looking into), and wary from now on — its route the other way round. */
function standDown(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind): void {
  g.alarmNo = 0;
  g.responds = false;
  g.way = -1;
  g.aimed = 0;
  g.spot = NO_SPOT;
  if (g.task === TASK.Hunt || g.task === TASK.Arrest) calm(ctx, s, b, g);
  else if (s.alert !== ALERT.Alarmed) return;
  else if (g.task === TASK.Look && g.why !== "") setAlert(ctx, s, ALERT.Suspicious, g.x, g.y, g.why as AlertWhy);
  else setAlert(ctx, s, ALERT.Calm, s.x, s.y, ALERT_WHY.Clear);
}

/**
 * Guard `s` and the alarm (`on`; null: none): a new one, it makes up its mind whether it is one of those who answer
 * (the nearest, and whoever sees the thief: `seen`, in its clear sight this tick) and says it is alarmed; answering,
 * it arrests the thief it sees, or hunts from where the thief was last seen.
 */
function answer(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef, on: Alarm | null, seen: Readonly<KnownSoldier> | null): void {
  if (!on) {
    if (g.alarmNo !== 0) standDown(ctx, s, b, g);
    return;
  }
  if (g.alarmNo !== on.no) {
    g.alarmNo = on.no;
    g.responds = seen !== null || answers(ctx, s, on.x, on.y, def.responders);
    setAlert(ctx, s, ALERT.Alarmed, on.x, on.y, seen ? ALERT_WHY.Sight : ALERT_WHY.Alarm, on.thief);
    if (g.responds) begin(b, g, on);
  } else if (seen && !g.responds) {
    g.responds = true;
    begin(b, g, on);
  }
  if (!g.responds) {
    // It keeps its route, alarmed (once it has done with whatever it was looking into).
    if (g.task === TASK.Patrol) setAlert(ctx, s, ALERT.Alarmed, on.x, on.y, ALERT_WHY.Alarm, on.thief);
    return;
  }
  setAlert(ctx, s, ALERT.Alarmed, on.x, on.y, seen ? ALERT_WHY.Sight : ALERT_WHY.Alarm, on.thief);
  // (After it at once: what it was waiting out while it searched is nothing to the arrest.)
  if (seen && g.task !== TASK.Arrest) g.linger = 0;
  g.task = seen ? TASK.Arrest : TASK.Hunt;
  // Seen somewhere else since it last knew: there, and the search starts afresh.
  if (on.at > g.since && smath.hypot(on.x - g.x, on.y - g.y) > BRAIN.moved) lead(g, on.x, on.y, on.at);
}

/** A sound its ears took in since the last it answered: a place to look at (hunting: to hunt from). Answered once. */
function listen(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef): void {
  const h = lastHeard(b.memory);
  if (!h || h.at <= g.heardAt) return;
  g.heardAt = h.at;
  suspect(ctx, s, g, def, h.x, h.y, ALERT_WHY.Noise);
}

/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Readonly<Pick<Soldier, "buttons">>, bit: number): number => (hasButton(s.buttons, bit) ? 0 : bit);

/** Turn from one angle toward another by at most `max` radians. */
function turn(from: number, to: number, max: number): number {
  const d = angleDiff(from, to);
  return wrapAngle(Math.abs(d) <= max ? from + d : from + Math.sign(d) * max);
}

/** A step made a command: the doors on its way, what is in its way, its turn rate, its pace, its light, its taser in hand. */
function command(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef, step: Step): Command {
  const hurry = g.task === TASK.Hunt || g.task === TASK.Arrest;
  const door = doorBehind(ctx, s, b, g, step.mx, step.my, hurry);
  // By the door behind it, it leaves its way for a moment: it stands (or steps back), turned to it.
  const free = door.hold ? unstick(ctx, s, b, door.mx, door.my) : unstick(ctx, s, b, step.mx, step.my);
  const move = steerClear(ctx, s, b, free);
  const aim = turn(s.aim, door.hold ? door.aim : step.aim, def.turnRate * statusMod(s, "turn") * TICK_DT);
  let buttons = (door.hold ? 0 : step.buttons) | door.buttons;
  if (!step.run || door.hold) buttons |= BUTTON.Walk;
  // Its flashlight (when it has one: sim/lamp.ts): as the night asks, and whenever a lamp of its beat is dark.
  if (s.flashlight !== (ctx.state.rules.botFlashlights || darkened(g)) && wornLamp(s) !== null) buttons |= edge(s, BUTTON.Flashlight);
  return { moveX: move.x, moveY: move.y, aimAngle: aim, aimDist: step.aimDist, buttons, slot: -1, item: inHand(s) };
}

/** One tick of a guard's mind: its command (see the file's comment). */
export function guardThink(ctx: SimContext, s: Soldier, b: BotBrain): Command {
  if (s.seat >= 0) return idleCommand(s.aim);
  const g = (b.guard ??= createGuardMind(ctx, s));
  if (outCold(ctx, s, g)) return idleCommand(s.aim);
  const def = guardDef(ctx.state.rules, s);
  const held = kitOf(s).cuffs?.status ?? null;
  let on = alarmOf(ctx, b, g);
  const seen = watch(ctx, s, g, def, noticing(ctx, g, def, on !== null), held);
  const clear = seen !== null && s.notice >= 1;
  if (clear) sighted(ctx, s, b, g, seen);
  // A fellow found out cold (sim/guards/bodies.ts): the alarm, where he lies.
  if (clear || findBodies(ctx, s, def)) on = alarmOf(ctx, b, g);
  answer(ctx, s, b, g, def, on, clear ? seen : null);
  if (seen && s.notice >= def.mark && (g.task === TASK.Patrol || g.task === TASK.Look)) suspect(ctx, s, g, def, seen.x, seen.y, ALERT_WHY.Glimpse, seen.id);
  listen(ctx, s, b, g, def);
  // (What it finds, it finds calm: nothing while it looks into something else, or hunts.)
  const found = inspect(ctx, s, b, g, def);
  if (found?.quiet) errand(ctx, g, found.x, found.y, found.thing);
  else if (found) suspect(ctx, s, g, def, found.x, found.y, found.why, -1, found.thing);
  return command(ctx, s, b, g, def, stepOf(ctx, s, b, g, def, clear ? seen : null));
}

/** How many times as fast it notices now: an alarm on; else the most of what makes it wary — an alarm that ran out, a lamp of its beat gone dark. */
function noticing(ctx: SimContext, g: GuardMind, def: GuardDef, alarmed: boolean): number {
  if (alarmed) return def.alarmed;
  return Math.max(1, wary(ctx, g) ? def.wary : 1, darkened(g) ? def.lampWary : 1);
}

/** This tick's step, by its task. */
function stepOf(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef, seen: Readonly<KnownSoldier> | null): Step {
  if (g.task === TASK.Arrest && seen) return arrest(ctx, s, b, g, def, seen);
  if (g.task === TASK.Arrest || g.task === TASK.Hunt) {
    // (The thief out of its sight: the moment it had in its taser's reach is gone.)
    g.aimed = 0;
    return hunt(ctx, s, b, g, def);
  }
  if (g.task === TASK.Look) return look(ctx, s, b, g, def) ?? giveUp(ctx, s, b, g);
  return patrol(ctx, s, b, g);
}

/** The guard brain hears nothing at once: a sound is in its memory, and it answers it as it next thinks (`listen`). */
export function guardHeard(): void {}
