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
 * what a tick costs (about 10 ns a field: nothing quicker was found —
 * net/delta-record.ts), so the first thing a **plan** (net/delta-plan.ts)
 * does for it is to say which fields are not walked at all:
 *
 * - a field the client is **not sent** (the server's own: a bot's mind) is
 *   passed over, and the client's copy has it at rest, or not at all;
 * - a field that **moves by itself** (a clock, a timer, a place at its speed:
 *   sim/field-steps.ts) is held against where its step takes the client's
 *   own, over the ticks gone by since the client's state (`ticks`): met
 *   there, it is not in the patch — the client takes the step itself. One
 *   that did not move at all is sent as the value the client already has,
 *   with a mark (`{ s: value }`): it **rests**, and neither end steps it
 *   again until it is next sent without the mark (a timer that stopped, a
 *   body remembered where it was last seen with the speed it had);
 * - a field with a **precision** is sent when the client's has come more
 *   than half a step from it, rounded: the shadow holds what the client
 *   holds, not the truth.
 *
 * With no plan a state is plain data, and every field is compared and sent to
 * the bit: what this module did before it knew of plans.
 *
 * **A client that is some states behind** (its states come as datagrams, and
 * the newest it is known to hold is an older one: net/delta-since.ts). The
 * shadow still moves on a state at a time — it is what a client holds that
 * was handed every state — but each walk is told the number of the state it
 * makes (`now`) and of the one the client is known to hold (`base`), and
 * stamps what it changes with `now`: a field, a record made anew, a list
 * whose members changed. `since(shadow, base)` then gathers everything
 * stamped after `base` into one patch, which brings a client that holds the
 * base — or any state after it — to the state the shadow holds.
 *
 * A patch node is one of:
 *
 * - a number, a string, a boolean, null: the value is now this;
 * - `{ s: value }`: it is now this object or array (a copy), whatever it was
 *   — or, of a field that moves by itself, this number, and it rests;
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
import { diffRecord, walk } from "./delta-record";
import { fast } from "./fast";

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
  /** Of those, the ones whose step is known not to move them as the record stands: not asked again until something of it changes. */
  q = 0;
  /** The state each of its fields was last said in, by place (see the header: stamps); null: none since stamps were kept. */
  t: number[] | null = null;
  /** The newest of those, of its own fields and of everything under it; and the state it was made in (a client that holds an older one is sent it whole). */
  m = 0;
  born = 0;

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

/** What is stamped of a list in a shadow (see the header): the state each place that holds no record was last said in, the state its members or its length last changed in, and the one it was made in. */
export interface ListStamps {
  t: number[] | null;
  shaped: number;
  born: number;
}

/** The stamps of the shadows' lists that have any (a list is an array, and carries nothing of its own). */
export const listStamps = new WeakMap<unknown[], ListStamps>();

function stampsOf(list: unknown[]): ListStamps {
  let stamps = listStamps.get(list);
  if (!stamps) listStamps.set(list, (stamps = { t: null, shaped: 0, born: 0 }));
  return stamps;
}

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
  return fresh(new Kept(k, v, null, value));
}

/** A record kept anew: made in the state the walk is making. */
function fresh(kept: Kept): Kept {
  if (walk.now !== 0) kept.born = kept.m = walk.now;
  return kept;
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
  return fresh(new Kept(layout.keys, v, layout, value));
}

/** `value` as a shadow keeps it: a copy, sharing nothing with it. `nest`: what is known of it (its plan, its members'). */
function keep(value: Plain, nest: Nest | undefined): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const out = new Array<unknown>(value.length);
    const member = nest?.member;
    for (let i = 0; i < value.length; i++) out[i] = keep(value[i] ?? null, member);
    if (walk.now !== 0) stampsOf(out).born = walk.now;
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
  // (What a client keeps and reads all day: an ordinary object, however it was made — net/fast.ts.)
  return fast(out, k.length);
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
      if (node !== undefined) {
        (o ??= {})[k] = node;
        if (walk.now !== 0) stamp(kept, i);
      }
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
  // (Its keys are others now: to a client that holds an older state it is a record made anew.)
  if (walk.now !== 0) {
    kept.t = null;
    kept.born = kept.m = walk.now;
  }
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
  if (walk.now !== 0) stampsOf(shadow).shaped = walk.now;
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
  // (Stamps are kept: each place said, and the list's length when that changed.)
  const stamps = walk.now !== 0 ? stampsOf(shadow) : null;
  for (let i = common; i < n; i++) shadow.push(undefined);
  for (let i = 0; i < n; i++) {
    const was = shadow[i];
    const b = live[i] ?? null;
    if (i < common && was === b) continue;
    const node = i < common ? diffSlot(shadow, i, was, b, member) : setAt(shadow, i, b, member);
    if (node === undefined) continue;
    (a ??= []).push(i, node);
    if (stamps) (stamps.t ??= [])[i] = walk.now;
  }
  if (m > n) shadow.length = n;
  if (m === n) return a ? { a } : undefined;
  if (stamps) stamps.shaped = walk.now;
  return { a: a ?? [], n };
}

/**
 * Make `shadow` the client's copy of `live` again, in place, and answer what changed: the patch that does the same to
 * the copy the client holds (`applyPatch`, told the same `gone`), or null when there is nothing to say. `gone`: the
 * ticks gone by since the state the shadow holds — what moves by itself has taken that many steps in the client's
 * copy (0: none — no tick was made, or the shadow has no plan); `whose`: the client it is for, as `shadowOf` was told.
 *
 * `now`, `base`: for a client that may be some states behind (see the header) — the number of the state this walk
 * makes, and of the newest one the client is known to hold. What the walk changes is stamped `now`, and
 * `since(shadow, base)` (net/delta-since.ts) is the patch for that client; the patch answered here is still the one
 * for a client that holds the state before this. `now` 0: nothing is stamped (every client holds the state before).
 */
export function diffInto(shadow: Shadow, live: object, gone = 0, whose: View = NO_VIEW, now = 0, base = 0): StatePatch | null {
  walk.ticks = gone;
  walk.view = whose;
  walk.now = now;
  walk.base = now === 0 ? 0 : Math.min(base, now - 1);
  try {
    const node = shadow.l === null ? diffObject(shadow, live as Rec) : diffRecord(shadow, live as Rec);
    if (node !== REORDERED) return node ?? null;
    // The root's own keys turned: it cannot be replaced, so it is kept anew and sent whole.
    const fresh = keep(live as Rec, shadow.l ? { one: shadow.l.plan } : undefined) as Kept;
    shadow.k = fresh.k;
    shadow.v = fresh.v;
    shadow.l = fresh.l;
    shadow.r = fresh.r;
    shadow.q = fresh.q;
    shadow.t = fresh.t;
    shadow.m = fresh.m;
    shadow.born = fresh.born;
    return { w: (fresh.l ? plainOf(fresh) : clonePlain(live)) as Rec };
  } finally {
    walk.ticks = 0;
    walk.view = NO_VIEW;
    walk.top = 0;
    walk.now = 0;
    walk.base = 0;
  }
}
