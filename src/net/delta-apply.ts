/**
 * The client's half of a state's delta (net/delta.ts has the patch and the
 * server's half): `applyPatch(state, patch)` makes the client's copy the
 * state the server holds that it has. It writes into the records it finds: a
 * soldier, an entity or an item that is still there is the same object
 * afterwards (matched by its `id` or `uid` when the list's members or their
 * order changed, by its place when they did not), as it is in a sim that is
 * stepped — so what a client system keeps a hold of stays current.
 *
 * With a plan (net/delta-plan.ts) and the ticks gone by since the copy's own
 * state, it also takes the **steps** the server left out of the patch: every
 * field that moves by itself (sim/field-steps.ts) and is not named in the
 * patch moves on that many ticks — a clock, a timer, a place at its speed —
 * read from the record as the patch left it, as the server's walk read it. A
 * record the patch brought whole is as the server has it already, and takes
 * none. A field the patch sets to the very value it had is one that did not
 * move though its step says it would: it **rests** from then on, as it does
 * in the server's shadow, and takes no step until a patch next names it.
 */
import { pathOf, planOf, stepped, NO_VIEW, type Plan, type PlanPick, type View } from "./delta-plan";
import type { ArrayPatch, KeyedPatch, ObjectPatch, PatchNode, Plain, SetNode, StatePatch, WholePatch } from "./delta";

type Rec = { [key: string]: Plain };
type Fields = { [key: string]: PatchNode };

/**
 * What a patch being applied has touched, when steps follow it (null: none do): each record it changed in place, with
 * the fields it named; each value it brought whole, with null.
 */
let touched: Map<object, Fields | null> | null = null;
const marks = new Map<object, Fields | null>();
/**
 * The fields a patch set to the value they had already, by record: no patch says that of a field but one that moves
 * by itself and did not move (net/delta.ts) — it rests from then on.
 */
const same = new Map<object, string[]>();
/**
 * Of each record's fields that move by themselves, those that rest (a bit each, by their order in its plan's
 * `steps`): held still by the server once, they take no step until a patch next names them. Kept from tick to tick,
 * for as long as the record is the object it was.
 */
const resting = new WeakMap<object, number>();
/** What some step reads as it was before the patch (`Plan.olds`: a path's axes), of each record that has such a step: where its values start in `before`. */
const kept = new Map<object, number>();
const before: Plain[] = [];

/** `target` holds exactly what `whole` holds, key for key in its order, and is still the object it was. */
function refill(target: Rec, whole: Rec): void {
  for (const k in target) delete target[k];
  for (const k in whole) if (whole[k] !== undefined) target[k] = whole[k]!;
}

const misfit = (what: string): Error => new Error(`A state patch that does not fit (${what}): the copy it is applied to is not the one it was made against`);

function applySlot(current: Plain | undefined, node: PatchNode): Plain {
  if (node === null || typeof node !== "object") return node;
  const p = node as Partial<SetNode & ObjectPatch & ArrayPatch & KeyedPatch>;
  if (p.s !== undefined) {
    if (touched !== null && p.s !== null && typeof p.s === "object") touched.set(p.s, null);
    return p.s;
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
    for (const k in o) {
      const node = o[k]!;
      const was = target[k];
      // (Set to what it was: see `same`.)
      if (node === was && typeof node === "number") {
        const held = same.get(target);
        if (held) held.push(k);
        else same.set(target, [k]);
      } else target[k] = applySlot(was, node);
    }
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

/** Before a patch is applied: what the steps to come read as it was (`Plan.olds`), of `record` and of the records it holds, kept aside. */
function remember(record: Rec, plan: Plan, view: View): void {
  const olds = plan.olds;
  if (olds.length > 0) {
    kept.set(record, before.length);
    for (let i = 0; i < olds.length; i++) before.push(record[olds[i]!] ?? null);
  }
  const nests = plan.nests;
  for (let i = 0; i < nests.length; i++) {
    const nest = nests[i]!;
    const held = record[nest.key];
    if (held === null || held === undefined || typeof held !== "object") continue;
    if (Array.isArray(held)) {
      if (!nest.each) continue;
      for (const member of held) {
        if (member === null || typeof member !== "object" || Array.isArray(member)) continue;
        const below = planOf(nest.each, member, view);
        if (below?.remembers) remember(member, below, view);
      }
    } else if (nest.one) {
      const below = planOf(nest.one, held, view);
      if (below?.remembers) remember(held, below, view);
    }
  }
}

/** The steps of `ticks` ticks, taken by every field of `record` that moves by itself and the patch did not name — and by the records it holds. */
function advance(record: Rec, plan: Plan, ticks: number, view: View, seen: Map<object, Fields | null>): void {
  const named = seen.get(record);
  // (Brought whole by the patch: it is as the server has it.)
  if (named === null) return;
  const steps = plan.steps;
  const was = plan.olds.length > 0 ? kept.get(record) : undefined;
  const held = named === undefined ? undefined : same.get(record);
  const rested = resting.get(record) ?? 0;
  let rest = rested;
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
    const olds = plan.olds;
    const moves = of ? (was === undefined ? undefined : pathOf(before[was + of[0]], before[was + of[1]], record[olds[of[0]]!], record[olds[of[1]]!])) : step.by === undefined ? undefined : record[step.by];
    record[key] = stepped(step, a, moves, step.while === undefined ? true : record[step.while], ticks) as number;
  }
  if (rest !== rested) {
    if (rest === 0) resting.delete(record);
    else resting.set(record, rest);
  }
  const nests = plan.nests;
  for (let i = 0; i < nests.length; i++) {
    const nest = nests[i]!;
    const held = record[nest.key];
    if (held === null || held === undefined || typeof held !== "object" || seen.get(held) === null) continue;
    if (Array.isArray(held)) {
      if (nest.each) for (const member of held) below(member, nest.each, ticks, view, seen);
    } else if (nest.one) below(held, nest.one, ticks, view, seen);
  }
}

function below(value: Plain, pick: PlanPick, ticks: number, view: View, seen: Map<object, Fields | null>): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return;
  const plan = planOf(pick, value, view);
  if (plan) advance(value, plan, ticks, view, seen);
}

/**
 * Apply a patch made by `diffInto` to `target`, in place (see the header); null: nothing but the steps. `plan` and
 * `gone`: the state's plan and the ticks gone by since the state `target` holds, as `diffInto` was told (absent, or
 * 0: no step is taken). Throws when the patch was made against another copy.
 */
export function applyPatch(target: object, patch: StatePatch | null, plan?: Plan, gone = 0, whose: View = NO_VIEW): void {
  const whole = patch === null ? undefined : (patch as Partial<WholePatch>).w;
  if (whole !== undefined) return refill(target as Rec, whole);
  if (!plan || gone <= 0) {
    if (patch !== null) applyObject(target as Rec, patch as ObjectPatch);
    return;
  }
  touched = marks;
  try {
    if (plan.remembers) remember(target as Rec, plan, whose);
    if (patch !== null) applyObject(target as Rec, patch as ObjectPatch);
    advance(target as Rec, plan, gone, whose, marks);
  } finally {
    touched = null;
    marks.clear();
    same.clear();
    kept.clear();
    before.length = 0;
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
