/**
 * The client's half of a state's delta (net/delta.ts has the patch and the
 * server's half): `applyPatch(state, patch)` makes the client's copy the
 * state the server holds that it has. It writes into the records it finds: a
 * soldier, an entity or an item that is still there is the same object
 * afterwards (matched by its `id` or `uid` when the list's members or their
 * order changed, by its place when they did not), as it is in a sim that is
 * stepped — so what a client system keeps a hold of stays current. A record
 * brought **whole** that the copy has already (the same `id` or `uid`, the
 * same keys: a patch against an older state says again what came since) is
 * settled in place too, and so is every record under it.
 *
 * With a plan (net/delta-plan.ts) and the ticks gone by since the copy's own
 * state, it also takes the **steps** the server left out of the patch
 * (net/delta-steps.ts): every field that moves by itself and is not named in
 * the patch moves on that many ticks.
 */
import { NO_VIEW, type Plan, type View } from "./delta-plan";
import { forget, recall, step, stir } from "./delta-steps";
import type { ArrayPatch, KeyedPatch, ObjectPatch, PatchNode, Plain, SetNode, StatePatch, WholePatch } from "./delta";

type Rec = { [key: string]: Plain };
type Fields = { [key: string]: PatchNode };

/**
 * What a patch being applied has touched, when steps follow it (null: none do): each record it changed in place, with
 * the fields it named; each value it brought whole, with null.
 */
let touched: Map<object, Fields | null> | null = null;
const marks = new Map<object, Fields | null>();

/** `target` holds exactly what `whole` holds, key for key in its order, and is still the object it was. */
function refill(target: Rec, whole: Rec): void {
  for (const k in target) delete target[k];
  for (const k in whole) if (whole[k] !== undefined) target[k] = whole[k]!;
}

/** Are `a` and `b` the same thing, as far as their own numbers say (a record with another `id` or `uid` is another record)? */
const sameThing = (a: Rec, b: Rec): boolean => a.id === b.id && a.uid === b.uid;

/**
 * `whole` — a value a patch brought whole — settled into `current`, what the copy has in its place: a record with the
 * same number and the same keys in the same order stays the object it was and takes the new values, and so do the
 * records under it (a list's by their own number, or by their place); anything else is `whole` itself.
 */
function settle(current: Plain | undefined, whole: Plain): Plain {
  if (whole === null || typeof whole !== "object" || current === null || current === undefined || typeof current !== "object") return whole;
  if (Array.isArray(whole)) return Array.isArray(current) ? settleList(current, whole) : whole;
  if (Array.isArray(current) || !sameThing(current, whole)) return whole;
  const keys = Object.keys(current);
  let i = 0;
  for (const k in whole) {
    if (whole[k] === undefined) continue;
    if (keys[i++] !== k) return whole;
  }
  if (i !== keys.length) return whole;
  for (const k in whole) {
    const v = whole[k];
    if (v !== undefined) current[k] = settle(current[k], v);
  }
  return current;
}

/** A list brought whole, settled into the one the copy has (see `settle`): the same array, its records matched by their number where they have one. */
function settleList(current: Plain[], whole: Plain[]): Plain[] {
  const n = whole.length;
  const first = whole[0];
  const key = first !== null && typeof first === "object" && !Array.isArray(first) ? (typeof first.id === "number" ? "id" : typeof first.uid === "number" ? "uid" : null) : null;
  if (key !== null) {
    const by = new Map<Plain, Plain>();
    for (const r of current) if (r !== null && typeof r === "object" && !Array.isArray(r)) by.set(r[key] ?? null, r);
    for (let j = 0; j < n; j++) {
      const w = whole[j]!;
      const had = w !== null && typeof w === "object" && !Array.isArray(w) ? by.get(w[key] ?? null) : undefined;
      whole[j] = had === undefined ? w : settle(had, w);
    }
    current.length = n;
    for (let j = 0; j < n; j++) current[j] = whole[j]!;
    return current;
  }
  const common = Math.min(n, current.length);
  for (let j = 0; j < common; j++) current[j] = settle(current[j], whole[j]!);
  current.length = n;
  for (let j = common; j < n; j++) current[j] = whole[j]!;
  return current;
}

const misfit = (what: string): Error => new Error(`A state patch that does not fit (${what}): the copy it is applied to is not the one it was made against`);

function applySlot(current: Plain | undefined, node: PatchNode): Plain {
  if (node === null || typeof node !== "object") return node;
  const p = node as Partial<SetNode & ObjectPatch & ArrayPatch & KeyedPatch>;
  if (p.s !== undefined) {
    const held = settle(current, p.s);
    if (touched !== null && held !== null && typeof held === "object") touched.set(held, null);
    return held;
  }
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
  if (touched === null) for (const k in o) target[k] = applySlot(target[k], o[k]!);
  else {
    touched.set(target, o);
    for (const k in o) target[k] = applySlot(target[k], o[k]!);
  }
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

/**
 * Apply a patch made by `diffInto` to `target`, in place (see the header); null: nothing but the steps. `plan` and
 * `gone`: the state's plan and the ticks gone by since the state `target` holds, as `diffInto` was told (absent, or
 * 0: no step is taken). Throws when the patch was made against another copy.
 */
export function applyPatch(target: object, patch: StatePatch | null, plan?: Plan, gone = 0, whose: View = NO_VIEW): void {
  const whole = patch === null ? undefined : (patch as Partial<WholePatch>).w;
  if (whole !== undefined) {
    forget(target);
    return refill(target as Rec, whole);
  }
  if (!plan) {
    if (patch !== null) applyObject(target as Rec, patch as ObjectPatch);
    return;
  }
  touched = marks;
  try {
    if (gone <= 0) {
      // No tick gone by: nothing steps — but what the patch changed may, at the next one.
      if (patch !== null) applyObject(target as Rec, patch as ObjectPatch);
      stir(target as Rec, plan, whose, marks);
      return;
    }
    // What the steps read as it was, kept aside; the patch; then the steps of everything it did not name.
    recall(target as Rec, plan, whose);
    if (patch !== null) applyObject(target as Rec, patch as ObjectPatch);
    step(target as Rec, plan, gone, whose, marks);
  } finally {
    touched = null;
    marks.clear();
  }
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
