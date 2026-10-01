/**
 * Deterministic hashing of plain data: determinism tests, the golden master
 * across engines, a replay's check every second, a server's own desync checks.
 *
 * The hash is CANONICAL (defect H4): it is the hash of a value's JSON image,
 * so a state hashes the same before and after `JSON.parse(JSON.stringify(…))`
 * and on both ends of a wire:
 *
 * - −0 hashes as 0;
 * - every number JSON has no word for — any NaN, ±Infinity — hashes as null
 *   (the finite guards keep them out of the state: sim/finite.ts);
 * - an array's holes and its `undefined` items hash as null;
 * - a key whose value is `undefined` is left out.
 *
 * Object keys are walked in the engine's own order (insertion order: the same
 * after a JSON round trip), so fields added later are covered automatically.
 *
 * `hashValue` is the state's hash: a word at a time (a whole number of 32 bits
 * is one word, any other number its two halves, a string its length and its
 * characters), each value behind a tag and each object closed by one, so two
 * different values never write the same words. About a tick's cost for a
 * 5 v 5 match (it was five to seven): cheap enough to take every second.
 *
 * `Hasher` is the older byte-wise FNV-1a writer, kept for the content hash
 * (sim/registry.ts), whose value players see in the version line.
 */
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
f64[0] = 1;
/** Which half of a double's 64 bits comes first in memory (the low one on every machine we run on). */
const LOW = u32[0] === 0 ? 0 : 1;
const HIGH = 1 - LOW;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
/** What each word is multiplied through (MurmurHash2's): every bit of a word reaches the bits above it, and a shift brings them back down. */
const MIX = 0x5bd1e995;

// What a value starts with (and an object ends with): words no length and no key begins with.
const TAG_NULL = 0x9e3779b1;
const TAG_TRUE = 0x85ebca6b;
const TAG_FALSE = 0xc2b2ae35;
const TAG_INT = 0x27d4eb2f;
const TAG_NUMBER = 0x165667b1;
const TAG_STRING = 0xd3a2646d;
const TAG_ARRAY = 0xfd7046c5;
const TAG_OBJECT = 0xb55a4f09;
const TAG_END = 0x846ca68b;

/** The running hash of `hashValue` (one value at a time: nothing here re-enters). */
let h = 0;

/** A string: its length, then its UTF-16 code units. */
function mixString(s: string): void {
  let x = Math.imul(h ^ s.length, MIX);
  x ^= x >>> 15;
  for (let i = 0; i < s.length; i++) {
    x = Math.imul(x ^ s.charCodeAt(i), MIX);
    x ^= x >>> 15;
  }
  h = x;
}

function mixValue(v: unknown): void {
  let x = h;
  switch (typeof v) {
    case "number":
      if (v === (v | 0)) {
        // A whole number of 32 bits (−0 among them, as 0): one word.
        x = Math.imul(x ^ TAG_INT, MIX);
        x ^= x >>> 15;
        x = Math.imul(x ^ v, MIX);
        h = x ^ (x >>> 15);
        return;
      }
      if (v !== v || v === Infinity || v === -Infinity) break;
      f64[0] = v;
      x = Math.imul(x ^ TAG_NUMBER, MIX);
      x ^= x >>> 15;
      x = Math.imul(x ^ u32[LOW]!, MIX);
      x ^= x >>> 15;
      x = Math.imul(x ^ u32[HIGH]!, MIX);
      h = x ^ (x >>> 15);
      return;
    case "string":
      x = Math.imul(x ^ TAG_STRING, MIX);
      h = x ^ (x >>> 15);
      mixString(v);
      return;
    case "boolean":
      x = Math.imul(x ^ (v ? TAG_TRUE : TAG_FALSE), MIX);
      h = x ^ (x >>> 15);
      return;
    case "object": {
      if (v === null) break;
      if (Array.isArray(v)) {
        const n = v.length;
        x = Math.imul(x ^ TAG_ARRAY, MIX);
        x ^= x >>> 15;
        x = Math.imul(x ^ n, MIX);
        h = x ^ (x >>> 15);
        for (let i = 0; i < n; i++) mixValue(v[i]);
        return;
      }
      x = Math.imul(x ^ TAG_OBJECT, MIX);
      h = x ^ (x >>> 15);
      const o = v as Record<string, unknown>;
      for (const k in o) {
        const item = o[k];
        if (item === undefined) continue;
        mixString(k);
        mixValue(item);
      }
      x = Math.imul(h ^ TAG_END, MIX);
      h = x ^ (x >>> 15);
      return;
    }
    case "undefined":
      break;
    default:
      throw new Error(`Cannot hash a ${typeof v} (sim state must be plain data)`);
  }
  // null, and what JSON writes as null: undefined (an array's hole), NaN, ±Infinity.
  x = Math.imul(x ^ TAG_NULL, MIX);
  h = x ^ (x >>> 15);
}

/** The canonical hash of a plain value (see the header): 32 bits, unsigned. */
export function hashValue(v: unknown): number {
  h = FNV_OFFSET;
  mixValue(v);
  // The last words reach every bit (the finaliser of MurmurHash3).
  let x = h;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/** FNV-1a, a byte at a time, over what its caller writes: the content hash's (sim/registry.ts). Canonical as `hashValue` is. */
export class Hasher {
  h = FNV_OFFSET;

  u32(v: number): this {
    let h = this.h;
    h = Math.imul(h ^ (v & 0xff), FNV_PRIME);
    h = Math.imul(h ^ ((v >>> 8) & 0xff), FNV_PRIME);
    h = Math.imul(h ^ ((v >>> 16) & 0xff), FNV_PRIME);
    h = Math.imul(h ^ (v >>> 24), FNV_PRIME);
    this.h = h >>> 0;
    return this;
  }

  /** A finite number's exact bits (−0 as 0). */
  num(v: number): this {
    f64[0] = v === 0 ? 0 : v;
    return this.u32(u32[LOW]!).u32(u32[HIGH]!);
  }

  str(s: string): this {
    this.u32(s.length);
    for (let i = 0; i < s.length; i++) this.u32(s.charCodeAt(i));
    return this;
  }

  /** Hash any plain value (numbers, strings, booleans, null, arrays, plain objects), as its JSON image. */
  value(v: unknown): this {
    if (v === null || v === undefined) return this.u32(1);
    switch (typeof v) {
      case "number":
        return Number.isFinite(v) ? this.u32(3).num(v) : this.u32(1);
      case "string":
        return this.u32(4).str(v);
      case "boolean":
        return this.u32(v ? 5 : 6);
      case "object": {
        if (Array.isArray(v)) {
          this.u32(7).u32(v.length);
          for (let i = 0; i < v.length; i++) this.value(v[i]);
          return this;
        }
        this.u32(8);
        for (const [k, item] of Object.entries(v as Record<string, unknown>)) if (item !== undefined) this.str(k).value(item);
        return this.u32(9);
      }
      default:
        throw new Error(`Cannot hash a ${typeof v} (sim state must be plain data)`);
    }
  }

  digest(): number {
    return this.h >>> 0;
  }
}
