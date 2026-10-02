/**
 * Bytes, written and read (net/wire/index.ts has the format): a buffer that
 * grows as it is written to, and a reader that never looks past the end of
 * what it was given. Everything is little-endian and said so (`DataView`):
 * the same bytes in Bun and in V8, on any machine.
 *
 * Whole numbers are **varints** — seven bits a byte, the low ones first, the
 * top bit saying another byte follows — so a small one is a byte; a signed
 * one is folded first (zigzag: 0, −1, 1, −2 …). A whole number here is a safe
 * integer: at most 53 bits, eight bytes.
 *
 * The reader is what a stranger's bytes go through, so it trusts nothing: a
 * read past the end, a varint that runs on, text that is not UTF-8 — each
 * throws a `WireFault`, which `unpack` turns into "bad". It never allocates
 * by a length it has not held against the bytes left.
 */

/** What a reader throws for bytes that are no message: caught by `unpack`, never seen by its caller. */
export class WireFault extends Error {
  constructor(what: string) {
    super(what);
    this.name = "WireFault";
  }
}

const fault = (what: string): never => {
  throw new WireFault(what);
};

/** The largest whole number a varint carries: 2^53 − 1. */
const SAFE = Number.MAX_SAFE_INTEGER;
/** The largest magnitude a folded (zigzag) number may have: twice it still fits a varint. */
export const FOLD_MOST = 2 ** 52 - 1;

/** May `v` travel as a folded varint? (A whole number of at most 52 bits and a sign; −0 is not one: it is no whole number's fold.) */
export const folds = (v: number): boolean => Number.isInteger(v) && v <= FOLD_MOST && v >= -FOLD_MOST && (v !== 0 || 1 / v > 0);

/** The bytes a varint of `v` takes. */
export function varSize(v: number): number {
  let n = 1;
  while (v >= 0x80) {
    v = v < 0x80000000 ? v >>> 7 : Math.floor(v / 128);
    n++;
  }
  return n;
}

const encoder = new TextEncoder();
/** Fatal: bytes that are not UTF-8 throw (and are caught); a byte-order mark is a character like any other. */
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Is every code unit of `s` below 128 (one byte each)? */
function ascii(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x7f) return false;
  return true;
}

/** Has `s` no surrogate without its pair (so that UTF-8 carries it whole)? */
function wellFormed(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0xd800 || c > 0xdfff) continue;
    if (c > 0xdbff) return false;
    const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
    if (next < 0xdc00 || next > 0xdfff) return false;
    i++;
  }
  return true;
}

/** How a string's characters travel: one byte each, as UTF-8, or — one that UTF-8 cannot carry — as its UTF-16 code units. */
export const TEXT = { Ascii: 0, Utf8: 1, Units: 2 } as const;

/** Which of `TEXT` carries `s` whole. */
export const textOf = (s: string): number => (ascii(s) ? TEXT.Ascii : wellFormed(s) ? TEXT.Utf8 : TEXT.Units);

export class Writer {
  bytes: Uint8Array<ArrayBuffer>;
  private view: DataView;
  /** Bytes written so far. */
  at = 0;

  constructor(size = 1 << 14) {
    this.bytes = new Uint8Array(size);
    this.view = new DataView(this.bytes.buffer);
  }

  /** Room for `more` bytes. */
  private room(more: number): void {
    const need = this.at + more;
    if (need <= this.bytes.length) return;
    let size = this.bytes.length * 2;
    while (size < need) size *= 2;
    const grown = new Uint8Array(size);
    grown.set(this.bytes.subarray(0, this.at));
    this.bytes = grown;
    this.view = new DataView(grown.buffer);
  }

  u8(v: number): void {
    if (this.at >= this.bytes.length) this.room(1);
    this.bytes[this.at++] = v;
  }

  /** A whole number, 0 .. 2^53 − 1. */
  varuint(v: number): void {
    this.room(8);
    const b = this.bytes;
    while (v >= 0x80000000) {
      b[this.at++] = (v % 128) | 0x80;
      v = Math.floor(v / 128);
    }
    while (v >= 0x80) {
      b[this.at++] = (v & 0x7f) | 0x80;
      v >>>= 7;
    }
    b[this.at++] = v;
  }

  /** A whole number with a sign (`folds(v)`), folded: small either side of 0 is short. */
  fold(v: number): void {
    this.varuint(v >= 0 ? v * 2 : -v * 2 - 1);
  }

  u32(v: number): void {
    this.room(4);
    this.view.setUint32(this.at, v >>> 0, true);
    this.at += 4;
  }

  f32(v: number): void {
    this.room(4);
    this.view.setFloat32(this.at, v, true);
    this.at += 4;
  }

  f64(v: number): void {
    this.room(8);
    this.view.setFloat64(this.at, v, true);
    this.at += 8;
  }

  /** The characters of `s` alone (no length), as `how` (`textOf(s)`) carries them. Returns the bytes written. */
  text(s: string, how: number): number {
    const from = this.at;
    if (how === TEXT.Ascii) {
      this.room(s.length);
      const b = this.bytes;
      for (let i = 0; i < s.length; i++) b[this.at++] = s.charCodeAt(i);
    } else if (how === TEXT.Utf8) {
      // (Three bytes a code unit at most.)
      this.room(s.length * 3);
      this.at += encoder.encodeInto(s, this.bytes.subarray(this.at)).written;
    } else {
      this.room(s.length * 2);
      for (let i = 0; i < s.length; i++) {
        this.view.setUint16(this.at, s.charCodeAt(i), true);
        this.at += 2;
      }
    }
    return this.at - from;
  }

  /** The bytes `s` takes as `how` carries it. */
  static textSize(s: string, how: number): number {
    if (how === TEXT.Ascii) return s.length;
    if (how === TEXT.Units) return s.length * 2;
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff) {
        // (A pair: four bytes for the two of them.)
        n += 4;
        i++;
      } else n += 3;
    }
    return n;
  }

  /** Start again at byte `at` (what was written past it is dropped). */
  rewind(at: number): void {
    this.at = at;
  }

  /** What was written, as bytes of its own. */
  take(): Uint8Array<ArrayBuffer> {
    return this.bytes.slice(0, this.at);
  }
}

export class Reader {
  private readonly view: DataView;
  at = 0;
  readonly end: number;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.end = bytes.length;
  }

  /** Bytes not read yet. */
  get left(): number {
    return this.end - this.at;
  }

  u8(): number {
    if (this.at >= this.end) fault("it ends in the middle of a value");
    return this.bytes[this.at++]!;
  }

  varuint(): number {
    const b = this.bytes;
    let v = 0;
    let scale = 1;
    for (let i = 0; i < 8; i++) {
      if (this.at >= this.end) fault("it ends in the middle of a number");
      const byte = b[this.at++]!;
      v += (byte & 0x7f) * scale;
      if (byte < 0x80) {
        if (v > SAFE) fault("a number too large");
        return v;
      }
      scale *= 128;
    }
    return fault("a number that runs on");
  }

  /** A folded number (`Writer.fold`). */
  fold(): number {
    const z = this.varuint();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  }

  u32(): number {
    if (this.left < 4) fault("it ends in the middle of a number");
    const v = this.view.getUint32(this.at, true);
    this.at += 4;
    return v;
  }

  f32(): number {
    if (this.left < 4) fault("it ends in the middle of a number");
    const v = this.view.getFloat32(this.at, true);
    this.at += 4;
    return v;
  }

  f64(): number {
    if (this.left < 8) fault("it ends in the middle of a number");
    const v = this.view.getFloat64(this.at, true);
    this.at += 8;
    return v;
  }

  /** A count of things that take at least `each` bytes apiece: one the bytes left cannot hold is no count. */
  count(each = 1): number {
    const n = this.varuint();
    if (n * each > this.left) fault("a count of more than the message holds");
    return n;
  }

  /** `size` bytes of text, as `how` (TEXT) carried it. */
  text(size: number, how: number): string {
    if (size > this.left) fault("text longer than the message");
    const from = this.at;
    this.at += size;
    if (how === TEXT.Units) {
      if (size % 2 !== 0) fault("half a character");
      let out = "";
      for (let i = from; i < this.at; i += 2) out += String.fromCharCode(this.view.getUint16(i, true));
      return out;
    }
    const b = this.bytes;
    if (size <= 24) {
      // Short and plain: most of what travels is a name.
      let out = "";
      let i = from;
      for (; i < this.at; i++) {
        const c = b[i]!;
        if (c > 0x7f) break;
        out += String.fromCharCode(c);
      }
      if (i === this.at) return out;
    }
    try {
      return decoder.decode(b.subarray(from, this.at));
    } catch {
      return fault("text that is not UTF-8");
    }
  }
}
