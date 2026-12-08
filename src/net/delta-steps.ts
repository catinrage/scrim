/**
 * The steps a client's copy of the state takes by itself (net/delta-apply.ts applies the patch; net/delta.ts has the
 * server's half): every field that moves by itself (sim/field-steps.ts) and is not named in a tick's patch moves on
 * by the ticks gone by — a clock, a timer, a place at its speed — read from its record as the patch left it, as the
 * server's walk read it.
 *
 * - A record the patch brought **whole** is as the server has it already, and takes none.
 * - A field the patch names with the mark that it **rests** (`{ s: value }`: one that did not move though its step
 *   says it would) takes no step from then on, as in the server's shadow, until a patch names it without the mark.
 * - **Several ticks** gone by are taken one by one, each reading the record as the one before left it: a field that
 *   moves along a path adds each tick's own distance, as the sim does.
 * - What a step reads as it was before the tick (a path's axes: `Plan.olds`) is kept aside before the patch is
 *   applied (`recall`), and again after each tick taken.
 *
 * Most of a state stands still — a rack, a door, a body at rest — and a record that stands still is at a fixed
 * point of its steps: they will not move it until a patch does, since they read nothing but the record itself. So
 * the copy's records that have steps are found once (a walk down the state by its plan) and from then on only the
 * ones **awake** are stepped: those a patch named, and those their own steps moved the tick before — and of such a
 * record only the fields that moved (`Entry.live`: a step that did not move its field will not until a patch names
 * the record: a lying weapon's age runs on, its place does not). They are found again whenever a list that holds
 * them changes its members.
 */
import { pathOf, planOf, stepped, type Plan, type PlanPick, type View } from "./delta-plan";
import type { ArrayPatch, KeyedPatch, ObjectPatch, PatchNode, Plain, SetNode } from "./delta";

/**
 * Did a list's patch change which records it holds — its members or their order, a record replaced whole, a record
 * that is another `kind` now — as opposed to changing fields of the records where they are?
 */
export function rosterChanged(node: PatchNode | undefined): boolean {
  if (node === undefined) return false;
  if (node === null || typeof node !== "object") return true;
  const p = node as Partial<SetNode & ObjectPatch & ArrayPatch & KeyedPatch>;
  if (p.a === undefined || p.n !== undefined) return true;
  const a = p.a;
  for (let j = 1; j < a.length; j += 2) {
    const item = a[j] as PatchNode;
    if (item === null || typeof item !== "object") return true;
    const o = (item as Partial<ObjectPatch>).o;
    if (o === undefined || o.kind !== undefined || o.id !== undefined) return true;
  }
  return false;
}

type Rec = { [key: string]: Plain };
type Fields = { [key: string]: PatchNode };
/** What a patch touched: each record it changed in place, with the fields it named; each value it brought whole, with null. */
type Touched = Map<object, Fields | null>;

/** A record of the copy that has steps. */
interface Entry {
  readonly record: Rec;
  readonly plan: Plan;
  /** Of its fields that move by themselves, those that rest (a bit each, by their order in its plan's `steps`). Kept for as long as the record is the object it was. */
  rest: number;
  /** Its steps that may move their fields at the next tick (a bit each): all of them once a patch has named the record, then those that moved. */
  live: number;
  /** What its steps read as it was before the patch (`Plan.olds`): a number, or NaN for what is none. */
  readonly was: number[];
  /** The pass (`passes`) in which it was dealt with already: brought whole, or stepped with what the patch named. */
  done: number;
}

/** A state's records that have steps, as the last walk down it found them. */
interface Moving {
  readonly all: Map<Rec, Entry>;
  /** Those some step of which reads a field as it was. */
  readonly recalling: Entry[];
  /** Those that may move this tick (see the header). */
  readonly awake: Set<Entry>;
  /** The records that hold others which may have steps, each with its plan: where a change of members is looked for. */
  readonly holders: Map<Rec, Plan>;
}

/** What is known of each copy of a state, for as long as it is the object it was. */
const movings = new WeakMap<object, Moving>();
let passes = 0;

/** The copy at `target` is another state now (it was filled anew): what was known of it is not. */
export function forget(target: object): void {
  movings.delete(target);
}

function keepOlds(entry: Entry): void {
  const olds = entry.plan.olds;
  for (let i = 0; i < olds.length; i++) {
    const v = entry.record[olds[i]!];
    // (What is no number is none to move from: as the server's walk keeps it — net/delta-record.ts.)
    entry.was[i] = typeof v === "number" ? v : Number.NaN;
  }
}

/** Does a patch's node say its field rests (see the header)? */
const rests = (node: PatchNode): boolean => node !== null && typeof node === "object" && typeof (node as { s?: unknown }).s === "number";

const moves = (pick: PlanPick | undefined): boolean => pick !== undefined && (typeof pick === "function" || pick.moves);

/**
 * A walk down the state by its plan: every record with steps is found, awake. `before`: what was known of the copy
 * (what its records rest, and what they were before the patch, is theirs still); `seen`, `pass`: a patch was applied
 * — what it brought whole is marked dealt with in this pass.
 */
function find(target: Rec, plan: Plan, view: View, before: Moving | undefined, seen: Touched | null, pass: number): Moving {
  const moving: Moving = { all: new Map(), recalling: [], awake: new Set(), holders: new Map() };
  const down = (record: Rec, its: Plan, fresh: boolean): void => {
    const whole = fresh || (seen !== null && seen.get(record) === null);
    if (its.steps.length > 0) {
      const had = before?.all.get(record);
      // (One brought whole is as the server's shadow keeps a record made anew: nothing of it rests.)
      const entry: Entry = { record, plan: its, rest: whole ? 0 : (had?.rest ?? 0), live: -1, was: had?.was ?? [], done: whole ? pass : 0 };
      if (!had) keepOlds(entry);
      moving.all.set(record, entry);
      moving.awake.add(entry);
      if (its.olds.length > 0) moving.recalling.push(entry);
    }
    for (const nest of its.nests) {
      const pick: PlanPick | undefined = nest.each ?? nest.one;
      if (!moves(pick)) continue;
      moving.holders.set(record, its);
      const held = record[nest.key];
      if (held === null || held === undefined || typeof held !== "object") continue;
      const list = Array.isArray(held);
      const of = list ? nest.each : nest.one;
      if (!of) continue;
      // (A list, or a record, the patch brought whole: so is everything in it.)
      const below = whole || (seen !== null && seen.get(held) === null);
      for (const member of list ? held : [held]) {
        if (member === null || typeof member !== "object" || Array.isArray(member)) continue;
        const under = planOf(of, member, view);
        if (under?.moves) down(member, under, below);
      }
    }
  };
  down(target, plan, false);
  return moving;
}

/** Before a patch is applied: what the steps to come read as it was, of every record that has such a step, kept aside. */
export function recall(target: Rec, plan: Plan, view: View): void {
  const moving = movings.get(target);
  // (Nothing is known of this copy yet: its records are found now, as they are before the patch.)
  if (!moving) movings.set(target, find(target, plan, view, undefined, null, 0));
  else for (const entry of moving.recalling) keepOlds(entry);
}

/** The stepping fields of `entry`'s record a patch named (`named`: its fields), a bit each — and which of them rest from here on, written into the entry. */
function said(entry: Entry, named: Fields): number {
  const index = entry.plan.stepIndex;
  let bits = 0;
  let rest = entry.rest;
  // (A patch names few fields, a record has many steps: the patch's own keys are the ones looked up.)
  for (const key in named) {
    const i = index.get(key);
    const node = named[key];
    if (i === undefined || node === undefined) continue;
    bits |= 1 << i;
    rest = rests(node) ? rest | (1 << i) : rest & ~(1 << i);
  }
  entry.rest = rest;
  return bits;
}

/**
 * The steps of `ticks` ticks, one tick after the other, taken by every field of a record that moves by itself and the
 * patch did not name (`named`: what it did; undefined: nothing of this record). True when the record may move again
 * next tick: the patch named it, or a step moved it.
 */
function advance(entry: Entry, ticks: number, named: Fields | undefined): boolean {
  const { record, plan, was } = entry;
  const steps = plan.steps;
  const olds = plan.olds;
  // Named by the patch, a field is where the server has it; and any of the record's steps may move from here. Not
  // named, only those that moved the tick before.
  const told = named !== undefined ? said(entry, named) : 0;
  const still = told | entry.rest;
  let live = named !== undefined ? -1 : entry.live;
  for (let k = 0; k < ticks && live !== 0; k++) {
    let moving = 0;
    for (let i = 0; i < steps.length; i++) {
      const bit = 1 << i;
      if ((live & bit) === 0 || (still & bit) !== 0) continue;
      const { key, step, of } = steps[i]!;
      const a = record[key];
      if (typeof a !== "number") continue;
      // (Along a path: its axes as they were before the tick, and as they are now — they have stepped already.)
      const by = of ? pathOf(was[of[0]], was[of[1]], record[olds[of[0]]!], record[olds[of[1]]!]) : step.by === undefined ? undefined : record[step.by];
      const next = stepped(step, a, by, step.while === undefined ? true : record[step.while], 1) as number;
      if (next === a) continue;
      record[key] = next;
      moving |= bit;
    }
    // (A step that did not move its field will not at the next tick either: it reads what stands as it stood.)
    live = moving;
    if (olds.length > 0 && k + 1 < ticks) keepOlds(entry);
  }
  entry.live = named !== undefined ? -1 : live;
  return named !== undefined || live !== 0;
}

/** Did the patch change which records a list that holds records with steps has — so that they must be found again? */
function reshaped(moving: Moving, seen: Touched): boolean {
  for (const [holder, plan] of moving.holders) {
    const named = seen.get(holder);
    if (named === undefined || named === null) continue;
    for (const nest of plan.nests) {
      // (Only a list whose records may have steps: a soldier's items coming and going move nothing.)
      if (!moves(nest.each ?? nest.one)) continue;
      const node = named[nest.key];
      if (node !== undefined && rosterChanged(node)) return true;
    }
  }
  return false;
}

/**
 * A patch was applied to the copy at `target` with no tick gone by (something changed between two ticks): no step is
 * taken, but what it changed may move at the next one.
 */
export function stir(target: Rec, plan: Plan, view: View, seen: Touched): void {
  let moving = movings.get(target);
  if (!moving) return;
  if (reshaped(moving, seen)) movings.set(target, (moving = find(target, plan, view, moving, seen, 0)));
  for (const [touched, named] of seen) {
    const entry = named === null ? undefined : moving.all.get(touched as Rec);
    if (!entry) continue;
    // (What it changed may set any of the record's steps moving — and what it names rests, or does not, as it says.)
    said(entry, named!);
    entry.live = -1;
    moving.awake.add(entry);
  }
}

/**
 * After a patch was applied to the copy at `target`: the steps of `ticks` ticks (see the header). `seen`: what the
 * patch touched.
 */
export function step(target: Rec, plan: Plan, ticks: number, view: View, seen: Touched): void {
  const pass = ++passes;
  let moving = movings.get(target);
  if (!moving || reshaped(moving, seen)) movings.set(target, (moving = find(target, plan, view, moving, seen, pass)));
  const { all, awake } = moving;
  // What the patch named takes its steps with what it named, and is awake.
  for (const [touched, named] of seen) {
    if (named === null) continue;
    const entry = all.get(touched as Rec);
    if (!entry || entry.done === pass) continue;
    entry.done = pass;
    if (advance(entry, ticks, named)) awake.add(entry);
    else awake.delete(entry);
  }
  // What is awake besides takes its steps, and sleeps once they no longer move it.
  for (const entry of awake) {
    if (entry.done === pass) continue;
    if (!advance(entry, ticks, undefined)) awake.delete(entry);
  }
}
