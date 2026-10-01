/**
 * sin, cos and tan, ported from fdlibm (through FreeBSD's msun as kept by
 * musl: k_sin.c, k_cos.c, k_tan.c, e_rem_pio2.c, s_sin.c, s_cos.c, s_tan.c).
 * Only + − × ÷ and a double's words: the same bits in every engine
 * (smath.ts). Errors stay under 1 ulp.
 *
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 *
 * k_tan.c: Copyright 2004 Sun Microsystems, Inc. All Rights Reserved.
 * Permission to use, copy, modify, and distribute this software is freely
 * granted, provided that this notice is preserved.
 *
 * e_rem_pio2.c was optimized by Bruce D. Evans.
 *
 * The constants of the common paths are written inside the functions that use
 * them: V8 reads a module's `const` from memory at every use, and folds a
 * local one (a fifth to a third of sin and cos's time there).
 */
import { remPio2Large } from "./rem-pio2-large";
import { clearLo, fromWords, hi, lo } from "./words";

// ---------------------------------------------------------------- kernels on [-pi/4, pi/4]

/** sin(x) for |x| ~<= pi/4: x + S1·x^3 + … + S6·x^13. */
function kSin0(x: number): number {
  const S1 = -1.66666666666666324348e-1; // 0xBFC55555, 0x55555549
  const S2 = 8.33333333332248946124e-3; // 0x3F811111, 0x1110F8A6
  const S3 = -1.98412698298579493134e-4; // 0xBF2A01A0, 0x19C161D5
  const S4 = 2.75573137070700676789e-6; // 0x3EC71DE3, 0x57B1FE7D
  const S5 = -2.50507602534068634195e-8; // 0xBE5AE5E6, 0x8A2B9CEB
  const S6 = 1.58969099521155010221e-10; // 0x3DE5D93A, 0x5ACFD57C
  const z = x * x;
  const w = z * z;
  const r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6);
  return x + z * x * (S1 + z * r);
}

/** sin(x + y) for |x| ~<= pi/4, y the tail of x: the same polynomial, with the tail's correction. */
function kSin(x: number, y: number): number {
  const S1 = -1.66666666666666324348e-1; // 0xBFC55555, 0x55555549
  const S2 = 8.33333333332248946124e-3; // 0x3F811111, 0x1110F8A6
  const S3 = -1.98412698298579493134e-4; // 0xBF2A01A0, 0x19C161D5
  const S4 = 2.75573137070700676789e-6; // 0x3EC71DE3, 0x57B1FE7D
  const S5 = -2.50507602534068634195e-8; // 0xBE5AE5E6, 0x8A2B9CEB
  const S6 = 1.58969099521155010221e-10; // 0x3DE5D93A, 0x5ACFD57C
  const z = x * x;
  const w = z * z;
  const r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6);
  const v = z * x;
  return x - (z * (0.5 * y - v * r) - y - v * S1);
}

/** cos(x + y) for |x| ~<= pi/4, y the tail of x: 1 - x^2/2 + C1·x^4 + … + C6·x^14. */
function kCos(x: number, y: number): number {
  const C1 = 4.16666666666666019037e-2; // 0x3FA55555, 0x5555554C
  const C2 = -1.38888888888741095749e-3; // 0xBF56C16C, 0x16C15177
  const C3 = 2.48015872894767294178e-5; // 0x3EFA01A0, 0x19CB1590
  const C4 = -2.75573143513906633035e-7; // 0xBE927E4F, 0x809C52AD
  const C5 = 2.0875723212981748279e-9; // 0x3E21EE9E, 0xBDB4B1C4
  const C6 = -1.13596475577881948265e-11; // 0xBDA8FAE9, 0xBE8838D4
  const z = x * x;
  const w = z * z;
  const r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
  const hz = 0.5 * z;
  const a = 1.0 - hz;
  return a + (1.0 - a - hz + (z * r - x * y));
}

const T0 = 3.33333333333334091986e-1; // 3FD55555, 55555563
const T1 = 1.33333333333201242699e-1; // 3FC11111, 1110FE7A
const T2 = 5.39682539762260521377e-2; // 3FABA1BA, 1BB341FE
const T3 = 2.18694882948595424599e-2; // 3F9664F4, 8406D637
const T4 = 8.86323982359930005737e-3; // 3F8226E3, E96E8493
const T5 = 3.59207910759131235356e-3; // 3F6D6D22, C9560328
const T6 = 1.45620945432529025516e-3; // 3F57DBC8, FEE08315
const T7 = 5.88041240820264096874e-4; // 3F4344D8, F2F26501
const T8 = 2.46463134818469906812e-4; // 3F3026F7, 1A8D1068
const T9 = 7.817944429395570923e-5; // 3F147E88, A03792A6
const T10 = 7.14072491382608190305e-5; // 3F12B80F, 32F0A7E9
const T11 = -1.85586374855275456654e-5; // BEF375CB, DB605373
const T12 = 2.59073051863633712884e-5; // 3EFB2A70, 74BF7AD4
const PIO4 = 7.85398163397448278999e-1; // 3FE921FB, 54442D18
const PIO4_LO = 3.06161699786838301793e-17; // 3C81A626, 33145C07
const TAN_BIG = fromWords(0x3fe59428, 0);

/** tan(x + y) for |x| ~<= pi/4 (`odd` false), or -1/tan(x + y) (`odd` true). */
function kTan(x: number, y: number, odd: boolean): number {
  const negative = x < 0;
  const big = (negative ? -x : x) >= TAN_BIG; // |x| >= 0.6744
  if (big) {
    if (negative) {
      x = -x;
      y = -y;
    }
    x = PIO4 - x + (PIO4_LO - y);
    y = 0.0;
  }
  const z = x * x;
  const w = z * z;
  // x^5 (T1 + x^2 T2 + …), split into its odd and even terms.
  const r0 = T1 + w * (T3 + w * (T5 + w * (T7 + w * (T9 + w * T11))));
  const v0 = z * (T2 + w * (T4 + w * (T6 + w * (T8 + w * (T10 + w * T12)))));
  const s = z * x;
  const r = y + z * (s * (r0 + v0) + y) + s * T0;
  const t = x + r;
  if (big) {
    const one = odd ? -1 : 1;
    const v = one - 2.0 * (x + (r - (t * t) / (t + one)));
    return negative ? -v : v;
  }
  if (!odd) return t;
  // -1.0 / (x + r) has up to 2 ulp of error: compute it accurately.
  const t0 = clearLo(t);
  const v = r - (t0 - x); // t0 + v = r + x
  const a = -1.0 / t;
  const a0 = clearLo(a);
  return a0 + a * (1.0 + a0 * t0 + a0 * v);
}

// ---------------------------------------------------------------- x rem pi/2

const TOINT = 6755399441055744; // 1.5 / EPSILON
const INVPIO2 = 6.36619772367581382433e-1; // 0x3FE45F30, 0x6DC9C883: 53 bits of 2/pi
const PIO2_1 = 1.57079632673412561417; // 0x3FF921FB, 0x54400000: first 33 bits of pi/2
const PIO2_1T = 6.07710050650619224932e-11; // 0x3DD0B461, 0x1A626331: pi/2 - PIO2_1
const PIO2_2 = 6.0771005063039659766e-11; // 0x3DD0B461, 0x1A600000: second 33 bits of pi/2
const PIO2_2T = 2.02226624879595063154e-21; // 0x3BA3198A, 0x2E037073: pi/2 - (PIO2_1 + PIO2_2)
const PIO2_3 = 2.0222662487111664558e-21; // 0x3BA3198A, 0x2E000000: third 33 bits of pi/2
const PIO2_3T = 8.47842766036889956997e-32; // 0x397B839A, 0x252049C1: pi/2 - (PIO2_1 + PIO2_2 + PIO2_3)

/** The remainder remPio2 last computed, and its tail: x - n·pi/2 = REM[0] + REM[1] (raw doubles: nothing allocated). */
const REM = new Float64Array(2);

const CHUNKS = new Float64Array(3);

const X_MEDIUM = fromWords(0x413921fb, 0); // |x| ~< 2^20·(pi/2): ix < 0x413921fb

/** |x| ~< 2^20·(pi/2): up to three rounds, 151 bits of pi/2. */
function remMedium(x: number): number {
  let fn = x * INVPIO2 + TOINT - TOINT; // rint(x / (pi/2))
  let n = fn | 0;
  let r = x - fn * PIO2_1;
  let w = fn * PIO2_1T; // 1st round, good to 85 bits
  if (r - w < -PIO4) {
    n--;
    fn--;
    r = x - fn * PIO2_1;
    w = fn * PIO2_1T;
  } else if (r - w > PIO4) {
    n++;
    fn++;
    r = x - fn * PIO2_1;
    w = fn * PIO2_1T;
  }
  let y0 = r - w;
  const ex = (hi(x) >> 20) & 0x7ff;
  if (ex - ((hi(y0) >> 20) & 0x7ff) > 16) {
    // 2nd round, good to 118 bits
    let t = r;
    w = fn * PIO2_2;
    r = t - w;
    w = fn * PIO2_2T - (t - r - w);
    y0 = r - w;
    if (ex - ((hi(y0) >> 20) & 0x7ff) > 49) {
      // 3rd round, good to 151 bits: covers all cases
      t = r;
      w = fn * PIO2_3;
      r = t - w;
      w = fn * PIO2_3T - (t - r - w);
      y0 = r - w;
    }
  }
  REM[0] = y0;
  REM[1] = r - y0 - w;
  return n;
}

/** Huge |x|: the bits of 2/pi that matter, from a table (rem-pio2-large.ts). */
function remLarge(x: number): number {
  const hx = hi(x);
  const ix = hx & 0x7fffffff;
  // z = scalbn(|x|, -ilogb(x) + 23), in three chunks of 24 bits.
  let z = fromWords((ix & 0xfffff) | 0x41600000, lo(x));
  let i = 0;
  for (; i < 2; i++) {
    CHUNKS[i] = z | 0;
    z = (z - CHUNKS[i]!) * 16777216;
  }
  CHUNKS[i] = z;
  while (CHUNKS[i] === 0) i--; // skip zero terms: the first is not zero
  const n = remPio2Large(CHUNKS, REM, (ix >> 20) - (0x3ff + 23), i + 1);
  if (hx >= 0) return n;
  REM[0] = -REM[0]!;
  REM[1] = -REM[1]!;
  return -n;
}

/**
 * Where one subtraction of k·pi/2 reduces |x| with no bits cancelling (good to
 * 85 bits): k, 1 to 4; 0 where it does not (|x| beside a multiple of pi/2, or
 * past 9pi/4), and remPio2 is to be asked.
 *
 * fdlibm picks these cases by the high word of |x| (`ix`). Each test of it is
 * written as a comparison of |x| with the double whose high word is the bound
 * (and whose low word is 0): the same case for every x, and no word to read.
 * `ix <= H` is `|x| < (the double of H + 1)`, `ix == H` is between H's and H + 1's.
 */
function quarterTurns(ax: number): number {
  const X_3PIO4 = 2.3561954498291016; // 0x4002D97D, 0x00000000: |x| ~<= 3pi/4 is ix <= 0x4002d97c
  const X_5PIO4 = 3.926992416381836; // 0x400F6A7B, 0x00000000: |x| ~<= 5pi/4 is ix <= 0x400f6a7a
  const X_7PIO4 = 5.497791290283203; // 0x4015FDBD, 0x00000000: |x| ~<= 7pi/4 is ix <= 0x4015fdbc
  const X_9PIO4 = 7.0685882568359375; // 0x401C463C, 0x00000000: |x| ~<= 9pi/4 is ix <= 0x401c463b
  // Where |x| ~= k·pi/2 and the leading bits cancel: the high word is exactly 0x3ff921fb, 0x400921fb, 0x4012d97c, 0x401921fb.
  const X_1PIO2 = 1.570796012878418; // 0x3FF921FB, 0x00000000
  const X_1PIO2_END = 1.5707969665527344; // 0x3FF921FC, 0x00000000
  const X_2PIO2 = 3.141592025756836; // 0x400921FB, 0x00000000
  const X_2PIO2_END = 3.1415939331054688; // 0x400921FC, 0x00000000
  const X_3PIO2 = 4.7123870849609375; // 0x4012D97C, 0x00000000
  const X_3PIO2_END = 4.712390899658203; // 0x4012D97D, 0x00000000
  const X_4PIO2 = 6.283184051513672; // 0x401921FB, 0x00000000
  const X_4PIO2_END = 6.2831878662109375; // 0x401921FC, 0x00000000
  if (ax < X_5PIO4) {
    if (ax < X_3PIO4) return ax >= X_1PIO2 && ax < X_1PIO2_END ? 0 : 1;
    return ax >= X_2PIO2 && ax < X_2PIO2_END ? 0 : 2;
  }
  if (ax < X_9PIO4) {
    if (ax < X_7PIO4) return ax >= X_3PIO2 && ax < X_3PIO2_END ? 0 : 3;
    return ax >= X_4PIO2 && ax < X_4PIO2_END ? 0 : 4;
  }
  return 0;
}

/**
 * The remainder of x rem pi/2 where quarterTurns gives 0, left in REM; returns
 * n with x = n·pi/2 + REM[0] + REM[1] (only its low bits matter). `ax` is |x|:
 * finite.
 */
function remPio2(x: number, ax: number): number {
  return ax < X_MEDIUM ? remMedium(x) : remLarge(x);
}

// ---------------------------------------------------------------- sin, cos, tan

/** The sine of x (radians). sin(±0) = ±0; sin(±Infinity) and sin(NaN) are NaN. */
export function sin(x: number): number {
  const X_PIO4 = 0.7853984832763672; // 0x3FE921FC, 0x00000000: |x| ~<= pi/4 is ix <= 0x3fe921fb
  const X_TINY = 1.4901161193847656e-08; // 0x3E500000, 0x00000000: 2^-26
  const ax = x < 0 ? -x : x;
  if (ax < X_PIO4) return ax < X_TINY ? x : kSin0(x);
  const k = quarterTurns(ax);
  if (k !== 0) {
    // y0 + y1 = x - n·pi/2, n = ±k: pi/2's first 33 bits leave x exactly, then its next 53.
    const n = x < 0 ? -k : k;
    const z = x - n * PIO2_1;
    const t = n * PIO2_1T;
    const y0 = z - t;
    const y1 = z - y0 - t;
    switch (n & 3) {
      case 0:
        return kSin(y0, y1);
      case 1:
        return kCos(y0, y1);
      case 2:
        return -kSin(y0, y1);
      default:
        return -kCos(y0, y1);
    }
  }
  if (!(ax < Infinity)) return NaN;
  switch (remPio2(x, ax) & 3) {
    case 0:
      return kSin(REM[0]!, REM[1]!);
    case 1:
      return kCos(REM[0]!, REM[1]!);
    case 2:
      return -kSin(REM[0]!, REM[1]!);
    default:
      return -kCos(REM[0]!, REM[1]!);
  }
}

/** The cosine of x (radians). cos(±Infinity) and cos(NaN) are NaN. */
export function cos(x: number): number {
  const X_PIO4 = 0.7853984832763672; // 0x3FE921FC, 0x00000000: |x| ~<= pi/4 is ix <= 0x3fe921fb
  const X_TINY = 1.0536709282860102e-08; // 0x3E46A09E, 0x00000000: 2^-27 · sqrt(2)
  const ax = x < 0 ? -x : x;
  if (ax < X_PIO4) return ax < X_TINY ? 1.0 : kCos(x, 0.0);
  const k = quarterTurns(ax);
  if (k !== 0) {
    const n = x < 0 ? -k : k;
    const z = x - n * PIO2_1;
    const t = n * PIO2_1T;
    const y0 = z - t;
    const y1 = z - y0 - t;
    switch (n & 3) {
      case 0:
        return kCos(y0, y1);
      case 1:
        return -kSin(y0, y1);
      case 2:
        return -kCos(y0, y1);
      default:
        return kSin(y0, y1);
    }
  }
  if (!(ax < Infinity)) return NaN;
  switch (remPio2(x, ax) & 3) {
    case 0:
      return kCos(REM[0]!, REM[1]!);
    case 1:
      return -kSin(REM[0]!, REM[1]!);
    case 2:
      return -kCos(REM[0]!, REM[1]!);
    default:
      return kSin(REM[0]!, REM[1]!);
  }
}

/** The tangent of x (radians). tan(±0) = ±0; tan(±Infinity) and tan(NaN) are NaN. */
export function tan(x: number): number {
  const X_PIO4 = 0.7853984832763672; // 0x3FE921FC, 0x00000000: |x| ~<= pi/4 is ix <= 0x3fe921fb
  const X_TINY = 7.450580596923828e-09; // 0x3E400000, 0x00000000: 2^-27
  const ax = x < 0 ? -x : x;
  if (ax < X_PIO4) return ax < X_TINY ? x : kTan(x, 0.0, false);
  const k = quarterTurns(ax);
  if (k !== 0) {
    const n = x < 0 ? -k : k;
    const z = x - n * PIO2_1;
    const t = n * PIO2_1T;
    const y0 = z - t;
    return kTan(y0, z - y0 - t, (n & 1) === 1);
  }
  if (!(ax < Infinity)) return NaN;
  const n = remPio2(x, ax);
  return kTan(REM[0]!, REM[1]!, (n & 1) === 1);
}
