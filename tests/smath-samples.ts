/**
 * Inputs for smath's tests, and a digest of its outputs: the same numbers in
 * every engine (integer hashing, + − × and a double's words only), so the
 * digests of smath.test.ts hold in Bun and, through
 * tests/golden/engine-runner.ts, under Node.
 */
import { Rng } from "../src/core/rng";
import * as smath from "../src/core/smath";
import { fromWords, hi, lo, scalbn } from "../src/core/smath/words";

export type Fn1 = "sin" | "cos" | "tan" | "atan" | "asin" | "acos" | "exp" | "log" | "cbrt";
export type Fn2 = "atan2" | "pow" | "hypot";
export const FN1: readonly Fn1[] = ["sin", "cos", "tan", "atan", "asin", "acos", "exp", "log", "cbrt"];
export const FN2: readonly Fn2[] = ["atan2", "pow", "hypot"];

/** Sources of doubles, each drawing from its own seeded stream. */
export class Samples {
  private readonly rng: Rng;

  constructor(seed: number) {
    this.rng = new Rng(seed);
  }

  /** Uniform in [a, b). */
  uniform(a: number, b: number): number {
    return a + (b - a) * this.rng.next();
  }

  /** Either sign, a random mantissa, and an exponent uniform in [lowExp, highExp] (below -1022: subnormals). */
  wide(lowExp: number, highExp: number): number {
    const e = Math.floor(this.uniform(lowExp, highExp + 1));
    const high = Math.floor(this.rng.next() * 0x100000);
    const low = Math.floor(this.rng.next() * 4294967296) | 0;
    const sign = this.rng.next() < 0.5 ? 0 : 0x80000000;
    return scalbn(fromWords(sign | 0x3ff00000 | high, low), e);
  }

  /** Any bit pattern at all: NaNs and infinities among them. */
  bits(): number {
    return fromWords(Math.floor(this.rng.next() * 4294967296) | 0, Math.floor(this.rng.next() * 4294967296) | 0);
  }
}

/** The inputs each one-argument function is tried on: where it is used, far outside it, and anything. */
export function inputs1(fn: Fn1, n: number, seed = 0x5a17): number[] {
  const s = new Samples(seed + fn.length * 131 + fn.charCodeAt(0));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const k = i % 4;
    if (fn === "asin" || fn === "acos") out.push(k === 0 ? s.uniform(-1, 1) : k === 1 ? s.wide(-60, -1) : k === 2 ? s.uniform(-1.001, 1.001) : s.wide(-1074, 2));
    else if (fn === "exp") out.push(k === 0 ? s.uniform(-20, 20) : k === 1 ? s.uniform(-750, 715) : k === 2 ? s.wide(-60, 9) : s.wide(-1074, 12));
    else if (fn === "log") out.push(Math.abs(k === 0 ? s.uniform(0, 100) : k === 1 ? s.uniform(0.99, 1.01) : s.wide(-1074, 1023)));
    else out.push(k === 0 ? s.uniform(-7, 7) : k === 1 ? s.uniform(-1000, 1000) : k === 2 ? s.wide(-40, 40) : s.wide(-1074, 1023));
  }
  return out;
}

/** The pairs each two-argument function is tried on (atan2: y then x). */
export function inputs2(fn: Fn2, n: number, seed = 0x7b0b): [number, number][] {
  const s = new Samples(seed + fn.length * 131 + fn.charCodeAt(0));
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const k = i % 4;
    if (fn === "pow") {
      out.push(
        k === 0
          ? [s.uniform(0, 10), s.uniform(-5, 5)]
          : k === 1
            ? [s.uniform(0, 2), s.uniform(-300, 300)]
            : k === 2
              ? [Math.abs(s.wide(-1074, 1023)), s.uniform(-3, 3)]
              : [s.uniform(-10, 10), Math.floor(s.uniform(-20, 20))],
      );
    } else out.push(k === 0 ? [s.uniform(-100, 100), s.uniform(-100, 100)] : k === 1 ? [s.wide(-30, 30), s.wide(-30, 30)] : k === 2 ? [s.wide(-520, 520), s.wide(-520, 520)] : [s.wide(-1074, 1023), s.wide(-1074, 1023)]);
  }
  return out;
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a over the two words of each value (NaN as one pattern), as 8 hex digits. */
function fold(values: readonly number[]): string {
  let h = FNV_OFFSET;
  for (const v of values) {
    const high = v !== v ? 0x7ff80000 : hi(v);
    const low = v !== v ? 0 : lo(v);
    for (const w of [high, low]) for (let b = 0; b < 32; b += 8) h = Math.imul(h ^ ((w >>> b) & 0xff), FNV_PRIME);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Per function, the digest of its results over `n` inputs (and over any bit pattern): equal in every engine. */
export function smathDigests(n = 4000): Record<string, string> {
  const out: Record<string, string> = {};
  const any = new Samples(0xb175);
  const anyBits = Array.from({ length: n }, () => [any.bits(), any.bits(), any.bits()] as const);
  for (const fn of FN1) out[fn] = fold([...inputs1(fn, n).map((x) => smath[fn](x)), ...anyBits.map(([x]) => smath[fn](x))]);
  for (const fn of FN2) out[fn] = fold([...inputs2(fn, n).map(([a, b]) => smath[fn](a, b)), ...anyBits.map(([x, y]) => smath[fn](x, y))]);
  out.hypot3 = fold([...inputs2("hypot", n).map(([a, b]) => smath.hypot3(a, b, a - b)), ...anyBits.map(([x, y, z]) => smath.hypot3(x, y, z))]);
  return out;
}

/**
 * smathDigests(), as recorded under Bun (JavaScriptCore): smath.test.ts holds Bun to them, tests/golden/v8.test.ts
 * Node (V8).
 */
export const SMATH_DIGESTS: Readonly<Record<string, string>> = {
  sin: "4c653690",
  cos: "f0e21048",
  tan: "00dd7ec0",
  atan: "25a2c8fb",
  asin: "b765dffc",
  acos: "3f7b04f4",
  exp: "29f8918d",
  log: "aa77a35d",
  cbrt: "dd5a69f6",
  atan2: "42384b21",
  pow: "d340385d",
  hypot: "c3844d57",
  hypot3: "986311d3",
};
