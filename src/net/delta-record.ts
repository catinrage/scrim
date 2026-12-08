/**
 * The walk of a record with a plan (net/delta.ts has the walk of everything else; net/delta-plan.ts the plans): what
 * differs between the live record and what the shadow keeps of it, by what the plan says of each field.
 *
 * Two passes. **The first** takes the record's fields as they come (`for … in`: about 10 ns a field, and nothing
 * quicker was found that holds in a game's frame — see below): one the client is not sent is passed over; one with a
 * precision is held to it; one that holds records goes down into them; one that moves by itself is only set aside.
 * **The second** takes the fields that move by themselves, in the plan's order, each against where its step takes
 * the client's own from the record as the first pass left it (a step reads only fields that have none, or that
 * stepped before it): met there, nothing is said. One that did not move at all is sent as the value the client
 * already has, marked (`{ s: value }`: it **rests**), and takes no step from then on, on both sides
 * (net/delta-steps.ts), until it is next sent without the mark. (A step that did not move its field — a thing that
 * stands, a timer run out — is not worked out again until something of the record changes: most of a state stands
 * still.)
 *
 * Several ticks gone by are taken one by one, as the client's side takes them: a field that moves along a path
 * (a stride) adds each tick's own distance — its axes where the patch says from the first tick on, or a step of
 * their own further each tick.
 *
 * **For a client that may be some states behind** (`walk.now`, `walk.base`: net/delta.ts) every field said is
 * stamped, and a field that moves by itself is said, whatever its step makes of it, when a client at the base could
 * not take the same steps: what it moves by or while changed after the state that follows the base (the client
 * would step all the ticks since with the newest speed), or — along a path — one of its axes was said since the base
 * (the client's axis leaps there in its first tick). One that rests takes no step, and needs none of this.
 *
 * Reading a record's fields by their names instead — a function made ahead for each plan from the sim's tables —
 * was built and measured (M8a): two to four times quicker on one record walked over and over, and no quicker, or
 * slower, in a game's frame (JavaScriptCore: the walk a fifth to a third slower; V8: a seventh quicker, the frame no
 * quicker). A tick's walk reads some two hundred records once each: what it costs is the memory it touches, and a
 * hundred kilobytes of code run once a tick costs more of that than the one loop here.
 */
import { along1, held, NO_VIEW, OP, pathOf, stepped, type Layout, type Nest, type View } from "./delta-plan";
import type { Kept, ObjectPatch, PatchNode, Plain } from "./delta";

type Rec = { [key: string]: Plain };
type Fields = { [key: string]: PatchNode };

/** What `diffObject` answers for a live object the shadow cannot take in place: it goes whole. */
export const REORDERED = Symbol("reordered");

/** `v` to `scale` steps to the unit (a power of two): the nearest of them. */
export const rounded = (v: number, scale: number): number => Math.round(v * scale) / scale;

/** The walk said something of `kept`'s field at place `i` (while stamps are kept: `walk.now`). */
export function stamp(kept: Kept, i: number): void {
  const now = walk.now;
  let t = kept.t;
  if (t === null || t.length !== kept.k.length) {
    t = kept.t = new Array<number>(kept.k.length).fill(0);
  }
  t[i] = now;
  kept.m = now;
}

/** Callbacks supplied by `delta.ts` so `delta-record.ts` never imports `delta.ts` at runtime. */
export interface RecordDiffHooks {
  diffSlot(holder: unknown[], index: number, a: unknown, b: Plain, nest: Nest | undefined): PatchNode | undefined;
  setAt(holder: unknown[], index: number, b: Plain, nest: Nest | undefined): PatchNode;
}

/** What a walk is made for (set by `shadowOf` and `diffInto` for as long as they run), and how far its stacks are taken. */
export const walk = {
  /** Ticks gone by since the client's state: the steps taken for it. */
  ticks: 0,
  /** Whose state it is. */
  view: NO_VIEW as View,
  /** The top of the stepping fields' stack. */
  top: 0,
  /** The number of the state being made, when what it changes is stamped (0: it is not); and of the newest state its client is known to hold. */
  now: 0,
  base: 0,
};

/**
 * The live values of the fields that move by themselves, of every record the walk is in the middle of (a stack: a
 * record's are taken off as it is left). Numbers, kept as numbers: a value that is none is NaN here and itself in `odd`.
 */
let live64 = new Float64Array(512);
/** What the client had of each before the tick (a step that follows may read it: a path's axes). */
let was64 = new Float64Array(512);
/** What the second pass made of each: its step was worked out (`ASKED`), the patch says where it is (`SENT`). */
let flag8 = new Uint8Array(512);
const ASKED = 1;
const SENT = 2;
const odd = new Map<number, Plain>();

/** Room on the stacks for `steps` more values. */
function room(steps: number): void {
  const grown = new Float64Array((walk.top + steps) * 2);
  grown.set(live64);
  live64 = grown;
  const olds = new Float64Array(grown.length);
  olds.set(was64);
  was64 = olds;
  const flags = new Uint8Array(grown.length);
  flags.set(flag8);
  flag8 = flags;
}

/** A field of the first pass whose live value `b` is not the shadow's `a`: what the patch says of it (undefined: nothing). */
function field(kept: Kept, layout: Layout, i: number, a: unknown, b: Plain, hooks: RecordDiffHooks): PatchNode | undefined {
  const vals = kept.v;
  if (layout.ops[i] === OP.Round && typeof b === "number" && typeof a === "number") {
    // (Within half a step of what the client has, it keeps that.)
    const sent = held(a, b, layout.slack[i]!, layout.scale[i]!) as number;
    return sent !== a && (sent === sent || a === a) ? (vals[i] = sent) : undefined;
  }
  return hooks.diffSlot(vals, i, a, b, layout.nests[i]);
}

/** A stepping field's live value, at its place on the stack. */
function put(at: number, b: Plain): void {
  if (typeof b === "number") live64[at] = b;
  else {
    odd.set(at, b);
    live64[at] = Number.NaN;
  }
}

/**
 * Where stepping field `j` of the record being walked (an axis of a path) stands `k` ticks on: where the patch says,
 * a step of its own a tick, or where it was; undefined: it is no number (nothing moves along it).
 */
function axisAt(kept: Kept, layout: Layout, base: number, j: number, k: number): number | undefined {
  const flags = flag8[base + j]!;
  const vals = kept.v;
  const now = vals[layout.stepAt[j]!];
  if (typeof now !== "number") return undefined;
  if ((flags & SENT) !== 0) return now;
  // (It rests, or its step does not move it: it is where it was.)
  if ((flags & ASKED) === 0) return now;
  const by = layout.stepBy[j]!;
  const on = layout.stepWhile[j]!;
  return stepped(layout.rules[layout.stepAt[j]!]!.step!, was64[base + j]!, by < 0 ? undefined : vals[by], on === -1 ? true : on < 0 ? false : vals[on], k) as number;
}

/** Where a field that moves along a path stands after `ticks` ticks taken one by one from `a` (see the header): `of`, its two axes among the stepping fields. */
function alongTicks(kept: Kept, layout: Layout, base: number, of: readonly [number, number], a: number, ticks: number): number {
  let v = a;
  let x0 = was64[base + of[0]]!;
  let y0 = was64[base + of[1]]!;
  for (let k = 1; k <= ticks; k++) {
    const x1 = axisAt(kept, layout, base, of[0], k);
    const y1 = axisAt(kept, layout, base, of[1], k);
    if (x1 !== undefined && y1 !== undefined) v = along1(v, x0, y0, x1, y1);
    x0 = x1 ?? Number.NaN;
    y0 = y1 ?? Number.NaN;
  }
  return v;
}

/**
 * Could a client that holds state `since` not take stepping field `j`'s steps as the shadow took them (see the
 * header)? `t`: the record's stamps.
 */
function behind(layout: Layout, j: number, t: readonly number[], since: number): boolean {
  const by = layout.stepBy[j]!;
  if (by >= 0 && t[by]! > since + 1) return true;
  const on = layout.stepWhile[j]!;
  if (on >= 0 && t[on]! > since + 1) return true;
  const of = layout.stepOf[j]!;
  return of !== null && (t[layout.stepAt[of[0]]!]! > since || t[layout.stepAt[of[1]]!]! > since);
}

/** The second pass (see the header): the record's stepping fields, their live values on the stack from `base`. */
function steps(kept: Kept, layout: Layout, base: number, o: Fields | undefined, hooks: RecordDiffHooks): Fields | undefined {
  const at = layout.stepAt;
  const vals = kept.v;
  const ticks = walk.ticks;
  // (A client some states behind: see the header.)
  const since = walk.base;
  const lag = walk.now - since > 1;
  for (let j = 0; j < at.length; j++) {
    const p = at[j]!;
    const n = live64[base + j]!;
    // (A number, mostly; what is none was kept aside.)
    const b: Plain = n === n || odd.size === 0 || !odd.has(base + j) ? n : odd.get(base + j)!;
    const a = vals[p];
    const bit = layout.stepBit[j]!;
    let want = a;
    // (One that rests takes no step: it was held where it was, and stays until it is next sent. And one whose step
    // did not move it is not asked again while the record stands as it did: `Kept.q`.)
    const asked = ticks > 0 && ((kept.r | kept.q) & bit) === 0;
    flag8[base + j] = asked ? ASKED : 0;
    if (asked) {
      const by = layout.stepBy[j]!;
      const on = layout.stepWhile[j]!;
      const of = layout.stepOf[j]!;
      const going = on === -1 ? true : on < 0 ? false : vals[on];
      if (of !== null && ticks > 1) {
        // (Along a path, several ticks at once: each tick's own distance, as its axes take them.)
        if (typeof a === "number" && going) want = alongTicks(kept, layout, base, of, a, ticks);
      } else {
        // (Along a path: its axes as they were — kept aside below as each took its own step — and as they are now.)
        const moves = of ? pathOf(was64[base + of[0]], was64[base + of[1]], vals[at[of[0]]!], vals[at[of[1]]!]) : by < 0 ? undefined : vals[by];
        want = stepped(layout.rules[p]!.step!, a, moves, going, ticks);
      }
    }
    // What the client had here before the tick, for a step that follows and reads it.
    was64[base + j] = typeof a === "number" ? a : Number.NaN;
    const slack = layout.slack[p]!;
    // (Only a record of which something was said since the base has a field to force.)
    const forced = lag && kept.m > since && (kept.r & bit) === 0 && kept.t !== null && behind(layout, j, kept.t, since);
    let sent: PatchNode;
    if (forced) {
      // (Said whatever its step makes of it: at its precision, like anything said.)
      if (slack !== 0 && typeof b === "number" && b === b) sent = vals[p] = rounded(b, layout.scale[p]!);
      else sent = hooks.setAt(vals, p, b, undefined);
    } else {
      if (want === b || (want !== want && b !== b)) {
        if (a !== b) {
          vals[p] = b;
          kept.q &= ~(bit | layout.stepDeps[j]!);
        } else if (asked) kept.q |= bit;
        continue;
      }
      if (slack !== 0 && typeof b === "number" && typeof want === "number" && b === b) {
        // Where the client's own step takes it is near enough: it holds that.
        if (Math.abs(b - want) <= slack) {
          if (a !== want) {
            vals[p] = want;
            kept.q &= ~(bit | layout.stepDeps[j]!);
          } else if (asked) kept.q |= bit;
          continue;
        }
        sent = vals[p] = rounded(b, layout.scale[p]!);
      } else sent = hooks.setAt(vals, p, b, undefined);
    }
    kept.q &= ~(bit | layout.stepDeps[j]!);
    flag8[base + j] = flag8[base + j]! | SENT;
    if (walk.now !== 0) stamp(kept, p);
    // Sent where the client had it already: its step would have moved it, and it did not move. It rests from here
    // on, on both sides, until it is sent anywhere else. (What is no number never rests: no step moves it.)
    if (typeof sent !== "number") kept.r &= ~bit;
    else if (ticks > 0) kept.r = sent === a ? kept.r | bit : kept.r & ~bit;
    (o ??= {})[layout.keys[p]!] = (kept.r & bit) !== 0 ? { s: sent as number } : sent;
  }
  return o;
}

/** The record read by its keys: the first pass, its stepping fields put on the stack from `base`. REORDERED: its keys are not the shadow's. */
function byKeys(kept: Kept, layout: Layout, live: Rec, base: number, hooks: RecordDiffHooks): Fields | typeof REORDERED | undefined {
  const { keys, ops, slot } = layout;
  const vals = kept.v;
  const had = keys.length;
  let o: Fields | undefined;
  let i = 0;
  for (const k in live) {
    const b = live[k];
    if (b === undefined) continue;
    if (i >= had || keys[i] !== k) return REORDERED;
    const op = ops[i]!;
    if (op === OP.Step) put(base + slot[i]!, b);
    else if (op !== OP.Skip) {
      const a = vals[i];
      if (a !== b) {
        const node = field(kept, layout, i, a, b, hooks);
        if (node !== undefined) {
          (o ??= {})[k] = node;
          if (walk.now !== 0) stamp(kept, i);
        }
      }
    }
    i++;
  }
  return i === had ? o : REORDERED;
}

/**
 * The difference between a live record and what the shadow keeps of it, by its plan (see the header), written into
 * the shadow. REORDERED: its keys are no longer the shadow's — it goes whole.
 */
export function diffRecord(kept: Kept, live: Rec, hooks: RecordDiffHooks): ObjectPatch | typeof REORDERED | undefined {
  if (kept.of !== live) kept.of = live;
  const layout = kept.l!;
  const stepping = layout.stepAt.length;
  if (walk.top + stepping > live64.length) room(stepping);
  const base = walk.top;
  walk.top = base + stepping;
  let o = byKeys(kept, layout, live, base, hooks);
  // (Something of the record changed: any of its steps may move it now.)
  if (o !== undefined) kept.q = 0;
  if (o !== REORDERED && stepping > 0) o = steps(kept, layout, base, o, hooks);
  if (odd.size > 0) for (let j = base; j < walk.top; j++) odd.delete(j);
  walk.top = base;
  return o === REORDERED ? REORDERED : o ? { o } : undefined;
}
