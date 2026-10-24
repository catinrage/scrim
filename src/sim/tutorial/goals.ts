/**
 * What finishes a lesson (sim/tutorial/types.ts `LessonGoal`), by its kind: GOALS, a code registry. Each is asked once
 * a tick, in the mode's phase, while its lesson is in hand: it counts what the player has done since the lesson began
 * into the course's state (`progress`, and `marks` for what is counted once), and says whether the goal is met. Every
 * goal reads the state as it stands — where the player is, what it carries, what lies down, what is in flight — so a
 * replay or a snapshot finishes a lesson exactly where the match did.
 *
 * `goalNeeds` is how much a goal asks for, as the step card prints it ("2 / 3", "3 / 4 m").
 */
import * as smath from "../../core/smath";
import { BUTTON } from "../command";
import type { SimContext } from "../context";
import { DUMMY, type DummyEntity } from "../dummies";
import { PROJECTILE } from "../projectiles/projectile";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import type { LessonGoal, TutorialState } from "./types";

/** A crouch counts once the body is this far down (`Soldier.crouch`: 0 standing … 1 down). */
export const CROUCHED = 0.95;
/** The player is this much further on in one tick (m) — more than any stride — only by a step through a portal. */
export const PORTAL_HOP = 1.5;
/** A walk's tick counts its way up to this (m): a respawn or a hop is no walk. */
const STRIDE_MOST = 0.25;

/** What a goal of kind `K` is. */
type GoalOf<K extends LessonGoal["kind"]> = Extract<LessonGoal, { kind: K }>;

/** A goal's check: counts into `st`, says whether `goal` is met for the player `me` (alive or not). */
type Check<K extends LessonGoal["kind"]> = (ctx: SimContext, st: TutorialState, me: Soldier, goal: GoalOf<K>) => boolean;

/** The way the player came this tick (m), while it was up then and now; 0 otherwise. */
const moved = (st: TutorialState, me: Soldier): number => (me.alive && st.lastUp > 0 ? smath.hypot(me.x - st.lastX, me.y - st.lastY) : 0);

/** Count `id` once among the goal's marks; the progress is how many it holds. */
function mark(st: TutorialState, id: number): void {
  if (st.marks.includes(id)) return;
  st.marks.push(id);
  st.progress = st.marks.length;
}

/** What `me` has used of `items` (indices into it): something of it in flight, or a blow of it on a target since the lesson began. */
function used(ctx: SimContext, st: TutorialState, me: Soldier, items: readonly string[]): number[] {
  const out: number[] = [];
  const add = (item: string): void => {
    const i = items.indexOf(item);
    if (i >= 0 && !out.includes(i)) out.push(i);
  };
  for (const p of ctx.world.all(PROJECTILE)) if (p.owner === me.id) add(p.item);
  // (What was struck before the lesson began is not its.)
  const since = st.stepTick;
  for (const d of ctx.world.all(DUMMY)) if (d.lastHit && d.lastHit.attackerId === me.id && d.lastHit.tick >= since) add(d.lastHit.source);
  for (const s of ctx.state.soldiers) if (s.id !== me.id && s.lastHit && s.lastHit.attackerId === me.id && s.lastHit.tick >= since) add(s.lastHit.source);
  return out;
}

/** Does `me` carry `item`? */
const carries = (me: Soldier, item: string): boolean => me.items.some((it) => it.def === item);

const reach: Check<"reach"> = (_ctx, _st, me, g) => me.alive && smath.hypot(me.x - g.x, me.y - g.y) <= g.r;

const walk: Check<"walk"> = (_ctx, st, me, g) => {
  const d = moved(st, me);
  if (me.walking && d > 0 && d <= STRIDE_MOST) st.progress += d;
  return st.progress >= g.metres;
};

const crouch: Check<"crouch"> = (_ctx, st, me, g) => {
  if (me.alive && me.crouch >= CROUCHED) st.progress += TICK_DT;
  return st.progress >= g.seconds;
};

const press: Check<"press"> = (_ctx, _st, me, g) => {
  const bit = (BUTTON as Readonly<Record<string, number>>)[g.button] ?? 0;
  return me.alive && bit !== 0 && (me.buttons & bit) !== 0;
};

const down: Check<"down"> = (ctx, st, me, g) => {
  for (const d of ctx.world.all(DUMMY) as readonly DummyEntity[]) if (d.resetTimer > 0 && d.lastHit?.attackerId === me.id) mark(st, d.id);
  return st.progress >= g.count;
};

const hit: Check<"hit"> = (ctx, st, me, g) => {
  for (const d of ctx.world.all(DUMMY) as readonly DummyEntity[]) {
    const h = d.lastHit;
    if (h && h.attackerId === me.id && h.tick >= st.stepTick && (g.source === undefined || h.source === g.source)) mark(st, d.id);
  }
  return st.progress >= g.count;
};

const carry: Check<"carry"> = (_ctx, _st, me, g) => me.alive && carries(me, g.item);

const drop: Check<"drop"> = (_ctx, _st, me, g) => me.alive && !carries(me, g.item);

const use: Check<"use"> = (ctx, st, me, g) => {
  for (const i of used(ctx, st, me, g.items)) mark(st, i);
  return st.progress >= g.count;
};

const portal: Check<"portal"> = (_ctx, st, me) => moved(st, me) > PORTAL_HOP;

const clear: Check<"clear"> = (ctx, st) => {
  st.progress = st.bots.filter((id) => !ctx.state.soldiers.some((s) => s.id === id && s.alive)).length;
  return st.bots.length > 0 && st.progress >= st.bots.length;
};

/** A cheat of the sandbox panel's is on: the rules it switches, as the sim holds them. */
const cheat: Check<"cheat"> = (ctx) => ctx.state.rules.godMode || ctx.state.rules.infiniteAmmo || ctx.state.rules.noReloads;

/** GOALS: a goal's kind → its check. */
export const GOALS: { readonly [K in LessonGoal["kind"]]: Check<K> } = { reach, walk, crouch, press, down, hit, carry, drop, use, portal, clear, cheat };

/** Is `goal` met now (counting into `st` what it counts)? */
export function goalMet(ctx: SimContext, st: TutorialState, me: Soldier, goal: LessonGoal): boolean {
  return (GOALS[goal.kind] as Check<LessonGoal["kind"]>)(ctx, st, me, goal as never);
}

/**
 * How much `goal` asks for, and in what (as the step card prints its progress); null: it is met at once, with
 * nothing to count (a place reached, a key pressed). `bots`: how many enemies the lesson put in.
 */
export function goalNeeds(goal: LessonGoal, bots: number): { readonly of: number; readonly unit: "" | "m" | "s" } | null {
  switch (goal.kind) {
    case "walk":
      return { of: goal.metres, unit: "m" };
    case "crouch":
      return { of: goal.seconds, unit: "s" };
    case "down":
    case "hit":
    case "use":
      return goal.count > 1 ? { of: goal.count, unit: "" } : null;
    case "clear":
      return bots > 1 ? { of: bots, unit: "" } : null;
    default:
      return null;
  }
}
