/**
 * A state's patch for a client that is some states behind (net/delta.ts has the patch, the shadow and its stamps):
 * `since(shadow, base)` gathers everything the walks have changed after state `base` — every field stamped later,
 * as the shadow holds it now — into one patch. Applied to the copy of a client that holds the base, **or any state
 * after it**, it leaves that copy the state the shadow holds (net/delta-apply.ts takes the steps of the ticks the
 * client's own state is behind).
 *
 * That is what lets a server send its states as datagrams: each is made against the newest state its client has
 * said it holds, so one that is lost or late costs nothing but itself — the next one says again what it said.
 *
 * - A field stamped after the base is said as it is now: a value; a field that moves by itself with the mark that
 *   it rests when it does (`{ s: value }`); a record or a list by what changed in it since the base.
 * - A record **made** after the base is said whole (`{ s: record }`): a client that has it already keeps the object
 *   it has (net/delta-apply.ts settles it in place). Nothing of a record brought whole rests, on either side: what
 *   the shadow held at rest in it is let go as it is said, and the next walk says again what does rest.
 * - A list whose members or length changed after the base is said by its records' own numbers (`{ k, l, u }`) when
 *   they have them, so that it comes out the same whichever of the states since the client holds; a list of
 *   anything else by its places, with its length.
 *
 * The walks see to the rest (net/delta-record.ts): a field that moves by itself is said whenever a client at the
 * base could not have stepped to where the shadow has it.
 */
import { Kept, listStamps, plainOf, type KeyedPatch, type ListStamps, type ObjectPatch, type PatchNode, type Plain, type Shadow, type StatePatch } from "./delta";

type Rec = { [key: string]: Plain };

/** Nothing of `value` rests any more (see the header), nor of anything under it. */
function wake(value: unknown): void {
  if (Array.isArray(value)) {
    for (const member of value) if (member !== null && typeof member === "object") wake(member);
    return;
  }
  if (!(value instanceof Kept)) return;
  value.r = value.q = 0;
  for (const held of value.v) if (held !== null && typeof held === "object") wake(held);
}

/** A value of a shadow, whole, as a patch says it. */
function whole(value: unknown): PatchNode {
  wake(value);
  return { s: plainOf(value) as Plain };
}

/** What changed in `kept` since `base`; undefined: nothing a patch can say. */
function record(kept: Kept, base: number): ObjectPatch | undefined {
  const t = kept.t;
  if (t === null) return undefined;
  const { k, v, l } = kept;
  let o: { [key: string]: PatchNode } | undefined;
  for (let i = 0; i < k.length; i++) {
    if (!(t[i]! > base)) continue;
    const value = v[i];
    let node: PatchNode | undefined;
    if (value instanceof Kept) node = value.born > base ? whole(value) : record(value, base);
    else if (Array.isArray(value)) node = list(value, base);
    else {
      // (A field the client is not sent stands in the shadow as nothing: it is never said.)
      if (value === undefined) continue;
      node = value as PatchNode;
      // One that moves by itself rests, or does not: the patch says which.
      if (l !== null && typeof value === "number") {
        const slot = l.slot[i]!;
        if (slot >= 0 && (kept.r & l.stepBit[slot]!) !== 0) node = { s: value };
      }
    }
    if (node !== undefined) (o ??= {})[k[i]!] = node;
  }
  return o ? { o } : undefined;
}

/** The number a shadow's list tells its records apart by, when every one of them has one of its own; null: by their places. */
function rosterKey(members: readonly unknown[]): "id" | "uid" | null {
  const first = members[0];
  if (!(first instanceof Kept)) return null;
  const key = typeof numberOf(first, "id") === "number" ? "id" : typeof numberOf(first, "uid") === "number" ? "uid" : null;
  if (key === null) return null;
  const seen = new Set<number>();
  for (const member of members) {
    const id = member instanceof Kept ? numberOf(member, key) : undefined;
    if (typeof id !== "number" || seen.has(id)) return null;
    seen.add(id);
  }
  return key;
}

function numberOf(kept: Kept, key: "id" | "uid"): unknown {
  const at = kept.k[0] === key ? 0 : kept.k.indexOf(key);
  return at < 0 ? undefined : kept.v[at];
}

/** What changed at place `i` of a list since `base` (`stamps`: the list's own); undefined: nothing. */
function place(members: readonly unknown[], i: number, stamps: ListStamps | undefined, base: number): PatchNode | undefined {
  const value = members[i];
  if (value instanceof Kept) return value.born > base ? whole(value) : value.m > base ? record(value, base) : undefined;
  if (!(stamps && stamps.t !== null && stamps.t[i]! > base)) return undefined;
  return Array.isArray(value) ? list(value, base) : (value as PatchNode);
}

/** What changed in a list since `base`; undefined: nothing. */
function list(members: unknown[], base: number): PatchNode | undefined {
  const stamps = listStamps.get(members);
  if (stamps && stamps.born > base) return whole(members);
  const n = members.length;
  const reshaped = stamps !== undefined && stamps.shaped > base;
  const key = reshaped ? rosterKey(members) : null;
  if (key !== null) {
    // Its members came, went or changed places: each by its own number, whatever the client's list holds.
    const l = new Array<number>(n);
    const u: (number | PatchNode)[] = [];
    for (let i = 0; i < n; i++) {
      const member = members[i] as Kept;
      const id = numberOf(member, key) as number;
      l[i] = id;
      const node = member.born > base ? whole(member) : member.m > base ? record(member, base) : undefined;
      if (node !== undefined) u.push(id, node);
    }
    const keyed: KeyedPatch = { k: key, l, u };
    return keyed;
  }
  let a: (number | PatchNode)[] | undefined;
  for (let i = 0; i < n; i++) {
    const node = place(members, i, stamps, base);
    if (node !== undefined) (a ??= []).push(i, node);
  }
  if (reshaped) return { a: a ?? [], n };
  return a ? { a } : undefined;
}

/**
 * The patch that brings a client's copy from state `base` — or from any state after it — to the state `shadow` holds
 * (see the header), or null: nothing changed since. Every walk of the shadow since `base` must have been told its
 * state's number (`diffInto`'s `now`), and the base the client held then.
 */
export function since(shadow: Shadow, base: number): StatePatch | null {
  if (shadow.born > base) {
    wake(shadow);
    return { w: plainOf(shadow) as Rec };
  }
  return shadow.m > base ? (record(shadow, base) ?? null) : null;
}
