/**
 * A state's delta (docs/plan D1; the network spike's recommendation 2): what
 * changed between the state a server last sent a client and the state now, as
 * plain data, and the way to make the client's copy the same again — in
 * place, so every record the client holds stays the object it was.
 *
 * The server keeps, for each client, a **shadow** (`shadowOf`): the state as
 * that client has it. `diffInto(shadow, live)` walks the live state against
 * it, writes every difference into the shadow (it is the client's copy
 * again) and answers the patch that does the same to the copy itself
 * (net/delta-apply.ts `applyPatch`), or null when nothing changed. Nothing is
 * allocated for what did not change, and the patch shares nothing with the
 * live state: what it carries is a copy.
 *
 * A shadow is the server's own and never travels, so it is kept in a shape
 * that is quick to compare a live state with: each object as its keys and its
 * values side by side, in order (`Kept`). One walk of the live object's keys
 * then reads the shadow by place — no key is looked up in it. That walk is
 * what a tick costs (about 10 ns a field: nothing generic is quicker — a
 * record whose shape is known ahead is read by name instead, three times as
 * fast: net/delta-record.ts, net/walkers.ts), so the first thing a **plan**
 * (net/delta-plan.ts) does for it is to say which fields are not walked at
 * all:
 *
 * - a field the client is **not sent** (the server's own: a bot's mind) is
 *   passed over, and the client's copy has it at rest, or not at all;
 * - a field that **moves by itself** (a clock, a timer, a place at its speed:
 *   sim/field-steps.ts) is held against where its step takes the client's
 *   own, over the ticks gone by since the client's state (`ticks`): met
 *   there, it is not in the patch — the client takes the step itself. One
 *   that did not move at all is sent as the value the client already has,
 *   which no patch says otherwise: by that both ends know it **rests**, and
 *   neither steps it again until it is next sent (a timer that stopped, a
 *   body remembered where it was last seen with the speed it had);
 * - a field with a **precision** is sent when the client's has come more
 *   than half a step from it, rounded: the shadow holds what the client
 *   holds, not the truth.
 *
 * With no plan a state is plain data, and every field is compared and sent to
 * the bit: what this module did before it knew of plans.
 *
 * A patch node is one of:
 *
 * - a number, a string, a boolean, null: the value is now this;
 * - `{ s: value }`: it is now this object or array (a copy), whatever it was;
 * - `{ o: { key: node … }, d?: [keys] }`: an object — its keys that changed,
 *   and those it no longer has;
 * - `{ a: [index, node, …], n?: length }`: a list, by place — its places that
 *   changed, in rising order, and its length when that changed;
 * - `{ k: "id" | "uid", l: [keys], u: [key, node, …] }`: a list of records
 *   told apart by a number of their own, whose members or order changed —
 *   the keys in their new order, and each record that changed or is new;
 * - `{ w: value }`, at the root only: the whole value is now this.
 *
 * Equality is the canonical hash's (sim/hash.ts): −0 is 0, NaN is NaN, a key
 * whose value is `undefined` is not there — and an object's keys come in the
 * same order (the hash walks them as they were written). An object is
 * changed in place while that keeps its keys in the live one's order: keys
 * gone, keys new at its end. One whose keys come in another order is another
 * object in the live state too (a record made afresh), and is sent whole; so
 * is a record with a plan whose keys changed at all. A patch survives a JSON
 * round trip, and the wire (net/wire/).
 */
import { clonePlain } from "../sim/snapshot";
import { NO_VIEW, OP, planOf, type Layout, type Nest, type Plan, type View } from "./delta-plan";
import { diffRecord, letGo, VERIFY, walk } from "./delta-record";

export { applyPatch, rosterChanged } from "./delta-apply";

export type Plain = null | boolean | number | string | Plain[] | { [key: string]: Plain };
type Rec = { [key: string]: Plain };

/** The value is now this object or array. */
export interface SetNode {
  readonly s: Plain;
}

/** An object's keys that changed, and those it no longer has. */
export interface ObjectPatch {
  readonly o: { [key: string]: PatchNode };
  readonly d?: string[];
}

/** A list's places that changed (index, node, …), and its length when that changed. */
export interface ArrayPatch {
  readonly a: (number | PatchNode)[];
  readonly n?: number;
}

/** A list of records told apart by `k`, whose members or order changed: the keys in their new order, and each record that changed or is new (key, node, …). */
export interface KeyedPatch {
  readonly k: "id" | "uid";
  readonly l: number[];
  readonly u: (number | PatchNode)[];
}

export type PatchNode = null | boolean | number | string | SetNode | ObjectPatch | ArrayPatch | KeyedPatch;

/** The whole value is now this (a root whose keys came in another order: it cannot be replaced, so it is refilled). */
export interface WholePatch {
  readonly w: { [key: string]: Plain };
}

/** A patch of a whole state: its root is an object. */
export type StatePatch = ObjectPatch | WholePatch;

/**
 * An object as a shadow keeps it: its keys and its values side by side, in the object's own order (a key whose value
 * is `undefined` is left out, as the hash leaves it out). A value is a primitive, a list of values, or another `Kept`.
 * `l`: its plan laid over those keys (null: it has none — plain data).
 */
export class Kept {
  /** Of its fields that move by themselves, those that rest (a bit each, by the step's order in its plan: net/delta-record.ts). */
  r = 0;
  /** A record with a walker: the walks left before it is next read by its keys (net/delta-record.ts). */
  c = 0;

  constructor(
    public k: readonly string[],
    public v: unknown[],
    public l: Layout | null,
    /** The live object it was last held against: a list whose members are still those very objects, each in its place, has the roster it had. */
    public of: object,
  ) {}
}

/** A state as a client has it, in the server's keeping (see the header): made by `shadowOf`, changed by `diffInto` alone. */
export type Shadow = Kept;

/** `v` to `scale` steps to the unit (a power of two): the nearest of them. */
export const rounded = (v: number, scale: number): number => Math.round(v * scale) / scale;

/** An object with no plan, as a shadow keeps it. */
function keepPlain(value: Rec): Kept {
  const k: string[] = [];
  const v: unknown[] = [];
  for (const key in value) {
    const item = value[key];
    if (item === undefined) continue;
    k.push(key);
    v.push(keep(item, undefined));
  }
  return new Kept(k, v, null, value);
}

/** A record with a plan, as a shadow keeps it: as the client holds it — what it is not sent at rest (or not there: kept as `undefined`), what has a precision rounded. */
function keepRecord(value: Rec, plan: Plan): Kept {
  const keys: string[] = [];
  for (const key in value) if (value[key] !== undefined) keys.push(key);
  const layout = plan.layout(keys);
  const { ops, rules, nests, scale } = layout;
  const v: unknown[] = [];
  for (let i = 0; i < keys.length; i++) {
    const item = value[keys[i]!]!;
    const op = ops[i]!;
    if (op === OP.Skip) v.push(rules[i]!.rest?.(item));
    else if (scale[i] !== 0 && typeof item === "number" && item === item) v.push(rounded(item, scale[i]!));
    else v.push(keep(item, nests[i]));
  }
  // (One place past the last, kept empty: where a walker reads what the record has no field for — `Layout.at`.)
  v.push(undefined);
  const kept = new Kept(layout.keys, v, layout, value);
  // (Each read by its keys in its own turn, not all in one tick.)
  kept.c = 1 + (turn++ % VERIFY);
  return kept;
}

let turn = 0;

/** `value` as a shadow keeps it: a copy, sharing nothing with it. `nest`: what is known of it (its plan, its members'). */
function keep(value: Plain, nest: Nest | undefined): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const out = new Array<unknown>(value.length);
    const member = nest?.member;
    for (let i = 0; i < value.length; i++) out[i] = keep(value[i] ?? null, member);
    return out;
  }
  const plan = nest?.one ? planOf(nest.one, value, walk.view) : null;
  return plan ? keepRecord(value, plan) : keepPlain(value);
}

/**
 * A shadow of `state`: what a client that was just sent it whole has. `plan`: the state's plan (absent: it is plain
 * data, kept and sent to the bit); `whose`: the client it is for.
 */
export function shadowOf(state: object, plan?: Plan, whose: View = NO_VIEW): Shadow {
  walk.view = whose;
  try {
    return keep(state as Rec, plan ? { one: plan } : undefined) as Kept;
  } finally {
    walk.view = NO_VIEW;
  }
}

/**
 * What a shadow holds, as plain data: the state as its client has it — what `diffInto` keeps it equal to, what a
 * client sent the state whole is sent (a field it is not sent at rest or not there, one with a precision rounded).
 */
export function plainOf(shadow: unknown): unknown {
  if (Array.isArray(shadow)) return shadow.map(plainOf);
  if (!(shadow instanceof Kept)) return shadow;
  const out: { [key: string]: unknown } = {};
  const { k, v } = shadow;
  // (A field kept as `undefined` is one the client does not have at all.)
  for (let i = 0; i < k.length; i++) if (v[i] !== undefined) out[k[i]!] = plainOf(v[i]);
  return out;
}

/** What `diffObject` answers for a live object the shadow cannot take in place (its keys came in another order; a record with a plan whose keys changed): it goes whole. */
export const REORDERED = Symbol("reordered");

/** `b` kept anew at `holder[index]`, and the node that sets it in the client's copy. */
export function setAt(holder: unknown[], index: number, b: Plain, nest: Nest | undefined): PatchNode {
  if (b === null || typeof b !== "object") {
    holder[index] = b;
    return b;
  }
  const kept = keep(b, nest);
  holder[index] = kept;
  // (Under a plan the copy is what the client may hold — the shadow says; with none, the value itself.)
  return { s: nest ? (plainOf(kept) as Plain) : clonePlain(b) };
}

/** The difference between `a` (what the shadow holds at `holder[index]`) and `b` (the live value), written into the holder. */
export function diffSlot(holder: unknown[], index: number, a: unknown, b: Plain, nest: Nest | undefined): PatchNode | undefined {
  if (b === null || typeof b !== "object") {
    // (NaN is NaN: the one value that is not itself.)
    if (a === b || (b !== b && a !== a)) return undefined;
    holder[index] = b;
    return b;
  }
  if (Array.isArray(b)) {
    if (Array.isArray(a)) return diffArray(a, b, nest?.member);
  } else if (a instanceof Kept) {
    const node = a.l === null ? diffObject(a, b) : diffRecord(a, b);
    if (node !== REORDERED) return node;
  }
  // Another kind of thing than it was, or an object whose keys turned: whole.
  return setAt(holder, index, b, nest);
}

/**
 * The difference between a live object and what the shadow keeps of it, written into the shadow in place. The usual
 * tick — the same keys in the same order — is this one walk; anything else is `reshape`'s.
 */
function diffObject(kept: Kept, live: Rec): ObjectPatch | typeof REORDERED | undefined {
  if (kept.of !== live) kept.of = live;
  const keys = kept.k;
  const vals = kept.v;
  const had = keys.length;
  let o: { [key: string]: PatchNode } | undefined;
  let i = 0;
  for (const k in live) {
    const b = live[k];
    if (b === undefined) continue;
    if (i >= had || keys[i] !== k) return reshape(kept, live, o);
    const a = vals[i];
    if (a !== b) {
      const node = diffSlot(vals, i, a, b, undefined);
      if (node !== undefined) (o ??= {})[k] = node;
    }
    i++;
  }
  if (i !== had) return reshape(kept, live, o);
  return o ? { o } : undefined;
}

/**
 * `diffObject` for an object whose keys are no longer the shadow's, one for one. Its lost keys are taken out and its
 * new keys put at its end, in place, when that leaves its keys in the live object's order; REORDERED when it would
 * not (the shadow is then left as it was but for values already brought up to date: its holder replaces it). `o`:
 * what the walk that found this out had already written.
 */
function reshape(kept: Kept, live: Rec, o: { [key: string]: PatchNode } | undefined): ObjectPatch | typeof REORDERED {
  const keys = kept.k;
  const vals = kept.v;
  const had = keys.length;
  const k2: string[] = [];
  const v2: unknown[] = [];
  /** How far along the shadow's keys the live object's have come. */
  let at = 0;
  let fresh = false;
  for (const k in live) {
    const b = live[k];
    if (b === undefined) continue;
    let j = at;
    while (j < had && keys[j] !== k) j++;
    if (j < had) {
      // A key both have: no new key came before it (new ones go to the end), and what the shadow has between the
      // last one and it is gone from the live object.
      if (fresh) return REORDERED;
      for (let gone = at; gone < j; gone++) if (live[keys[gone]!] !== undefined) return REORDERED;
      at = j + 1;
      const a = vals[j];
      if (a !== b) {
        const node = diffSlot(vals, j, a, b, undefined);
        if (node !== undefined) (o ??= {})[k] = node;
      }
      k2.push(k);
      v2.push(vals[j]);
    } else {
      // Not among what is left of the shadow's keys: new — or one it has further back (the keys turned).
      if (keys.indexOf(k) >= 0) return REORDERED;
      fresh = true;
      k2.push(k);
      v2.push(undefined);
      (o ??= {})[k] = setAt(v2, v2.length - 1, b, undefined);
    }
  }
  let d: string[] | undefined;
  for (let j = 0; j < had; j++) if (live[keys[j]!] === undefined) (d ??= []).push(keys[j]!);
  kept.k = k2;
  kept.v = v2;
  return d ? { o: o ?? {}, d } : { o: o ?? {} };
}

/** The number a kept record is told apart by (`key`: mostly its first), or undefined: no record, or it has none. */
function idOf(kept: unknown, key: "id" | "uid"): unknown {
  if (!(kept instanceof Kept)) return undefined;
  const { k, v } = kept;
  const at = k[0] === key ? 0 : k.indexOf(key);
  return at < 0 ? undefined : v[at];
}

/**
 * The number a list's records are told apart by, read off what the shadow keeps of its first: `id` (soldiers,
 * entities, pings) or `uid` (items); null: none (a list of numbers, of points, of records with no number of their own).
 */
function keyOf(first: unknown): "id" | "uid" | null {
  if (typeof idOf(first, "id") === "number") return "id";
  return typeof idOf(first, "uid") === "number" ? "uid" : null;
}

/** Do the shadow's list and the live one hold the same records in the same order, by `key`? */
function sameRoster(shadow: unknown[], live: Plain[], key: "id" | "uid"): boolean {
  const n = live.length;
  if (shadow.length !== n) return false;
  const byId = key === "id";
  for (let i = 0; i < n; i++) {
    const b = live[i];
    if (b === null || typeof b !== "object" || Array.isArray(b)) return false;
    // (By name: a field read by a key that varies is the slow way to read one.)
    const id = byId ? b.id : b.uid;
    const kept = shadow[i];
    if (typeof id !== "number" || !(kept instanceof Kept)) return false;
    // (Its number is mostly its first field.)
    if (kept.v[0] !== id || kept.k[0] !== key) if (idOf(kept, key) !== id) return false;
  }
  return true;
}

/** A list whose members or order changed, record by record; undefined when its records cannot be told apart by `key`. */
function diffKeyed(shadow: unknown[], live: Plain[], key: "id" | "uid", member: Nest | undefined): KeyedPatch | undefined {
  const old = new Map<number, Kept>();
  for (const kept of shadow) {
    const id = idOf(kept, key);
    if (typeof id !== "number" || old.has(id)) return undefined;
    old.set(id, kept as Kept);
  }
  const n = live.length;
  const l = new Array<number>(n);
  const seen = new Set<number>();
  for (let i = 0; i < n; i++) {
    const b = live[i];
    if (b === null || typeof b !== "object" || Array.isArray(b)) return undefined;
    const id = b[key];
    if (typeof id !== "number" || seen.has(id)) return undefined;
    seen.add(id);
    l[i] = id;
  }
  const u: (number | PatchNode)[] = [];
  const next = new Array<unknown>(n);
  for (let i = 0; i < n; i++) {
    const b = live[i] as Rec;
    const was = old.get(l[i]!);
    const node = was ? (was.l === null ? diffObject(was, b) : diffRecord(was, b)) : REORDERED;
    if (node !== REORDERED) {
      if (node) u.push(l[i]!, node);
      next[i] = was;
    } else u.push(l[i]!, setAt(next, i, b, member));
  }
  shadow.length = n;
  for (let i = 0; i < n; i++) shadow[i] = next[i];
  return { k: key, l, u };
}

/** Are the list's members the very objects the shadow's were last held against, each in its place? (A list of records nobody came to or left, in a state that is the sim's own.) */
function sameObjects(shadow: unknown[], live: Plain[]): boolean {
  const n = live.length;
  if (n === 0 || shadow.length !== n) return false;
  for (let i = 0; i < n; i++) {
    const kept = shadow[i];
    if (!(kept instanceof Kept) || kept.of !== live[i]) return false;
  }
  return true;
}

/** The difference between a live list and the shadow's, written into it; `member`: what is known of its members. */
function diffArray(shadow: unknown[], live: Plain[], member: Nest | undefined): PatchNode | undefined {
  const n = live.length;
  const m = shadow.length;
  if (sameObjects(shadow, live)) {
    // The same records where they were: each is walked in its place, and none is asked its number.
    let a: (number | PatchNode)[] | undefined;
    for (let i = 0; i < n; i++) {
      const kept = shadow[i] as Kept;
      const b = live[i] as Rec;
      let node: PatchNode | typeof REORDERED | undefined = kept.l === null ? diffObject(kept, b) : diffRecord(kept, b);
      if (node === REORDERED) node = setAt(shadow, i, b, member);
      if (node !== undefined) (a ??= []).push(i, node);
    }
    return a ? { a } : undefined;
  }
  // Records that came, went or changed places are matched by their own number: each stays the object it was.
  const key = n > 0 && m > 0 ? keyOf(shadow[0]) : null;
  if (key !== null && !sameRoster(shadow, live, key)) {
    const keyed = diffKeyed(shadow, live, key, member);
    if (keyed) return keyed;
  }
  let a: (number | PatchNode)[] | undefined;
  const common = n < m ? n : m;
  for (let i = 0; i < common; i++) {
    const was = shadow[i];
    const b = live[i] ?? null;
    if (was === b) continue;
    const node = diffSlot(shadow, i, was, b, member);
    if (node !== undefined) (a ??= []).push(i, node);
  }
  for (let i = common; i < n; i++) (a ??= []).push(i, setAt(shadow, i, live[i] ?? null, member));
  if (m > n) shadow.length = n;
  if (m === n) return a ? { a } : undefined;
  return { a: a ?? [], n };
}

/**
 * Make `shadow` the client's copy of `live` again, in place, and answer what changed: the patch that does the same to
 * the copy the client holds (`applyPatch`, told the same `gone`), or null when there is nothing to say. `gone`: the
 * ticks gone by since the state the shadow holds — what moves by itself has taken that many steps in the client's
 * copy (0: none — no tick was made, or the shadow has no plan); `whose`: the client it is for, as `shadowOf` was told.
 */
export function diffInto(shadow: Shadow, live: object, gone = 0, whose: View = NO_VIEW): StatePatch | null {
  walk.ticks = gone;
  walk.view = whose;
  try {
    const node = shadow.l === null ? diffObject(shadow, live as Rec) : diffRecord(shadow, live as Rec);
    if (node !== REORDERED) return node ?? null;
    // The root's own keys turned: it cannot be replaced, so it is kept anew and sent whole.
    const fresh = keep(live as Rec, shadow.l ? { one: shadow.l.plan } : undefined) as Kept;
    shadow.k = fresh.k;
    shadow.v = fresh.v;
    shadow.l = fresh.l;
    shadow.r = fresh.r;
    shadow.c = fresh.c;
    return { w: (fresh.l ? plainOf(fresh) : clonePlain(live)) as Rec };
  } finally {
    walk.ticks = 0;
    walk.view = NO_VIEW;
    walk.top = 0;
    walk.marks = 0;
    if (walk.peak > 0) letGo();
  }
}
