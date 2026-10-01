/**
 * smath (src/core/smath.ts): the sim's deterministic maths. Each function
 * against the engine's own Math.* within a tolerance over wide ranges, its
 * special values exactly, and a digest of its results that must be the same
 * in every engine (tests/golden/v8.test.ts checks these digests under Node).
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import * as smath from "../src/core/smath";
import { clearLo, fromWords, hi, lo, scalbn, withHi } from "../src/core/smath/words";
import { FN1, inputs1, inputs2, smathDigests, SMATH_DIGESTS } from "./smath-samples";

const SAMPLES = 20000;

const f64 = new Float64Array(1);
const i64 = new BigInt64Array(f64.buffer);
const bitsOf = (x: number): bigint => {
  f64[0] = x;
  return i64[0]!;
};

/** How many doubles apart a and b are (0 when both are NaN, Infinity when only one is). */
function ulps(a: number, b: number): number {
  if (Object.is(a, b) || (a !== a && b !== b)) return 0;
  if (a !== a || b !== b) return Infinity;
  const x = bitsOf(a);
  const y = bitsOf(b);
  const MAG = 0x7fffffffffffffffn;
  if (x < 0n !== y < 0n) return Number((x & MAG) + (y & MAG)); // across zero
  return Number(x > y ? x - y : y - x);
}

/** The worst case of `mine` against `theirs` over the inputs, to show when it is past the tolerance. */
function worst<T>(inputs: readonly T[], mine: (v: T) => number, theirs: (v: T) => number): { ulps: number; at: T | null; mine: number; theirs: number } {
  let out = { ulps: 0, at: null as T | null, mine: 0, theirs: 0 };
  for (const v of inputs) {
    const a = mine(v);
    const b = theirs(v);
    const d = ulps(a, b);
    if (d > out.ulps) out = { ulps: d, at: v, mine: a, theirs: b };
  }
  return out;
}

const { PI } = Math;
const INF = Infinity;
const MIN = Number.MIN_VALUE;
const MAX = Number.MAX_VALUE;

/** `fn(...args)` must be exactly `want` (Object.is: -0 is not 0, NaN is NaN). */
function exactly(name: string, fn: (...args: number[]) => number, cases: readonly (readonly number[])[]): void {
  for (const c of cases) {
    const args = c.slice(0, -1);
    const want = c[c.length - 1]!;
    const got = fn(...args);
    if (!Object.is(got, want)) throw new Error(`${name}(${args.map((a) => (Object.is(a, -0) ? "-0" : String(a))).join(", ")}) is ${Object.is(got, -0) ? "-0" : got}, expected ${Object.is(want, -0) ? "-0" : want}`);
  }
}

describe("smath against Math.*: within 2 ulp over wide ranges", () => {
  // Math.* is the engine's own (glibc's under Bun on Linux): accurate to an ulp or so itself, hence 2.
  const TOLERANCE = 2;

  for (const fn of FN1) {
    test(`${fn}: where it is used, far outside it, and over every exponent`, () => {
      const w = worst(inputs1(fn, SAMPLES), smath[fn], Math[fn]);
      expect(w.ulps <= TOLERANCE ? null : w).toBeNull();
    });
  }

  test("atan2: the plane, extreme ratios and every exponent", () => {
    const w = worst(inputs2("atan2", SAMPLES), ([y, x]) => smath.atan2(y, x), ([y, x]) => Math.atan2(y, x));
    expect(w.ulps <= TOLERANCE ? null : w).toBeNull();
  });

  test("hypot and hypot3: no overflow or underflow on the way, from the subnormals to the largest doubles", () => {
    const pairs = inputs2("hypot", SAMPLES);
    const two = worst(pairs, ([x, y]) => smath.hypot(x, y), ([x, y]) => Math.hypot(x, y));
    expect(two.ulps <= TOLERANCE ? null : two).toBeNull();
    const three = worst(pairs, ([x, y]) => smath.hypot3(x, y, x - y), ([x, y]) => Math.hypot(x, y, x - y));
    expect(three.ulps <= TOLERANCE ? null : three).toBeNull();
  });

  test("pow: fractional exponents within 2 ulp; whole ones exact where the power is a double", () => {
    // JavaScriptCore multiplies a whole exponent out (10 ulp off by x^19): compare those with the exact powers instead.
    const fractional = inputs2("pow", SAMPLES).filter(([, y]) => y !== Math.floor(y));
    expect(fractional.length).toBeGreaterThan(SAMPLES / 2);
    const w = worst(fractional, ([x, y]) => smath.pow(x, y), ([x, y]) => Math.pow(x, y));
    expect(w.ulps <= TOLERANCE ? null : w).toBeNull();
    for (let base = -12; base <= 12; base++) {
      let exact = 1;
      for (let n = 0; n <= 14; n++) {
        expect({ base, n, pow: smath.pow(base, n) }).toEqual({ base, n, pow: exact });
        if (base !== 0) expect(ulps(smath.pow(base, -n), 1 / exact)).toBeLessThanOrEqual(1);
        exact *= base; // exact: |base|^14 < 2^53
      }
    }
  });

  test("the well-known values", () => {
    expect(smath.hypot(3, 4)).toBe(5);
    expect(smath.hypot3(2, 3, 6)).toBe(7);
    expect(smath.atan2(1, 1)).toBe(PI / 4);
    expect(smath.atan(1)).toBe(PI / 4);
    expect(smath.atan2(1, -1)).toBe((3 * PI) / 4);
    expect(smath.asin(1)).toBe(PI / 2);
    expect(smath.acos(-1)).toBe(PI);
    expect(smath.acos(0)).toBe(PI / 2);
    expect(smath.cos(PI)).toBe(-1);
    expect(smath.sin(PI / 2)).toBe(1);
    expect(smath.sin(PI)).toBe(1.2246467991473532e-16); // Math.PI is not quite pi
    expect(smath.pow(2, 0.5)).toBe(Math.SQRT2);
    expect(smath.pow(2, 10)).toBe(1024);
    expect(smath.pow(10, -2)).toBe(0.01);
    expect(smath.cbrt(27)).toBe(3);
    expect(smath.cbrt(-8)).toBe(-2);
    expect(smath.log(Math.E)).toBe(1);
    expect(ulps(smath.exp(1), Math.E)).toBeLessThanOrEqual(1);
    expect(smath.exp(smath.log(8))).toBeCloseTo(8, 14);
  });
});

describe("smath's special values, exactly (those of Math.*: ECMAScript's, which are IEEE 754's)", () => {
  test("sin, cos, tan", () => {
    exactly("sin", smath.sin, [[0, 0], [-0, -0], [INF, NaN], [-INF, NaN], [NaN, NaN], [MIN, MIN], [-MIN, -MIN], [1e-300, 1e-300], [1e-10, 1e-10]]);
    exactly("cos", smath.cos, [[0, 1], [-0, 1], [INF, NaN], [-INF, NaN], [NaN, NaN], [MIN, 1], [1e-300, 1], [-1e-10, 1]]);
    exactly("tan", smath.tan, [[0, 0], [-0, -0], [INF, NaN], [-INF, NaN], [NaN, NaN], [MIN, MIN], [-1e-300, -1e-300]]);
    // Huge arguments are reduced with all of 2/pi's bits: finite, in range, and odd or even as they should be.
    for (const x of [1e22, 1e300, MAX, 2 ** 1000, 123456789012345680000]) {
      expect(Math.abs(smath.sin(x))).toBeLessThanOrEqual(1);
      expect(smath.sin(-x)).toBe(-smath.sin(x));
      expect(smath.cos(-x)).toBe(smath.cos(x));
      expect(smath.tan(-x)).toBe(-smath.tan(x));
      expect(ulps(smath.sin(x), Math.sin(x))).toBeLessThanOrEqual(1);
      expect(ulps(smath.cos(x), Math.cos(x))).toBeLessThanOrEqual(1);
    }
  });

  test("atan, asin, acos", () => {
    exactly("atan", smath.atan, [[0, 0], [-0, -0], [INF, PI / 2], [-INF, -PI / 2], [NaN, NaN], [MIN, MIN], [-1e-300, -1e-300], [MAX, PI / 2], [-1e300, -PI / 2]]);
    exactly("asin", smath.asin, [[0, 0], [-0, -0], [1, PI / 2], [-1, -PI / 2], [1.0000000000000002, NaN], [-2, NaN], [INF, NaN], [-INF, NaN], [NaN, NaN], [MIN, MIN], [-1e-300, -1e-300]]);
    exactly("acos", smath.acos, [[1, 0], [-1, PI], [0, PI / 2], [-0, PI / 2], [MIN, PI / 2], [1.0000000000000002, NaN], [-2, NaN], [INF, NaN], [-INF, NaN], [NaN, NaN]]);
  });

  test("atan2: zeros, infinities and NaN, by the sign of each", () => {
    exactly("atan2", smath.atan2, [
      [0, 0, 0], [-0, 0, -0], [0, -0, PI], [-0, -0, -PI],
      [0, 1, 0], [-0, 1, -0], [0, -1, PI], [-0, -1, -PI],
      [0, INF, 0], [-0, INF, -0], [0, -INF, PI], [-0, -INF, -PI],
      [1, 0, PI / 2], [1, -0, PI / 2], [-1, 0, -PI / 2], [-1, -0, -PI / 2],
      [1, INF, 0], [-1, INF, -0], [1, -INF, PI], [-1, -INF, -PI],
      [INF, 1, PI / 2], [INF, -1, PI / 2], [-INF, 1, -PI / 2], [-INF, -1, -PI / 2], [INF, 0, PI / 2], [-INF, -0, -PI / 2],
      [INF, INF, PI / 4], [-INF, INF, -PI / 4], [INF, -INF, (3 * PI) / 4], [-INF, -INF, (-3 * PI) / 4],
      [NaN, 1, NaN], [1, NaN, NaN], [NaN, NaN, NaN], [NaN, 0, NaN], [0, NaN, NaN], [INF, NaN, NaN],
      // Ratios that overflow or underflow on the way.
      [MAX, MIN, PI / 2], [-MAX, MIN, -PI / 2], [MIN, MAX, 0], [-MIN, MAX, -0], [MIN, -MAX, PI], [-MIN, -MAX, -PI],
      [1e300, 1e-300, PI / 2], [1e-300, 1e300, 1e-300 / 1e300], [MIN, MIN, PI / 4], [MAX, MAX, PI / 4], [-MAX, -MAX, (-3 * PI) / 4],
      [5, 1, smath.atan(5)], [-5, 1, -smath.atan(5)], [-1e-300, 1, -1e-300],
    ]);
  });

  test("exp, log", () => {
    exactly("exp", smath.exp, [[0, 1], [-0, 1], [INF, INF], [-INF, 0], [NaN, NaN], [MIN, 1], [-1e-300, 1], [710, INF], [1e300, INF], [-746, 0], [-1e300, 0]]);
    expect(smath.exp(709.782712893384)).toBe(1.7976931348622732e308); // the last before overflow
    expect(smath.exp(-745.1332191019411)).toBe(MIN); // the last before underflow
    expect(smath.exp(-745.1332191019412)).toBe(0);
    exactly("log", smath.log, [[1, 0], [0, -INF], [-0, -INF], [INF, INF], [-INF, NaN], [-1, NaN], [-MIN, NaN], [NaN, NaN]]);
    expect(ulps(smath.log(MIN), Math.log(MIN))).toBeLessThanOrEqual(1);
    expect(ulps(smath.log(MAX), Math.log(MAX))).toBeLessThanOrEqual(1);
  });

  test("pow: ECMAScript's table", () => {
    exactly("pow", smath.pow, [
      // x^±0 is 1, even for NaN; NaN otherwise spreads.
      [NaN, 0, 1], [NaN, -0, 1], [0, 0, 1], [INF, 0, 1], [-5, -0, 1], [NaN, 1, NaN], [1, NaN, NaN], [0, NaN, NaN], [NaN, NaN, NaN],
      // ±Infinity as the exponent: by |x| against 1; |x| = 1 gives NaN (JavaScript, unlike C99).
      [2, INF, INF], [2, -INF, 0], [-2, INF, INF], [-2, -INF, 0], [0.5, INF, 0], [0.5, -INF, INF], [-0.5, INF, 0], [-0.5, -INF, INF],
      [1, INF, NaN], [1, -INF, NaN], [-1, INF, NaN], [-1, -INF, NaN],
      // ±Infinity as the base.
      [INF, 2, INF], [INF, -2, 0], [INF, 0.5, INF], [-INF, 3, -INF], [-INF, 2, INF], [-INF, 2.5, INF], [-INF, -3, -0], [-INF, -2, 0], [-INF, -2.5, 0],
      // ±0 as the base.
      [0, 3, 0], [0, 2.5, 0], [0, -3, INF], [0, -2.5, INF], [-0, 3, -0], [-0, 2, 0], [-0, 2.5, 0], [-0, -3, -INF], [-0, -2, INF], [-0, -2.5, INF],
      [-0, 0.5, 0], [-INF, 0.5, INF], [0, 0.5, 0], [4, 0.5, 2], [-4, 0.5, NaN],
      // A negative base: only whole exponents.
      [-2, 3, -8], [-2, 4, 16], [-2, -3, -0.125], [-2, 0.5, NaN], [-2, 2.5, NaN], [-8, 1 / 3, NaN], [-1, 3, -1], [-1, 4, 1], [-1, 1e300, 1], [-1, 9007199254740991, -1],
      // The quick ones, and 1.
      [3, 1, 3], [3, -1, 1 / 3], [3, 2, 9], [-3, 2, 9], [1, 5.5, 1], [1, -1e300, 1], [1, 1e300, 1],
      // Overflow and underflow, by the sign the result has.
      [10, 400, INF], [10, -400, 0], [-10, 401, -INF], [-10, -401, -0], [1.0000001, 1e300, INF], [0.9999999, 1e300, 0], [0.9999999, -1e300, INF], [2, 1024, INF], [2, 1023, 2 ** 1023], [2, -1074, MIN], [2, -1075, 0],
      [MAX, MAX, INF], [MIN, MAX, 0], [MIN, -1, INF], [MAX, -1, 1 / MAX],
    ]);
  });

  test("pow: a huge exponent on a base beside 1 stays accurate (fdlibm's own series there is 600 ulp off)", () => {
    // The true values, rounded: from an 80-digit decimal computation.
    expect(smath.pow(0.9999999042114002, 7163877286)).toBe(9.536584100316864e-299);
    expect(smath.pow(0.9999999113840076, 4921493042)).toBe(3.928109145164215e-190);
    expect(smath.pow(1.0000000881253286, 3315505797)).toBe(7.801400051126446e126);
    expect(smath.pow(0.9999999158792378, -8231543620)).toBe(5.302747021962553e300);
  });

  test("cbrt", () => {
    exactly("cbrt", smath.cbrt, [[0, 0], [-0, -0], [INF, INF], [-INF, -INF], [NaN, NaN], [1, 1], [-1, -1], [8, 2], [-27, -3], [1e-300, 1e-100], [1e300, 1e100], [MIN, 2 ** -358], [-8 * MIN, -(2 ** -357)], [2 ** 1023, 2 ** 341]]);
  });

  test("hypot, hypot3: Math.hypot's", () => {
    exactly("hypot", smath.hypot, [
      [0, 0, 0], [-0, -0, 0], [3, -4, 5], [-5, 0, 5], [0, -5, 5],
      [INF, 1, INF], [1, -INF, INF], [INF, NaN, INF], [NaN, -INF, INF], [NaN, 1, NaN], [1, NaN, NaN], [NaN, NaN, NaN],
      [MAX, 0, MAX], [MAX, MAX, INF], [MIN, 0, MIN], [0, -MIN, MIN], [1e200, 0, 1e200], [0, 1e-200, 1e-200],
      // Squares that overflow or underflow on the way: the sum is taken scaled.
      [3 * 2 ** 600, 4 * 2 ** 600, 5 * 2 ** 600], [3 * 2 ** -600, 4 * 2 ** -600, 5 * 2 ** -600], [3 * MIN, 4 * MIN, 5 * MIN],
    ]);
    exactly("hypot3", smath.hypot3, [
      [0, 0, 0, 0], [-0, -0, -0, 0], [2, -3, 6, 7], [0, 0, -5, 5], [INF, NaN, 1, INF], [NaN, 1, -INF, INF], [NaN, 1, 1, NaN], [1, 1, NaN, NaN],
      [MAX, 0, 0, MAX], [MAX, MAX, MAX, INF], [MIN, 0, 0, MIN], [2 * 2 ** 600, 3 * 2 ** 600, 6 * 2 ** 600, 7 * 2 ** 600], [2 * 2 ** -600, 3 * 2 ** -600, 6 * 2 ** -600, 7 * 2 ** -600],
    ]);
  });
});

describe("smath is the same in every engine", () => {
  test("the digest of each function's results over 4000 inputs and 4000 bit patterns is the recorded one", () => {
    // Recorded under Bun; tests/golden/v8.test.ts computes the same digests under Node (V8) and compares. A change
    // here means smath's results changed: the golden logs change with it (re-record them, in a commit that says why).
    expect(smathDigests()).toEqual(SMATH_DIGESTS);
  });

  test("every constant ported from fdlibm has the bits fdlibm gives: the decimal is the two hex words in its comment", async () => {
    // `const S1 = -1.66666666666666324348e-1; // 0xBFC55555, 0x55555549`, an array's entry, or `// 3FD55555, 55555563`.
    const line = /^\s*(?:const \w+ = )?(-?[\d.]+(?:e-?\d+)?)[,;]\s*\/\/.*?\b(?:0x)?([0-9A-Fa-f]{8}),? (?:0x)?([0-9A-Fa-f]{8})\b/;
    const wrong: string[] = [];
    let checked = 0;
    for await (const file of new Glob("*.ts").scan({ cwd: `${import.meta.dir}/../src/core/smath` })) {
      const text = await Bun.file(`${import.meta.dir}/../src/core/smath/${file}`).text();
      text.split("\n").forEach((l, i) => {
        const m = line.exec(l);
        if (!m) return;
        checked++;
        const v = Number(m[1]);
        const words = `${(hi(v) >>> 0).toString(16).padStart(8, "0")} ${(lo(v) >>> 0).toString(16).padStart(8, "0")}`;
        if (words !== `${m[2]} ${m[3]}`.toLowerCase()) wrong.push(`src/core/smath/${file}:${i + 1}: ${m[1]} is ${words}, its comment says ${m[2]} ${m[3]}`);
      });
    }
    expect(checked).toBeGreaterThanOrEqual(130);
    expect(wrong).toEqual([]);
  });

  test("the words of a double: read, written, scaled", () => {
    expect([hi(1), lo(1)]).toEqual([0x3ff00000, 0]);
    expect([hi(-2.5), lo(-2.5)]).toEqual([0xc0040000 | 0, 0]);
    expect([hi(PI) >>> 0, lo(PI) >>> 0]).toEqual([0x400921fb, 0x54442d18]);
    expect(fromWords(0x400921fb, 0x54442d18)).toBe(PI);
    expect(fromWords(0x7ff00000, 0)).toBe(INF);
    expect(clearLo(PI)).toBe(fromWords(0x400921fb, 0));
    expect(withHi(PI, 0x3ff921fb)).toBe(PI / 2);
    expect(scalbn(1, 10)).toBe(1024);
    expect(scalbn(3, -1)).toBe(1.5);
    expect(scalbn(1, 1023)).toBe(2 ** 1023);
    expect(scalbn(1, 1024)).toBe(INF);
    expect(scalbn(1, -1074)).toBe(MIN);
    expect(scalbn(1, -1075)).toBe(0);
    expect(scalbn(0.75, -1073)).toBe(2 * MIN); // 1.5·MIN, rounded once, to even
    expect(scalbn(MIN, 2097)).toBe(2 ** 1023);
    expect(scalbn(MAX, -2097)).toBe(2 * MIN);
    expect(scalbn(-0, 5)).toBe(-0);
  });
});
