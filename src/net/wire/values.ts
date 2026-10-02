/**
 * Plain data as bytes, and back (net/wire/index.ts has the format whole):
 * numbers, strings, booleans, null, arrays and plain objects — anything a
 * message is made of — each behind one tag byte, and nothing lost
 * (`Unpacker.value(Packer.value(v))` is `v` again, key for key in its order;
 * an object's key whose value is `undefined` is left out and an array's is
 * null, as JSON has them and the canonical hash counts them: sim/hash.ts).
 *
 * A tag byte:
 *
 *   00–7f  a whole number, 0 .. 127             80–9f  one of −32 .. −1
 *   a0 null   a1 false   a2 true                a3 / a4  a larger whole number, up or down (varint)
 *   a5  a number that is exact in 32 bits       a6  any other number (64)
 *   a7 NaN   a8 ∞   a9 −∞   aa −0
 *   ab  text (UTF-8, its length first)          ac  a dictionary word (its place)
 *   ad  an array (its count, its values)        ae  an object (key, value … and an end)
 *   af  text UTF-8 cannot carry (its UTF-16 units)
 *   b0–b7  a patch's shapes (below)
 *   c0–cf  a fraction with a short binary tail: a folded whole number over 2¹ .. 2¹⁶
 *   e0–ff  one of the dictionary's first 32 words
 *
 * So a number takes the least that loses nothing: a small whole one a byte,
 * 12.375 three (99 ⁄ 2³), one exact as a 32-bit float five, any other nine.
 *
 * **A key** is a varint: 0 ends its object; 1 .. n is the dictionary's word
 * of that place (n words); n + 1 is a key UTF-8 cannot carry; anything above
 * is a key inline, that many bytes less n + 2.
 *
 * **A patch's shapes** (net/delta.ts) have tags of their own instead of the
 * object they are: `{s}` b0; `{o}` b1 and `{o, d}` b2 (the keys gone after
 * the fields); `{a}` b3 and `{a, n}` b4 (each place as its distance from the
 * one before); `{k, l, u}` b5 for "id" and b6 for "uid" (the keys as steps
 * from one to the next, each changed record by its place in that list);
 * `{w}` b7. In a list's patch a record's place carries one more bit: set,
 * what follows is the usual `{o}` with no tag — its fields at once. A node
 * of another shape — one somebody adds tomorrow — is the object it is. The
 * reader gives back the same objects, whichever it was.
 *
 * The reader is fed by strangers (docs/plan track S.2): it holds every count
 * against the bytes left, stops at `DEPTH` levels, refuses a key named
 * `__proto__`, and fails by throwing a `WireFault` that `unpack` catches.
 */
import { folds, TEXT, textOf, Writer } from "./bytes";
import type { Dictionary } from "./dictionary";
import { DEPTH, plain, SAFE, SCALED_MOST, SHORT_WORDS, T } from "./tags";

export { DEPTH, SHORT_WORDS } from "./tags";
export { Unpacker } from "./unpack-values";

const deep = (): never => {
  throw new RangeError(`A message nests deeper than ${DEPTH} levels: it is no plain data`);
};

export class Packer {
  private readonly at: ReadonlyMap<string, number>;
  private readonly size: number;
  /** The events' usual fields, by type (the dictionary's). */
  readonly shapes: ReadonlyMap<string, readonly string[]>;

  constructor(
    readonly w: Writer,
    dictionary: Dictionary,
  ) {
    this.at = dictionary.places;
    this.size = dictionary.words.length;
    this.shapes = dictionary.shapes;
  }

  number(v: number): void {
    const w = this.w;
    if (v === (v | 0)) {
      // A whole number of 32 bits (−0 is one, to `|`).
      if (v >= 0) {
        if (v === 0 && 1 / v < 0) return w.u8(T.NegZero);
        if (v < 0x80) return w.u8(v);
        w.u8(T.Up);
        return w.varuint(v);
      }
      if (v >= -32) return w.u8(T.NegBase + v);
      w.u8(T.Down);
      return w.varuint(-v - 33);
    }
    if (v !== v) return w.u8(T.NaN);
    if (Number.isInteger(v)) {
      if (v > 0 && v <= SAFE) {
        w.u8(T.Up);
        return w.varuint(v);
      }
      if (v < 0 && v >= -SAFE) {
        w.u8(T.Down);
        return w.varuint(-v - 33);
      }
    } else if (v === Infinity) return w.u8(T.Inf);
    else if (v === -Infinity) return w.u8(T.NegInf);
    else {
      // A fraction whose binary tail is short (a half, an eighth, a value kept to 1⁄256): a whole number over 2^k.
      const m = v * 65536;
      if (m === (m | 0)) {
        let top = m | 0;
        let k = 16;
        while ((top & 1) === 0) {
          top >>= 1;
          k--;
        }
        const folded = top >= 0 ? top * 2 : -top * 2 - 1;
        if (folded < SCALED_MOST) {
          w.u8(T.Scaled + k);
          return w.varuint(folded);
        }
      }
    }
    if (Math.fround(v) === v) {
      w.u8(T.F32);
      return w.f32(v);
    }
    w.u8(T.F64);
    w.f64(v);
  }

  string(s: string): void {
    const w = this.w;
    const place = this.at.get(s);
    if (place !== undefined) {
      if (place < SHORT_WORDS) return w.u8(T.ShortWord + place);
      w.u8(T.Word);
      return w.varuint(place);
    }
    const how = textOf(s);
    if (how === TEXT.Units) {
      w.u8(T.Units);
      w.varuint(s.length);
    } else {
      w.u8(T.Text);
      w.varuint(Writer.textSize(s, how));
    }
    w.text(s, how);
  }

  /** An object's key (see the header). */
  key(k: string): void {
    const w = this.w;
    const place = this.at.get(k);
    if (place !== undefined) return w.varuint(place + 1);
    const how = textOf(k);
    if (how === TEXT.Units) {
      w.varuint(this.size + 1);
      w.varuint(k.length);
    } else w.varuint(this.size + 2 + Writer.textSize(k, how));
    w.text(k, how);
  }

  /** Any plain value. */
  value(v: unknown, depth: number): void {
    switch (typeof v) {
      case "number":
        return this.number(v);
      case "string":
        return this.string(v);
      case "boolean":
        return this.w.u8(v ? T.True : T.False);
      case "undefined":
        // (An array's hole, as JSON has it.)
        return this.w.u8(T.Null);
      case "object": {
        if (v === null) return this.w.u8(T.Null);
        if (depth >= DEPTH) deep();
        if (Array.isArray(v)) {
          this.w.u8(T.Array);
          this.w.varuint(v.length);
          for (let i = 0; i < v.length; i++) this.value(v[i], depth + 1);
          return;
        }
        this.w.u8(T.Object);
        return this.fields(v as Record<string, unknown>, depth, false);
      }
      default:
        throw new TypeError(`Cannot pack a ${typeof v}: a message is plain data`);
    }
  }

  /** An object's fields and their end; `nodes`: its values are patch nodes. */
  fields(o: Record<string, unknown>, depth: number, nodes: boolean): void {
    for (const k in o) {
      const v = o[k];
      if (v === undefined) continue;
      this.key(k);
      if (nodes) this.node(v, depth + 1);
      else this.value(v, depth + 1);
    }
    this.w.u8(0);
  }

  /** A patch node (net/delta.ts): one of the patch's shapes by its own tag, anything else as the value it is. */
  node(node: unknown, depth: number): void {
    if (!plain(node)) return this.value(node, depth);
    if (depth >= DEPTH) deep();
    const w = this.w;
    // Its keys, in their order: a shape is told by them, and written only if what they hold fits it.
    let keys = "";
    for (const k in node) if (node[k] !== undefined) keys += keys === "" ? k : `,${k}`;
    switch (keys) {
      case "s":
        w.u8(T.Set);
        return this.value(node.s, depth + 1);
      case "o":
        if (!plain(node.o)) break;
        w.u8(T.Fields);
        return this.fields(node.o, depth, true);
      case "o,d":
        if (!plain(node.o) || !isKeys(node.d)) break;
        w.u8(T.FieldsGone);
        this.fields(node.o, depth, true);
        w.varuint(node.d.length);
        for (const k of node.d) this.key(k);
        return;
      case "a":
        if (!isPlaces(node.a)) break;
        w.u8(T.Places);
        return this.places(node.a, depth);
      case "a,n":
        if (!isPlaces(node.a) || !isCount(node.n)) break;
        w.u8(T.PlacesLength);
        this.places(node.a, depth);
        return w.varuint(node.n);
      case "k,l,u":
        if ((node.k !== "id" && node.k !== "uid") || !isRoster(node.l, node.u)) break;
        w.u8(node.k === "id" ? T.ById : T.ByUid);
        return this.roster(node.l, node.u as readonly unknown[], depth);
      case "w":
        if (!plain(node.w)) break;
        w.u8(T.Whole);
        return this.fields(node.w, depth, false);
    }
    this.value(node, depth);
  }

  /**
   * A record of a list's patch, after `gap` (how far its place is from the one before): the usual one — fields that
   * changed, `{o}` — as those fields with no tag (the gap's low bit says so); any other as the node it is.
   */
  private entry(gap: number, node: unknown, depth: number): void {
    const o = fieldsOf(node);
    this.w.varuint(gap * 2 + (o ? 1 : 0));
    if (o) this.fields(o, depth + 1, true);
    else this.node(node, depth + 1);
  }

  /** A list patch's places (index, node …): each index as its distance from the one before. */
  private places(a: readonly unknown[], depth: number): void {
    this.w.varuint(a.length / 2);
    let last = -1;
    for (let j = 0; j < a.length; j += 2) {
      const at = a[j] as number;
      this.entry(at - last - 1, a[j + 1], depth);
      last = at;
    }
  }

  /** A keyed list's patch: its keys as steps from one to the next, each record that changed by its place among them. */
  private roster(l: readonly number[], u: readonly unknown[], depth: number): void {
    const w = this.w;
    w.varuint(l.length);
    let last = 0;
    for (const id of l) {
      w.fold(id - last);
      last = id;
    }
    w.varuint(u.length / 2);
    let at = -1;
    for (let j = 0; j < u.length; j += 2) {
      const from = at;
      do at++;
      while (l[at] !== u[j]);
      this.entry(at - from - 1, u[j + 1], depth);
    }
  }
}

/** The fields of a node that is `{o}` and nothing else (null: it is another node). */
export function fieldsOf(node: unknown): Record<string, unknown> | null {
  if (!plain(node) || !plain(node.o)) return null;
  for (const k in node) if (k !== "o" && node[k] !== undefined) return null;
  return node.o;
}

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= SAFE;

function isKeys(v: unknown): v is string[] {
  if (!Array.isArray(v)) return false;
  for (const k of v) if (typeof k !== "string") return false;
  return true;
}

/** (index, node …) with the indices whole and rising: what a list patch holds. */
function isPlaces(a: unknown): a is unknown[] {
  if (!Array.isArray(a) || a.length % 2 !== 0) return false;
  let last = -1;
  for (let j = 0; j < a.length; j += 2) {
    const at: unknown = a[j];
    if (!isCount(at) || at <= last || a[j + 1] === undefined) return false;
    last = at;
  }
  return true;
}

/** A keyed patch's two lists: whole keys whose steps fold, and (key, node …) naming keys of the list in its order. */
function isRoster(l: unknown, u: unknown): l is number[] {
  if (!Array.isArray(l) || !Array.isArray(u) || u.length % 2 !== 0) return false;
  let last = 0;
  for (const id of l) {
    if (typeof id !== "number" || !folds(id) || !folds(id - last)) return false;
    last = id;
  }
  let at = 0;
  for (let j = 0; j < u.length; j += 2) {
    while (at < l.length && l[at] !== u[j]) at++;
    if (at >= l.length || u[j + 1] === undefined) return false;
    at++;
  }
  return true;
}
