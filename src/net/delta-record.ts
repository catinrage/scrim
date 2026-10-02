/**
 * The walk of a record with a plan (net/delta.ts has the walk of everything else; net/delta-plan.ts the plans): what
 * differs between the live record and what the shadow keeps of it, by what the plan says of each field.
 *
 * Two passes. **The first** takes the fields that do not move by themselves: one the client is not sent is passed
 * over; one with a precision is held to it; one that holds records goes down into them. **The second** takes the
 * fields that move by themselves, in the plan's order, each against where its step takes the client's own from the
 * record as the first pass left it (a step reads only fields that have none, or that stepped before it): met there,
 * nothing is said. One that did not move at all is sent as the value the client already has, and rests from then on,
 * on both sides (net/delta-steps.ts), until it is next sent.
 *
 * A record is read one of two ways:
 *
 * - **by its keys** (`for … in`): any record, whatever its shape — about 10 ns a field in JavaScriptCore, 14 in V8;
 * - **by its plan's walker** (net/walkers.ts, made from the sim's tables by tools/wire-walkers.ts): a function that
 *   reads each field by its name — a third of that, and little more for a record at rest, which most are. It marks
 *   the fields of the first pass that differ, and those alone are looked at; and where every field of the second is
 *   met by its step it has brought the shadow up to them itself. Where one is not, the second pass is taken the long
 *   way.
 *
 * A walker cannot see the order of a record's keys, nor a key its plan does not name: a record is read by its keys
 * every `VERIFY`th time, each in its own turn, and whenever its walker finds that a field of the server's own came or
 * went. (The sim does not turn a record's keys: this is what puts it right within a second if something ever does.)
 * Both ways say the same of the same record: tests/net-walkers.test.ts holds one against the other.
 */
import { held, NO_VIEW, OP, pathOf, stepped, WALK_STEPS, type Layout, type View } from "./delta-plan";
import { diffSlot, REORDERED, rounded, setAt, type Kept, type ObjectPatch, type PatchNode, type Plain } from "./delta";

type Rec = { [key: string]: Plain };
type Fields = { [key: string]: PatchNode };

/** A record with a walker is read by its keys once in this many walks. */
export const VERIFY = 64;

/** What a walk is made for (set by `shadowOf` and `diffInto` for as long as they run), and how far its stacks are taken. */
export const walk = {
  /** Ticks gone by since the client's state: the steps taken for it. */
  ticks: 0,
  /** Whose state it is. */
  view: NO_VIEW as View,
  /** The top of the stepping fields' stack, and of the walkers' marks (`peak`: the highest it was in this walk). */
  top: 0,
  marks: 0,
  peak: 0,
};

/**
 * The live values of the fields that move by themselves, of every record the walk is in the middle of (a stack: a
 * record's are taken off as it is left). Numbers, kept as numbers: a value that is none is NaN here and itself in `odd`.
 */
let live64 = new Float64Array(512);
/** What the client had of each before the tick (a step that follows may read it: a path's axes). */
let was64 = new Float64Array(512);
const odd = new Map<number, Plain>();
/** The fields a walker marked, of every record the walk is in the middle of (a stack), and the live value of each. */
let marked = new Int32Array(512);
const values: unknown[] = new Array<unknown>(512).fill(undefined);

function room(steps: number, fields: number): void {
  if (walk.top + steps > live64.length) {
    const grown = new Float64Array((walk.top + steps) * 2);
    grown.set(live64);
    live64 = grown;
    const olds = new Float64Array(grown.length);
    olds.set(was64);
    was64 = olds;
  }
  if (walk.marks + fields > marked.length) {
    const grown = new Int32Array((walk.marks + fields) * 2);
    grown.set(marked);
    marked = grown;
    while (values.length < grown.length) values.push(undefined);
  }
}

/** A walk is over: the live values its walkers set aside are let go. */
export function letGo(): void {
  for (let i = 0; i < walk.peak; i++) values[i] = undefined;
  walk.peak = 0;
}

/** A field of the first pass whose live value `b` is not the shadow's `a`: what the patch says of it (undefined: nothing). */
function field(kept: Kept, layout: Layout, i: number, a: unknown, b: Plain): PatchNode | undefined {
  const vals = kept.v;
  if (layout.ops[i] === OP.Round && typeof b === "number" && typeof a === "number") {
    // (Within half a step of what the client has, it keeps that.)
    const sent = held(a, b, layout.slack[i]!, layout.scale[i]!) as number;
    return sent !== a && (sent === sent || a === a) ? (vals[i] = sent) : undefined;
  }
  return diffSlot(vals, i, a, b, layout.nests[i]);
}

/** A stepping field's live value, at its place on the stack. */
function put(at: number, b: Plain): void {
  if (typeof b === "number") live64[at] = b;
  else {
    odd.set(at, b);
    live64[at] = Number.NaN;
  }
}

/** The second pass (see the header): the record's stepping fields, their live values on the stack from `base`. */
function steps(kept: Kept, layout: Layout, base: number, o: Fields | undefined): Fields | undefined {
  const at = layout.stepAt;
  const vals = kept.v;
  const ticks = walk.ticks;
  for (let j = 0; j < at.length; j++) {
    const p = at[j]!;
    const n = live64[base + j]!;
    // (A number, mostly; what is none was kept aside.)
    const b: Plain = n === n || odd.size === 0 || !odd.has(base + j) ? n : odd.get(base + j)!;
    const a = vals[p];
    const bit = layout.stepBit[j]!;
    let want = a;
    // (One that rests takes no step: it was held where it was, and stays until it is next sent.)
    if (ticks > 0 && (kept.r & bit) === 0) {
      const by = layout.stepBy[j]!;
      const on = layout.stepWhile[j]!;
      const of = layout.stepOf[j]!;
      // (Along a path: its axes as they were — kept aside below as each took its own step — and as they are now.)
      const moves = of ? pathOf(was64[base + of[0]], was64[base + of[1]], vals[at[of[0]]!], vals[at[of[1]]!]) : by < 0 ? undefined : vals[by];
      want = stepped(layout.rules[p]!.step!, a, moves, on === -1 ? true : on < 0 ? false : vals[on], ticks);
    }
    // What the client had here before the tick, for a step that follows and reads it.
    was64[base + j] = typeof a === "number" ? a : Number.NaN;
    if (want === b || (want !== want && b !== b)) {
      if (a !== b) vals[p] = b;
      continue;
    }
    const slack = layout.slack[p]!;
    let sent: PatchNode;
    if (slack !== 0 && typeof b === "number" && typeof want === "number" && b === b) {
      // Where the client's own step takes it is near enough: it holds that.
      if (Math.abs(b - want) <= slack) {
        if (a !== want) vals[p] = want;
        continue;
      }
      sent = vals[p] = rounded(b, layout.scale[p]!);
    } else sent = setAt(vals, p, b, undefined);
    (o ??= {})[layout.keys[p]!] = sent;
    // Sent where the client had it already: its step would have moved it, and it did not move. It rests from here
    // on, on both sides, until it is sent anywhere else.
    if (ticks > 0) kept.r = sent === a && typeof a === "number" ? kept.r | bit : kept.r & ~bit;
  }
  return o;
}

/** The record read by its keys: the first pass, its stepping fields put on the stack from `base`. REORDERED: its keys are not the shadow's. */
function byKeys(kept: Kept, layout: Layout, live: Rec, base: number): Fields | typeof REORDERED | undefined {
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
        const node = field(kept, layout, i, a, b);
        if (node !== undefined) (o ??= {})[k] = node;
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
export function diffRecord(kept: Kept, live: Rec): ObjectPatch | typeof REORDERED | undefined {
  if (kept.of !== live) kept.of = live;
  const layout = kept.l!;
  const vals = kept.v;
  const stepping = layout.stepAt.length;
  if (walk.top + stepping > live64.length || walk.marks + layout.at.length > marked.length) room(stepping, layout.at.length);
  const base = walk.top;
  walk.top = base + stepping;
  let o: Fields | typeof REORDERED | undefined;
  let found = -1;
  const walker = layout.walk;
  if (walker !== null) {
    // (By its keys in its turn: see the header.)
    if (--kept.c > 0) {
      // (What it sets aside is let go when the walk is over, whatever it answers.)
      if (walk.marks + layout.at.length > walk.peak) walk.peak = walk.marks + layout.at.length;
      found = walker(live, vals, layout.at, layout.keys.length, kept.r, walk.ticks, marked, values, walk.marks);
    } else kept.c = VERIFY;
  }
  if (found < 0) o = byKeys(kept, layout, live, base);
  else {
    // Read by name: only what it marked is looked at.
    const from = walk.marks;
    const n = found & (WALK_STEPS - 1);
    const { at, keys } = layout;
    const names = layout.plan.names;
    walk.marks = from + n;
    for (let q = 0; q < n; q++) {
      const i = at[marked[from + q]!]!;
      const b = values[from + q] as Plain | undefined;
      // (A field the record did not have, or has no more: its keys changed.)
      if (i === keys.length || b === undefined) {
        o = REORDERED;
        break;
      }
      const node = field(kept, layout, i, vals[i], b);
      if (node !== undefined) ((o as Fields | undefined) ??= {})[names[marked[from + q]!]!] = node;
    }
    walk.marks = from;
    // Its steps met, the shadow is up to date; else they are taken the long way, each read by its key.
    if (o !== REORDERED && found < WALK_STEPS) {
      walk.top = base;
      return o ? { o } : undefined;
    }
    for (let j = 0; j < stepping && o !== REORDERED; j++) {
      const b = live[keys[layout.stepAt[j]!]!];
      if (b === undefined) o = REORDERED;
      else put(base + j, b);
    }
    // (And a stepping field the record did not have is not there now.)
    for (const key of layout.stepless) if (live[key] !== undefined) o = REORDERED;
  }
  if (o !== REORDERED && stepping > 0) o = steps(kept, layout, base, o);
  if (odd.size > 0) for (let j = base; j < walk.top; j++) odd.delete(j);
  walk.top = base;
  return o === REORDERED ? REORDERED : o ? { o } : undefined;
}
