/**
 * The wire's values, read back (net/wire/values.ts has the format: this is its other half). Fed by strangers: every
 * count is held against the bytes left, nesting stops at `DEPTH`, a key named `__proto__` is refused, and whatever
 * is wrong is a `WireFault` thrown for `unpack` to catch.
 */
import { fast } from "../fast";
import { Reader, TEXT, WireFault } from "./bytes";
import type { Dictionary } from "./dictionary";
import { DEPTH, PLACE_MOST, T } from "./tags";

export class Unpacker {
  private readonly words: readonly string[];
  private readonly size: number;
  /** The events' usual fields, by type (the dictionary's). */
  readonly shapes: ReadonlyMap<string, readonly string[]>;

  constructor(
    readonly r: Reader,
    dictionary: Dictionary,
  ) {
    this.words = dictionary.words;
    this.size = dictionary.words.length;
    this.shapes = dictionary.shapes;
  }

  private word(place: number): string {
    const word = this.words[place];
    if (word === undefined) throw new WireFault("a word the dictionary does not have");
    return word;
  }

  key(k: number): string {
    const r = this.r;
    const n = this.size;
    if (k <= n) return this.word(k - 1);
    const key = k === n + 1 ? r.text(r.count(2) * 2, TEXT.Units) : r.text(k - n - 2, TEXT.Utf8);
    // (Written into a plain object, these keys would tamper with its prototype chain.)
    if (key === "__proto__" || key === "constructor" || key === "prototype") throw new WireFault("a key no message has");
    return key;
  }

  /** An object's fields, up to their end, into `out` (`read`: how many). */
  fields(out: Record<string, unknown>, depth: number): Record<string, unknown> {
    const r = this.r;
    for (let n = 0; ; n++) {
      const k = r.varuint();
      if (k === 0) {
        this.read = n;
        return out;
      }
      const key = this.key(k);
      out[key] = this.value(depth + 1);
    }
  }

  /** The fields the last `fields` read. */
  private read = 0;

  value(depth: number): unknown {
    const r = this.r;
    const tag = r.u8();
    if (tag < 0x80) return tag;
    if (tag < T.NegBase) return tag - T.NegBase;
    if (tag >= T.ShortWord) return this.word(tag - T.ShortWord);
    if (tag > T.Scaled && tag <= T.ScaledLast) return r.fold() / (1 << (tag - T.Scaled));
    switch (tag) {
      case T.Null:
        return null;
      case T.False:
        return false;
      case T.True:
        return true;
      case T.Up:
        return r.varuint();
      case T.Down:
        return -r.varuint() - 33;
      case T.F32:
        return r.f32();
      case T.F64:
        return r.f64();
      case T.NaN:
        return Number.NaN;
      case T.Inf:
        return Number.POSITIVE_INFINITY;
      case T.NegInf:
        return Number.NEGATIVE_INFINITY;
      case T.NegZero:
        return -0;
      case T.Text:
        return r.text(r.count(), TEXT.Utf8);
      case T.Units:
        return r.text(r.count(2) * 2, TEXT.Units);
      case T.Word:
        return this.word(r.varuint());
    }
    // What holds other values: no deeper than DEPTH.
    if (depth >= DEPTH) throw new WireFault("it nests too deep");
    switch (tag) {
      case T.Array: {
        const n = r.count();
        // (Pushed, not sized ahead: a list a client keeps is a packed one — and nothing is made by a stranger's count.)
        const out: unknown[] = [];
        for (let i = 0; i < n; i++) out.push(this.value(depth + 1));
        return out;
      }
      case T.Object: {
        // (A record a client may keep and read all day: an ordinary object — net/fast.ts.)
        const record = this.fields({}, depth);
        return fast(record, this.read);
      }
      case T.Set:
        return { s: this.value(depth + 1) };
      case T.Fields:
        return { o: this.fields({}, depth) };
      case T.FieldsGone: {
        const o = this.fields({}, depth);
        const n = r.count();
        const d = new Array<string>(n);
        for (let i = 0; i < n; i++) {
          const k = r.varuint();
          if (k === 0) throw new WireFault("a key that is none");
          d[i] = this.key(k);
        }
        return { o, d };
      }
      case T.Places:
        return { a: this.places(depth) };
      case T.PlacesLength: {
        const a = this.places(depth);
        const n = r.varuint();
        if (n > PLACE_MOST) throw new WireFault("a length no list has");
        return { a, n };
      }
      case T.ById:
      case T.ByUid: {
        const n = r.count();
        const l = new Array<number>(n);
        let last = 0;
        for (let i = 0; i < n; i++) l[i] = last += r.fold();
        const changed = r.count();
        const u = new Array<unknown>(changed * 2);
        let at = -1;
        for (let j = 0; j < changed; j++) {
          const head = r.varuint();
          at += Math.floor(head / 2) + 1;
          if (at >= n) throw new WireFault("a record that is not in its list");
          u[j * 2] = l[at];
          u[j * 2 + 1] = head % 2 === 1 ? { o: this.fields({}, depth + 1) } : this.value(depth + 1);
        }
        return { k: tag === T.ById ? "id" : "uid", l, u };
      }
      case T.Whole:
        return { w: this.fields({}, depth) };
    }
    throw new WireFault("a tag that means nothing");
  }

  /** A list patch's places (see `Packer`). */
  private places(depth: number): unknown[] {
    const r = this.r;
    const n = r.count(2);
    const a = new Array<unknown>(n * 2);
    let at = -1;
    for (let j = 0; j < n; j++) {
      // (The gap from the place before, and whether what follows is a record's fields or a node of any kind.)
      const head = r.varuint();
      at += Math.floor(head / 2) + 1;
      if (at > PLACE_MOST) throw new WireFault("a place no list has");
      a[j * 2] = at;
      a[j * 2 + 1] = head % 2 === 1 ? { o: this.fields({}, depth + 1) } : this.value(depth + 1);
    }
    return a;
  }
}
