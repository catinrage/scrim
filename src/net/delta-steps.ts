/**
 * The steps a client's copy of the state takes by itself (net/delta-apply.ts applies the patch; net/delta.ts has the
 * server's half): every field that moves by itself (sim/field-steps.ts) and is not named in a tick's patch moves on
 * by the ticks gone by — a clock, a timer, a place at its speed — read from its record as the patch left it, as the
 * server's walk read it.
 *
 * - A record the patch brought **whole** is as the server has it already, and takes none.
 * - A field the patch sets to the very value it had is one that did not move though its step says it would: it
 *   **rests** from then on, as it does in the server's shadow, and takes no step until a patch next names it.
 * - What a step reads as it was before the tick (a path's axes: `Plan.olds`) is kept aside before the patch is
 *   applied (`recall`).
 *
 * Most of a state stands still — a rack, a door, a body at rest — and a record that stands still is at a fixed
 * point of its steps: they will not move it until a patch does, since they read nothing but the record itself. So
 * the copy's records that have steps are found once (a walk down the state by its plan) and from then on only the
 * ones **awake** are stepped: those a patch named, and those their own steps moved the tick before. They are found
 * again whenever a list that holds them changes its members.
 */
import { pathOf, planOf, stepped, type Plan, type PlanPick, type View } from "./delta-plan";
import { rosterChanged } from "./delta-apply";
import type { PatchNode, Plain } from "./delta";

type Rec = { [key: string]: Plain };
type Fields = { [key: string]: PatchNode };
/** What a patch touched: each record it changed in place, with the fields it named; each value it brought whole, with null. */
type Touched = Map<object, Fields | null>;

/** A state's records that have steps, as the last walk down it found them. */
interface Moving {
  /** Every record with steps, or with records below it that may have, and its plan. */
  readonly all: Map<Rec, Plan>;
  /** Of those, the ones some step of which reads a field as it was (`Plan.olds`). */
  readonly recalling: Rec[];
  /** Of those, the ones that may move this tick (see the header). */
  readonly awake: Map<Rec, Plan>;
}

/** What is known of each copy of a state, for as long as it is the object it was. */
const movings = new WeakMap<object, Moving>();
/**
 * Of each record's fields that move by themselves, those that rest (a bit each, by their order in its plan's
 * `steps`). Kept from tick to tick, for as long as the record is the object it was.
 */
const resting = new WeakMap<object, number>();
/** What some step reads as it was before the patch, of each record that has such a step: where its values start in `before`. */
const kept = new Map<object, number>();
const before: Plain[] = [];

/** The copy at `target` is another state now (it was filled anew): what was known of it is not. */
export function forget(target: object): void {
  movings.delete(target);
}

function keep(record: Rec, plan: Plan): void {
  const olds = plan.olds;
  kept.set(record, before.length);
  for (let i = 0; i < olds.length; i++) before.push(record[olds[i]!] ?? null);
}

/** Before a patch is applied: what the steps to come read as it was, of every record that has such a step, kept aside. */
export function recall(target: Rec, plan: Plan, view: View): void {
  kept.clear();
  before.length = 0;
  const moving = movings.get(target);
  if (moving) {
    for (const record of moving.recalling) keep(record, moving.all.get(record)!);
    return;
  }
  // (Nothing is known of this copy yet: every record is looked at.)
  if (plan.remembers) recallBelow(target, plan, view);
}

function recallBelow(record: Rec, plan: Plan, view: View): void {
  if (plan.olds.length > 0) keep(record, plan);
  for (const nest of plan.nests) {
    const held = record[nest.key];
    if (held === null || held === undefined || typeof held !== "object") continue;
    const pick = Array.isArray(held) ? nest.each : nest.one;
    if (!pick) continue;
    for (const member of Array.isArray(held) ? held : [held]) {
      if (member === null || typeof member !== "object" || Array.isArray(member)) continue;
      const below = planOf(pick, member, view);
      if (below?.remembers) recallBelow(member, below, view);
    }
  }
}

/**
 * The steps of `ticks` ticks, taken by every field of `record` that moves by itself and the patch did not name.
 * True when the record may move again next tick: the patch named it, or a step moved it.
 */
function advance(record: Rec, plan: Plan, ticks: number, named: Fields | undefined, same: ReadonlyMap<object, string[]>): boolean {
  const steps = plan.steps;
  const olds = plan.olds;
  const was = olds.length > 0 ? kept.get(record) : undefined;
  const held = named === undefined ? undefined : same.get(record);
  const rested = resting.get(record) ?? 0;
  let rest = rested;
  let moved = named !== undefined;
  for (let i = 0; i < steps.length; i++) {
    const { key, step, of } = steps[i]!;
    const bit = 1 << i;
    if (named !== undefined && named[key] !== undefined) {
      // Named by the patch: it is where the server has it — and rests from now on if that is where it was already.
      rest = held !== undefined && held.includes(key) ? rest | bit : rest & ~bit;
      continue;
    }
    if ((rest & bit) !== 0) continue;
    const a = record[key];
    if (typeof a !== "number") continue;
    // (Along a path: its axes as they were before the patch, and as they are now — they have stepped already.)
    const moves = of ? (was === undefined ? undefined : pathOf(before[was + of[0]], before[was + of[1]], record[olds[of[0]]!], record[olds[of[1]]!])) : step.by === undefined ? undefined : record[step.by];
    const next = stepped(step, a, moves, step.while === undefined ? true : record[step.while], ticks) as number;
    if (next === a) continue;
    record[key] = next;
    moved = true;
  }
  if (rest !== rested) {
    if (rest === 0) resting.delete(record);
    else resting.set(record, rest);
    moved = true;
  }
  return moved;
}

/**
 * A walk down the state by its plan: every record with steps is found (`moving.all`) and — unless the patch brought
 * it whole (`fresh`) — takes its steps. All of them are awake afterwards: one that stands still sleeps from the next
 * tick on.
 */
function walk(record: Rec, plan: Plan, ticks: number, view: View, seen: Touched, same: ReadonlyMap<object, string[]>, fresh: boolean, moving: Moving): void {
  const named = seen.get(record);
  const whole = fresh || named === null;
  moving.all.set(record, plan);
  if (plan.steps.length > 0) {
    moving.awake.set(record, plan);
    if (plan.olds.length > 0) moving.recalling.push(record);
    if (!whole) advance(record, plan, ticks, named ?? undefined, same);
  }
  for (const nest of plan.nests) {
    const held = record[nest.key];
    if (held === null || held === undefined || typeof held !== "object") continue;
    const pick: PlanPick | undefined = Array.isArray(held) ? nest.each : nest.one;
    if (!pick) continue;
    // (A list, or a record, the patch brought whole: so is everything in it.)
    const below = whole || seen.get(held) === null;
    for (const member of Array.isArray(held) ? held : [held]) {
      if (member === null || typeof member !== "object" || Array.isArray(member)) continue;
      const its = planOf(pick, member, view);
      if (its?.moves) walk(member, its, ticks, view, seen, same, below, moving);
    }
  }
}

/** Did the patch change which records one of the lists that hold records with steps has — so that they must be found again? */
function reshaped(moving: Moving, seen: Touched): boolean {
  for (const [touched, named] of seen) {
    if (named === null) continue;
    const plan = moving.all.get(touched as Rec);
    if (!plan) continue;
    for (const nest of plan.nests) {
      // (Only a list whose records may have steps: a soldier's items coming and going move nothing.)
      const pick = nest.each ?? nest.one;
      if (pick === undefined || (typeof pick !== "function" && !pick.moves)) continue;
      if (named[nest.key] !== undefined && rosterChanged(named[nest.key])) return true;
    }
  }
  return false;
}

/** What the patch named is awake: its steps may move it at the next tick. */
function wake(moving: Moving, seen: Touched): void {
  for (const [touched, named] of seen) {
    if (named === null) continue;
    const its = moving.all.get(touched as Rec);
    if (its && its.steps.length > 0) moving.awake.set(touched as Rec, its);
  }
}

/**
 * A patch was applied to the copy at `target` with no tick gone by (something changed between two ticks): no step is
 * taken, but what it changed may move at the next one.
 */
export function stir(target: Rec, seen: Touched): void {
  const moving = movings.get(target);
  if (!moving) return;
  if (reshaped(moving, seen)) movings.delete(target);
  else wake(moving, seen);
}

/**
 * After a patch was applied to the copy at `target`: the steps of `ticks` ticks (see the header). `seen`: what the
 * patch touched; `same`: the fields it set to the value they had.
 */
export function step(target: Rec, plan: Plan, ticks: number, view: View, seen: Touched, same: ReadonlyMap<object, string[]>): void {
  let moving = movings.get(target);
  if (!moving || reshaped(moving, seen)) {
    moving = { all: new Map(), recalling: [], awake: new Map() };
    movings.set(target, moving);
    walk(target, plan, ticks, view, seen, same, false, moving);
    return;
  }
  // What the patch named is awake; what is awake takes its steps, and sleeps once they no longer move it.
  wake(moving, seen);
  const awake = moving.awake;
  for (const [record, its] of awake) if (!advance(record, its, ticks, seen.get(record) ?? undefined, same)) awake.delete(record);
}
