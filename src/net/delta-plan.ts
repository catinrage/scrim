/**
 * What a delta knows of the records it walks (net/delta.ts): a **plan** says,
 * for the fields of one kind of record — a soldier, an entity of a kind, the
 * state itself — what the walk does with each, beyond comparing it:
 *
 * - **skip**: the client is not sent it (the server's own: sim/field-groups.ts).
 *   The walk passes over it — a bot's mind is never looked at — and the copy
 *   the client holds has, in its place, the field at rest (`rest`) or nothing;
 * - **step**: it moves by itself (sim/field-steps.ts). The walk holds the
 *   live value against where its step takes the client's, and says nothing
 *   when they meet; the client takes the same step as it applies a tick's
 *   state (net/delta-apply.ts);
 * - **precision**: the client need not have it to the bit. It is sent when
 *   the client's value has come further from the truth than half a step of
 *   that many binary places, rounded to them — a short number on the wire
 *   (net/wire/values.ts). What the client holds is then not the truth but
 *   near it, and the server's shadow holds exactly what the client does;
 * - **one**, **each**: what it holds is a record, or a list of records, with
 *   a plan of their own — one plan, or one picked by the record (an entity's
 *   by its kind, a soldier's by whose it is).
 *
 * A field no rule names is compared and sent as it is (`unknown: "send"`), or
 * is not the client's at all (`"skip"`: what no table classes is the
 * server's). A record with no plan is plain data, walked key by key.
 *
 * The game's own plans are made from the sim's tables (net/state-plan.ts);
 * nothing here knows the state's shape.
 */
import * as smath from "../core/smath";
import type { FieldStep } from "../sim/field-steps";
import { hashValue } from "../sim/hash";
import { TICK_DT } from "../sim/types";

/** Who a state is walked for: a plan may pick by it (a player's own soldier is kept to the bit). */
export interface View {
  /** The soldier the client's player is (-1: none). */
  readonly you: number;
}

export const NO_VIEW: View = { you: -1 };

/** The plan of a record: one, or one by what the record is; null: none (it is plain data). */
export type PlanPick = Plan | ((record: Readonly<Record<string, unknown>>, view: View) => Plan | null);

export interface FieldRule {
  /** The client is not sent it. */
  readonly skip?: true;
  /** A skipped field's stand-in in the client's copy, made of the field's own value (absent: the key is not there). */
  readonly rest?: (value: unknown) => unknown;
  /** How it moves by itself. */
  readonly step?: FieldStep;
  /** Binary places it is kept to (see the header); absent: to the bit. */
  readonly precision?: number;
  /** It is a record with this plan. */
  readonly one?: PlanPick;
  /** It is a list of records with this plan. */
  readonly each?: PlanPick;
}

/** What is known of the value under a field: its record's plan (`one`), or — a list — what is known of each member. */
export interface Nest {
  readonly one?: PlanPick;
  readonly member?: Nest;
}

/** What the walk does at a place of a record (`Layout.ops`). */
export const OP = { Plain: 0, Skip: 1, Step: 2, Round: 3, Nest: 4 } as const;

/** A plan laid over one order of keys: what the walk does at each place (a record's keys come in its factory's order). */
export interface Layout {
  readonly plan: Plan;
  readonly keys: readonly string[];
  readonly ops: readonly number[];
  readonly rules: readonly (FieldRule | null)[];
  readonly nests: readonly (Nest | undefined)[];
  /** Half a step of the field's precision (0: to the bit), and the steps to the unit, by place. */
  readonly slack: readonly number[];
  readonly scale: readonly number[];
  /** The places that move by themselves, in order — and, for each, the place of the field it moves by and of the one it moves while (-1: it names none; -2: the record has no such field). */
  readonly stepAt: readonly number[];
  readonly stepBy: readonly number[];
  readonly stepWhile: readonly number[];
  /** For a step along a path: which of the stepping places (their order in `stepAt`) are its two axes; null for any other step, or when the record has them not. */
  readonly stepOf: readonly (readonly [number, number] | null)[];
  /** Each stepping place's bit among those of a record that rest: by the step's order in the plan, whatever the record's keys. */
  readonly stepBit: readonly number[];
  /** Each place's order among the stepping ones (`stepAt`); -1: it does not step. */
  readonly slot: Int32Array;
  /** The plan's fields that move by themselves and that the record has not: one of them there is another record. */
  readonly stepless: readonly string[];
  /** The place of each of the plan's fields (`Plan.names`) in these keys; the place past the last where the record has no such field (there the shadow keeps `undefined`). */
  readonly at: Int32Array;
  /** The plan's way to read a record by name (null: it has none — the record is read by its keys). */
  readonly walk: Walker | null;
}

/**
 * A record read by name (net/delta-record.ts; made from the sim's tables by tools/wire-walkers.ts, one for a plan):
 * every field of the plan the client is sent is held against what the shadow keeps of it — `v`, at the field's place
 * `at[t]`, or `undefined` at the place past the last (`end`) where the record has no such field.
 *
 * - A field that does not move by itself and differs (past its precision, where it has one) is written to `marks`
 *   from `m`, by its order in the plan, and its live value to `values` at the same place: the walk then looks at
 *   those alone.
 * - The fields that move by themselves: where each is met by its step — a tick's (`ticks` 1), or none for one that
 *   rests (`rest`: a bit a step, in the plan's order) —, the shadow is brought up to them and nothing more is to be
 *   done. Where any is not, the shadow's are left as they were and `WALK_STEPS` is added to what it answers: the
 *   walk takes them all the long way.
 *
 * Answers how many fields it marked (and `WALK_STEPS`); -1: the record's keys are not the shadow's (a field of the
 * server's own came or went) — it is to be read by its keys.
 */
export type Walker = (record: Readonly<Record<string, unknown>>, v: unknown[], at: Int32Array, end: number, rest: number, ticks: number, marks: Int32Array, values: unknown[], m: number) => number;

/** Added to a walker's answer: the fields that move by themselves are not all where their steps take them. */
export const WALK_STEPS = 0x10000;

/**
 * A tick's steps of a record a patch did not name, taken by name (net/delta-steps.ts; made by tools/wire-walkers.ts,
 * one for each list of steps): every field that moves by itself and does not rest (`rest`: a bit a step) moves on.
 * True when any moved.
 */
export type Stepper = (record: Record<string, unknown>, rest: number) => boolean;

/** What was made for the game's plans (net/walkers.ts), by the hash of what each was made of (`Plan.made`, `Plan.stepsMade`). */
export interface Made {
  readonly walkers: ReadonlyMap<number, Walker>;
  readonly steppers: ReadonlyMap<number, Stepper>;
}

/** A field that moves by itself, as the client's side takes its step: by the keys of what it reads. */
export interface StepAt {
  readonly key: string;
  readonly step: FieldStep;
  /** A step along a path: its two axes, by their place in the plan's `olds`. */
  readonly of?: readonly [number, number];
}

/** A field that holds records with plans, as the client's side goes down into it. */
export interface NestAt {
  readonly key: string;
  readonly one?: PlanPick;
  readonly each?: PlanPick;
}

const SEP = "\u0001";
/** The most fields of one record that may move by themselves (a bit each says which rest). */
export const STEPS_MOST = 30;
const SKIPPED: FieldRule = { skip: true };

export class Plan {
  /** The fields that move by themselves, and those that hold records with plans (the client's side: net/delta-apply.ts). */
  readonly steps: readonly StepAt[];
  readonly nests: readonly NestAt[];
  /** The fields whose value before a tick's steps some step reads (a path's axes): the client's side keeps them aside before it applies a patch. */
  readonly olds: readonly string[];
  /** It has such fields, or a record it holds may have (a record picked by what it is: who knows). */
  readonly remembers: boolean;
  /** It has fields that move by themselves, or a record it holds may have: where the client's side looks for steps to take. */
  readonly moves: boolean;
  /** Nothing in it is skipped or rounded: a copy of its record is the record. (Its nests have their own word.) */
  readonly whole: boolean;
  /** Its fields, in the order they were given: what a walker marks a field by. */
  readonly names: readonly string[];
  /**
   * What a walker of it is made of, and a stepper of its steps: every field with what the walk does at it, in order
   * (tools/wire-walkers.ts writes the code this describes; a walker made of anything else is not this plan's).
   */
  readonly made: string;
  readonly stepsMade: string;
  /** Its walker (see `Walker`; null: none was made, or it sends fields it does not know — those are found only by the record's keys). */
  readonly walker: Walker | null;
  /** Its stepper (see `Stepper`; null: none was made). */
  readonly stepper: Stepper | null;
  private readonly index = new Map<string, number>();
  private readonly layouts = new Map<string, Layout>();

  constructor(
    /** What it is a plan of ("soldier", "entity pickup"): for whoever reads a failure. */
    readonly name: string,
    readonly fields: Readonly<Record<string, FieldRule>>,
    readonly unknown: "send" | "skip" = "send",
    /** What was made for plans like it (absent: nothing — its records are read by their keys). */
    made?: Made,
  ) {
    const steps: StepAt[] = [];
    const nests: NestAt[] = [];
    const olds: string[] = [];
    let whole = unknown === "send";
    for (const key in fields) {
      const rule = fields[key]!;
      if (rule.skip) {
        whole = false;
        continue;
      }
      if (rule.precision !== undefined) whole = false;
      if (rule.step) {
        for (const other of [rule.step.by, rule.step.while]) {
          if (other !== undefined && fields[other]?.step) throw new Error(`The plan of a ${name}: "${key}" steps by "${other}", which steps itself (a step reads only fields that have none)`);
        }
        const of = rule.step.of;
        if (of) {
          // A path's axes are fields that step themselves, and that have stepped before it does (they come first).
          for (const axis of of) if (!steps.some((s) => s.key === axis)) throw new Error(`The plan of a ${name}: "${key}" steps along "${axis}", which must be a field that steps, declared before it`);
          for (const axis of of) if (!olds.includes(axis)) olds.push(axis);
          steps.push({ key, step: rule.step, of: [olds.indexOf(of[0]), olds.indexOf(of[1])] });
        } else steps.push({ key, step: rule.step });
      }
      if (rule.one || rule.each) nests.push({ key, ...(rule.one ? { one: rule.one } : {}), ...(rule.each ? { each: rule.each } : {}) });
    }
    if (steps.length > STEPS_MOST) throw new Error(`The plan of a ${name}: ${steps.length} fields that move by themselves in one record (${STEPS_MOST} at most)`);
    this.steps = steps;
    this.nests = nests;
    this.olds = olds;
    this.remembers = olds.length > 0 || nests.some((n) => [n.one, n.each].some((pick) => pick !== undefined && (typeof pick === "function" || pick.remembers)));
    this.moves = steps.length > 0 || nests.some((n) => [n.one, n.each].some((pick) => pick !== undefined && (typeof pick === "function" || pick.moves)));
    this.whole = whole;
    this.names = Object.keys(fields);
    this.names.forEach((key, t) => this.index.set(key, t));
    this.made = [unknown, ...this.names.map((key) => `${key}:${madeOf(fields[key]!)}`)].join("|");
    this.stepsMade = steps.map((s) => `${s.key}:${JSON.stringify(s.step)}`).join("|");
    this.walker = (unknown === "skip" ? made?.walkers.get(hashValue(this.made)) : undefined) ?? null;
    this.stepper = (steps.length > 0 ? made?.steppers.get(hashValue(this.stepsMade)) : undefined) ?? null;
  }

  /** The plan laid over `keys` (a record's own, in their order). */
  layout(keys: readonly string[]): Layout {
    const id = keys.join(SEP);
    let made = this.layouts.get(id);
    if (made) return made;
    const n = keys.length;
    const ops: number[] = [];
    const rules: (FieldRule | null)[] = [];
    const nests: (Nest | undefined)[] = [];
    const slack: number[] = [];
    const scale: number[] = [];
    const at = new Int32Array(this.names.length).fill(n);
    for (let i = 0; i < n; i++) {
      const key = keys[i]!;
      const t = this.index.get(key);
      const rule = t !== undefined ? this.fields[key]! : this.unknown === "skip" ? SKIPPED : null;
      const places = rule?.precision;
      if (t !== undefined) at[t] = i;
      rules.push(rule);
      nests.push(rule?.one ? { one: rule.one } : rule?.each ? { member: { one: rule.each } } : undefined);
      scale.push(places === undefined ? 0 : 2 ** places);
      slack.push(places === undefined ? 0 : 0.5 / 2 ** places);
      if (!rule) ops.push(OP.Plain);
      else if (rule.skip) ops.push(OP.Skip);
      else if (rule.step) ops.push(OP.Step);
      else if (places !== undefined) ops.push(OP.Round);
      else ops.push(rule.one || rule.each ? OP.Nest : OP.Plain);
    }
    // The fields that move by themselves, in the plan's order (a path's axes before it: as the client's side takes them).
    const stepAt: number[] = [];
    const stepBy: number[] = [];
    const stepWhile: number[] = [];
    const stepOf: (readonly [number, number] | null)[] = [];
    const stepBit: number[] = [];
    const slot = new Int32Array(n).fill(-1);
    const stepless: string[] = [];
    const place = (key: string | undefined): number => (key === undefined ? -1 : keys.includes(key) ? keys.indexOf(key) : -2);
    this.steps.forEach(({ key, step }, u) => {
      const p = at[this.index.get(key)!]!;
      if (p === n) return void stepless.push(key);
      slot[p] = stepAt.length;
      stepAt.push(p);
      stepBit.push(1 << u);
      stepBy.push(place(step.by));
      stepWhile.push(place(step.while));
      // (Its axes, among the places that have stepped already.)
      const axes = step.of ? step.of.map((axis) => stepAt.findIndex((q) => keys[q] === axis)) : null;
      stepOf.push(axes && axes[0]! >= 0 && axes[1]! >= 0 ? [axes[0]!, axes[1]!] : null);
    });
    made = { plan: this, keys: keys.slice(), ops, rules, nests, slack, scale, stepAt, stepBy, stepWhile, stepOf, stepBit, slot, stepless, at, walk: this.walker };
    this.layouts.set(id, made);
    return made;
  }
}

/** What the walk does at a field, as a walker's maker reads it (`Plan.made`): passed over (with something in its place: its coming and going is the copy's), a step, a precision, or compared as it is. */
function madeOf(rule: FieldRule): string {
  if (rule.skip) return rule.rest ? "rest" : "skip";
  const places = rule.precision === undefined ? "" : `~${rule.precision}`;
  return rule.step ? `${JSON.stringify(rule.step)}${places}` : places;
}

/** The plan `pick` gives `record` (null: none). */
export function planOf(pick: PlanPick, record: Readonly<Record<string, unknown>>, view: View): Plan | null {
  return typeof pick === "function" ? pick(record, view) : pick;
}

/** How far a record's two axes moved from (x0, y0) to (x1, y1): what a field that steps along their path moves by (undefined: one of them is no number). */
export function pathOf(x0: unknown, y0: unknown, x1: unknown, y1: unknown): number | undefined {
  if (typeof x0 !== "number" || typeof y0 !== "number" || typeof x1 !== "number" || typeof y1 !== "number") return undefined;
  return smath.hypot(x1 - x0, y1 - y0);
}

// A tick's step of each kind: the very sums the sim makes. Everything that takes a step takes it from here — the
// walk, the walkers and the client's side — so that both ends of a link get the same bits.
export const up1 = (v: number): number => v + TICK_DT;
export const upTo1 = (v: number, cap: number): number => Math.min(cap, v + TICK_DT);
export const down1 = (v: number): number => Math.max(0, v - TICK_DT);
export const by1 = (v: number, by: number): number => v + by * TICK_DT;
export const along1 = (v: number, x0: number, y0: number, x1: number, y1: number): number => v + smath.hypot(x1 - x0, y1 - y0);

/**
 * Where a field's step takes it from `a` in `n` ticks (sim/field-steps.ts): `by`, the value of the field it moves by
 * (a speed) or — along a path — how far its axes moved (`pathOf`); `on`, that of the field it moves while (true where
 * it names none). What is no number does not move.
 */
export function stepped(step: FieldStep, a: unknown, by: unknown, on: unknown, n: number): unknown {
  if (typeof a !== "number" || !on) return a;
  let v = a;
  switch (step.kind) {
    case "up": {
      const cap = step.cap;
      if (cap === undefined) for (let i = 0; i < n; i++) v = up1(v);
      else for (let i = 0; i < n; i++) v = upTo1(v, cap);
      return v;
    }
    case "down":
      for (let i = 0; i < n; i++) v = down1(v);
      return v;
    case "count":
      return v + n;
    case "path":
      return typeof by === "number" ? v + by : v;
    default: {
      if (typeof by !== "number") return v;
      for (let i = 0; i < n; i++) v = by1(v, by);
      return v;
    }
  }
}

/**
 * What a client holds of a field with a precision once it is sent what the walk says of it: `a`, what it had, while
 * the live `b` is within half a step of it (`slack`); else `b` to the nearest step (`scale` of them to the unit).
 * What is no number has no precision.
 */
export function held(a: unknown, b: unknown, slack: number, scale: number): unknown {
  if (typeof b !== "number" || typeof a !== "number") return b;
  if (Math.abs(b - a) <= slack) return a;
  // (NaN is no number to round.)
  return b === b ? Math.round(b * scale) / scale : b;
}

/** The most ticks a patch may bridge with steps: past it (or back in time: a restart) nothing steps, and what changed is sent. */
export const TICKS_MOST = 64;

/** The ticks from tick `from` to tick `to` that steps are taken for: `to − from`, or 0 when that is no small step forward. */
export function ticksBetween(from: unknown, to: unknown): number {
  if (typeof from !== "number" || typeof to !== "number") return 0;
  const d = to - from;
  return Number.isInteger(d) && d > 0 && d <= TICKS_MOST ? d : 0;
}
