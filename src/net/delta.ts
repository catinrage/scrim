/**
 * A state's delta (docs/plan D1; the network spike's recommendation 2): what
 * changed between the state a server last sent a client and the state now, as
 * plain data, and the way to make the client's copy the same again — in
 * place, so every record the client holds stays the object it was.
 *
 * The server keeps, for each client, a **shadow** (`shadowOf`): the state as
 * that client last had it. `diffInto(shadow, live)` walks the live state
 * against it, writes every difference into the shadow (it is the live state's
 * equal again) and answers the patch that does the same to the client's copy,
 * or null when nothing changed. Nothing is allocated for what did not change,
 * and the patch shares nothing with the live state: what it carries is a copy.
 *
 * A shadow is the server's own and never travels, so it is kept in a shape
 * that is quick to compare a live state with: each object as its keys and its
 * values side by side, in order (`Kept`). One walk of the live object's keys
 * then reads the shadow by place — no key is looked up in it. That walk is
 * what a tick costs. Against a shadow of plain objects, on Dust Valley: half
 * the time in V8 for a state mostly at rest (the sandbox: its eighty map
 * entities), the same with ten bots thinking, 0.7 with sixteen;
 * JavaScriptCore gains a third at rest and loses a quarter with ten bots.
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

/**
 * An object as a shadow keeps it: its keys and its values side by side, in the object's own order (a key whose value
 * is `undefined` is left out, as the hash leaves it out). A value is a primitive, a list of values, or another `Kept`.
 */
class Kept {
  constructor(
    public k: string[],
    public v: unknown[],
  ) {}
}

/** A state as a client last had it, in the server's keeping (see the header): made by `shadowOf`, changed by `diffInto` alone. */
export type Shadow = Kept;

/** `value` as a shadow keeps it: a copy, sharing nothing with it. */
function keep(value: Plain): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const out = new Array<unknown>(value.length);
    for (let i = 0; i < value.length; i++) out[i] = keep(value[i] ?? null);
    return out;
  }
  const k: string[] = [];
  const v: unknown[] = [];
  for (const key in value) {
    const item = value[key];
    if (item === undefined) continue;
    k.push(key);
    v.push(keep(item));
  }
  return new Kept(k, v);
}

/** A shadow of `state`: what a client that was just sent it whole has. */
export function shadowOf(state: object): Shadow {
  return keep(state as Rec) as Kept;
}

/** What a shadow holds, as plain data (tests: it is the live state's equal after every `diffInto`). */
export function plainOf(shadow: unknown): unknown {
  if (Array.isArray(shadow)) return shadow.map(plainOf);
  if (!(shadow instanceof Kept)) return shadow;
  const out: { [key: string]: unknown } = {};
  for (let i = 0; i < shadow.k.length; i++) out[shadow.k[i]!] = plainOf(shadow.v[i]);
  return out;
}

/** What `diffObject` answers for a live object whose keys come in an order the shadow cannot take in place: it goes whole. */
const REORDERED = Symbol("reordered");

/** `b` as a patch sets it where there was nothing, or something else altogether. */
const setTo = (b: Plain): PatchNode => (b === null || typeof b !== "object" ? b : { s: clonePlain(b) });

/** The difference between `a` (what the shadow holds at `holder[index]`) and `b` (the live value), written into the holder. */
function diffSlot(holder: unknown[], index: number, a: unknown, b: Plain): PatchNode | undefined {
  if (b === null || typeof b !== "object") {
    // (NaN is NaN: the one value that is not itself.)
    if (a === b || (b !== b && a !== a)) return undefined;
    holder[index] = b;
    return b;
  }
  if (Array.isArray(b)) {
    if (Array.isArray(a)) return diffArray(a, b);
  } else if (a !== null && typeof a === "object" && !Array.isArray(a)) {
    // (In a shadow, an object that is no list is a `Kept`.)
    const node = diffObject(a as Kept, b);
    if (node !== REORDERED) return node;
  }
  // Another kind of thing than it was, or an object whose keys turned: whole.
  holder[index] = keep(b);
  return { s: clonePlain(b) };
}

/**
 * The difference between a live object and what the shadow keeps of it, written into the shadow in place. The usual
 * tick — the same keys in the same order — is this one walk; anything else is `reshape`'s.
 */
function diffObject(kept: Kept, live: Rec): ObjectPatch | typeof REORDERED | undefined {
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
      const node = diffSlot(vals, i, a, b);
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
        const node = diffSlot(vals, j, a, b);
        if (node !== undefined) (o ??= {})[k] = node;
      }
      k2.push(k);
      v2.push(vals[j]);
    } else {
      // Not among what is left of the shadow's keys: new — or one it has further back (the keys turned).
      if (keys.indexOf(k) >= 0) return REORDERED;
      fresh = true;
      k2.push(k);
      v2.push(keep(b));
      (o ??= {})[k] = setTo(b);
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
  if (kept === null || typeof kept !== "object" || Array.isArray(kept)) return undefined;
  const { k, v } = kept as Kept;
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
  for (let i = 0; i < n; i++) {
    const b = live[i];
    if (b === null || typeof b !== "object" || Array.isArray(b)) return false;
    const id = b[key];
    if (typeof id !== "number" || idOf(shadow[i], key) !== id) return false;
  }
  return true;
}

/** A list whose members or order changed, record by record; undefined when its records cannot be told apart by `key`. */
function diffKeyed(shadow: unknown[], live: Plain[], key: "id" | "uid"): KeyedPatch | undefined {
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
    const node = was ? diffObject(was, b) : REORDERED;
    if (node !== REORDERED) {
      if (node) u.push(l[i]!, node);
      next[i] = was;
    } else {
      next[i] = keep(b);
      u.push(l[i]!, { s: clonePlain(b) });
    }
  }
  shadow.length = n;
  for (let i = 0; i < n; i++) shadow[i] = next[i];
  return { k: key, l, u };
}

function diffArray(shadow: unknown[], live: Plain[]): PatchNode | undefined {
  const n = live.length;
  const m = shadow.length;
  // Records that came, went or changed places are matched by their own number: each stays the object it was.
  const key = n > 0 && m > 0 ? keyOf(shadow[0]) : null;
  if (key !== null && !sameRoster(shadow, live, key)) {
    const keyed = diffKeyed(shadow, live, key);
    if (keyed) return keyed;
  }
  let a: (number | PatchNode)[] | undefined;
  const common = n < m ? n : m;
  for (let i = 0; i < common; i++) {
    const was = shadow[i];
    const b = live[i] ?? null;
    if (was === b) continue;
    const node = diffSlot(shadow, i, was, b);
    if (node !== undefined) (a ??= []).push(i, node);
  }
  for (let i = common; i < n; i++) {
    const b = live[i] ?? null;
    shadow[i] = keep(b);
    (a ??= []).push(i, setTo(b));
  }
  if (m > n) shadow.length = n;
  if (m === n) return a ? { a } : undefined;
  return { a: a ?? [], n };
}

/**
 * Make `shadow` the equal of `live`, in place, and answer what changed: the patch that does the same to the copy a
 * client holds (`applyPatch`), or null when the two were equal already.
 */
export function diffInto(shadow: Shadow, live: object): StatePatch | null {
  const node = diffObject(shadow, live as Rec);
  if (node !== REORDERED) return node ?? null;
  // The root's own keys turned: it cannot be replaced, so it is kept anew and sent whole.
  const fresh = keep(live as Rec) as Kept;
  shadow.k = fresh.k;
  shadow.v = fresh.v;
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
