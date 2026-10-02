/**
 * A state's delta (docs/plan D1; the network spike's recommendation 2): what
 * changed between the state a server last sent a client and the state now, as
 * plain data, and the way to make the client's copy the same again — in
 * place, so every record the client holds stays the object it was.
 *
 * The server keeps, for each client, a **shadow**: a copy of the state as that
 * client last had it. `diffInto(shadow, live)` walks the two together, writes
 * every difference into the shadow (it is the live state's equal again) and
 * answers the patch that does the same to the client's copy, or null when
 * nothing changed. Nothing is allocated for what did not change, and the
 * patch shares nothing with the live state: what it carries is a copy.
 *
 * `applyPatch(state, patch)` is the client's half. It writes into the records
 * it finds: a soldier, an entity or an item that is still there is the same
 * object afterwards (matched by its `id` or `uid` when the list's members or
 * their order changed, by its place when they did not), as it is in a sim
 * that is stepped — so what a client system keeps a hold of stays current.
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
 * object in the live state too (a record made afresh), and is sent whole.
 * A patch survives a JSON round trip.
 */
import { clonePlain } from "../sim/snapshot";

type Plain = null | boolean | number | string | Plain[] | { [key: string]: Plain };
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

/** The number a list's records are told apart by, read off one of them: `id` (soldiers, entities, pings) or `uid` (items); null: none. */
function keyOf(first: Plain | undefined): "id" | "uid" | null {
  if (first === null || typeof first !== "object" || Array.isArray(first)) return null;
  if (typeof first.id === "number") return "id";
  return typeof first.uid === "number" ? "uid" : null;
}

/** The value at `holder[key]` is now `b`, whole. */
function replace(holder: Rec | Plain[], key: string | number, b: Plain): SetNode {
  (holder as Rec)[key] = clonePlain(b);
  return { s: clonePlain(b) };
}

/** The difference between `a` (the shadow's value at `holder[key]`) and `b` (the live one), written into the holder. */
function diffSlot(holder: Rec | Plain[], key: string | number, a: Plain | undefined, b: Plain): PatchNode | undefined {
  if (b === null || typeof b !== "object") {
    // (NaN is NaN: the one value that is not itself.)
    if (a === b || (b !== b && a !== a)) return undefined;
    (holder as Rec)[key] = b;
    return b;
  }
  if (a === null || a === undefined || typeof a !== "object") return replace(holder, key, b);
  if (Array.isArray(b)) return Array.isArray(a) ? diffArray(a, b) : replace(holder, key, b);
  if (Array.isArray(a)) return replace(holder, key, b);
  const node = diffObject(a, b);
  return node === REORDERED ? replace(holder, key, b) : node;
}

/** What `diffObject` answers for a live object whose keys come in an order the shadow cannot take in place: it goes whole. */
const REORDERED = Symbol("reordered");

/** The keys of the shadows being walked, one object's after another's (each walk takes its own stretch and gives it back): no list is made per object. */
const keyStack: string[] = [];

/**
 * The difference between two objects, written into the shadow in place — its values changed, its lost keys taken
 * out, its new keys put at its end — when that leaves its keys in the live object's order; REORDERED when it would
 * not (the shadow is then left half done: its holder replaces it).
 */
function diffObject(shadow: Rec, live: Rec): ObjectPatch | typeof REORDERED | undefined {
  const base = keyStack.length;
  for (const k in shadow) keyStack.push(k);
  const had = keyStack.length - base;
  let o: { [key: string]: PatchNode } | undefined;
  /** How many of the shadow's keys the live object's have come past, in the shadow's order. */
  let at = 0;
  let passed = 0;
  let fresh = false;
  for (const k in live) {
    const b = live[k];
    if (b === undefined) continue;
    const a = shadow[k];
    if (a === undefined) fresh = true;
    else {
      // A key both have: it comes after the ones before it in the shadow too (what lies between is gone from the
      // live object), and no new key came before it (new ones go to the shadow's end).
      while (at < had && keyStack[base + at] !== k && live[keyStack[base + at]!] === undefined) at++;
      if (fresh || at >= had || keyStack[base + at] !== k) {
        keyStack.length = base;
        return REORDERED;
      }
      at++;
      passed++;
      if (a === b) continue;
    }
    const node = diffSlot(shadow, k, a, b);
    if (node !== undefined) (o ??= {})[k] = node;
  }
  if (passed === had) {
    keyStack.length = base;
    return o ? { o } : undefined;
  }
  // Keys the live object no longer has (or holds as `undefined`).
  const d: string[] = [];
  for (let i = 0; i < had; i++) {
    const k = keyStack[base + i]!;
    if (live[k] !== undefined) continue;
    delete shadow[k];
    d.push(k);
  }
  keyStack.length = base;
  return { o: o ?? {}, d };
}

/** Do two lists hold the same records in the same order, by `key`? */
function sameRoster(shadow: Plain[], live: Plain[], key: "id" | "uid"): boolean {
  const n = live.length;
  if (shadow.length !== n) return false;
  for (let i = 0; i < n; i++) {
    const a = shadow[i];
    const b = live[i];
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
    if ((a as Rec)[key] !== (b as Rec)[key]) return false;
  }
  return true;
}

/** Each record's key, when every member is a record with a number of its own that no other has; else null. */
function keysOf(list: Plain[], key: "id" | "uid"): Map<number, Rec> | null {
  const by = new Map<number, Rec>();
  for (const r of list) {
    if (r === null || typeof r !== "object" || Array.isArray(r)) return null;
    const id = r[key];
    if (typeof id !== "number" || by.has(id)) return null;
    by.set(id, r);
  }
  return by;
}

/** A list whose members or order changed, record by record; undefined when its records cannot be told apart by `key`. */
function diffKeyed(shadow: Plain[], live: Plain[], key: "id" | "uid"): KeyedPatch | undefined {
  const old = keysOf(shadow, key);
  if (!old || !keysOf(live, key)) return undefined;
  const n = live.length;
  const l = new Array<number>(n);
  const u: (number | PatchNode)[] = [];
  const next = new Array<Plain>(n);
  for (let i = 0; i < n; i++) {
    const b = live[i] as Rec;
    const id = b[key] as number;
    l[i] = id;
    const was = old.get(id);
    const node = was ? diffObject(was, b) : REORDERED;
    if (node !== REORDERED) {
      if (node) u.push(id, node);
      next[i] = was!;
    } else {
      next[i] = clonePlain(b);
      u.push(id, { s: clonePlain(b) });
    }
  }
  shadow.length = n;
  for (let i = 0; i < n; i++) shadow[i] = next[i]!;
  return { k: key, l, u };
}

function diffArray(shadow: Plain[], live: Plain[]): PatchNode | undefined {
  const n = live.length;
  const m = shadow.length;
  // Records that came, went or changed places are matched by their own number: each stays the object it was.
  const key = n > 0 && m > 0 ? keyOf(live[0]) : null;
  if (key !== null && !sameRoster(shadow, live, key)) {
    const keyed = diffKeyed(shadow, live, key);
    if (keyed) return keyed;
  }
  let a: (number | PatchNode)[] | undefined;
  const common = n < m ? n : m;
  for (let i = 0; i < common; i++) {
    const node = diffSlot(shadow, i, shadow[i], live[i] ?? null);
    if (node !== undefined) (a ??= []).push(i, node);
  }
  for (let i = common; i < n; i++) (a ??= []).push(i, diffSlot(shadow, i, undefined, live[i] ?? null) ?? null);
  if (m > n) shadow.length = n;
  if (m === n) return a ? { a } : undefined;
  return { a: a ?? [], n };
}

/**
 * Make `shadow` the equal of `live`, in place, and answer what changed: the patch that does the same to any other
 * copy of what the shadow was (`applyPatch`), or null when the two were equal already.
 */
export function diffInto(shadow: object, live: object): StatePatch | null {
  const node = diffObject(shadow as Rec, live as Rec);
  if (node !== REORDERED) return node ?? null;
  refill(shadow as Rec, clonePlain(live) as Rec);
  return { w: clonePlain(live) as Rec };
}

/** `target` holds exactly what `whole` holds, key for key in its order, and is still the object it was. */
function refill(target: Rec, whole: Rec): void {
  for (const k in target) delete target[k];
  for (const k in whole) if (whole[k] !== undefined) target[k] = whole[k]!;
}

const misfit = (what: string): Error => new Error(`A state patch that does not fit (${what}): the copy it is applied to is not the one it was made against`);

function applySlot(current: Plain | undefined, node: PatchNode): Plain {
  if (node === null || typeof node !== "object") return node;
  const p = node as Partial<SetNode & ObjectPatch & ArrayPatch & KeyedPatch>;
  if (p.s !== undefined) return p.s;
  if (current === null || current === undefined || typeof current !== "object") throw misfit("a part to change that is not there");
  if (p.o !== undefined) {
    if (Array.isArray(current)) throw misfit("a list where a record was");
    applyObject(current, node as ObjectPatch);
    return current;
  }
  if (!Array.isArray(current)) throw misfit("a record where a list was");
  if (p.a !== undefined) applyArray(current, node as ArrayPatch);
  else applyKeyed(current, node as KeyedPatch);
  return current;
}

function applyObject(target: Rec, patch: ObjectPatch): void {
  const o = patch.o;
  for (const k in o) target[k] = applySlot(target[k], o[k]!);
  if (patch.d) for (const k of patch.d) delete target[k];
}

function applyArray(target: Plain[], patch: ArrayPatch): void {
  const a = patch.a;
  for (let j = 0; j < a.length; j += 2) {
    const i = a[j] as number;
    target[i] = applySlot(target[i], a[j + 1] as PatchNode);
  }
  if (patch.n !== undefined) target.length = patch.n;
}

function applyKeyed(target: Plain[], patch: KeyedPatch): void {
  const key = patch.k;
  const by = new Map<number, Plain>();
  for (const r of target) if (r !== null && typeof r === "object" && !Array.isArray(r)) by.set(r[key] as number, r);
  const u = patch.u;
  for (let j = 0; j < u.length; j += 2) {
    const id = u[j] as number;
    by.set(id, applySlot(by.get(id), u[j + 1] as PatchNode));
  }
  const l = patch.l;
  target.length = l.length;
  for (let i = 0; i < l.length; i++) {
    const r = by.get(l[i]!);
    if (r === undefined) throw misfit(`no record ${l[i]}`);
    target[i] = r;
  }
}

/** Apply a patch made by `diffInto` to `target`, in place (see the header). Throws when it was made against another copy. */
export function applyPatch(target: object, patch: StatePatch): void {
  const whole = (patch as Partial<WholePatch>).w;
  if (whole !== undefined) refill(target as Rec, whole);
  else applyObject(target as Rec, patch as ObjectPatch);
}

/**
 * Did a list's patch change which records it holds — its members or their order, a record replaced whole, a record
 * that is another `kind` now — as opposed to changing fields of the records where they are? (What is derived from
 * the list — an index by id, lists by kind — is built again only then.)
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
