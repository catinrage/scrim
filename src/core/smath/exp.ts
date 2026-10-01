/**
 * exp and log, ported from fdlibm (e_exp.c, e_log.c). Only + − × ÷ and a
 * double's words: the same bits in every engine (smath.ts). Errors stay
 * under 1 ulp.
 *
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 */
import { fromWords, hi, lo, withHi } from "./words";

const O_THRESHOLD = 7.09782712893383973096e2; // 0x40862E42, 0xFEFA39EF
const U_THRESHOLD = -7.4513321910194110842e2; // 0xC0874910, 0xD52D3051
const LN2_HI = 6.9314718036912381649e-1; // 0x3FE62E42, 0xFEE00000
const LN2_LO = 1.90821492927058770002e-10; // 0x3DEA39EF, 0x35793C76
const INV_LN2 = 1.442695040888963387; // 0x3FF71547, 0x652B82FE
const P1 = 1.66666666666666019037e-1; // 0x3FC55555, 0x5555553E
const P2 = -2.77777777770155933842e-3; // 0xBF66C16C, 0x16BEBD93
const P3 = 6.61375632143793436117e-5; // 0x3F11566A, 0xAF25DE2C
const P4 = -1.6533902205465251539e-6; // 0xBEBBBD41, 0xC5D26BF1
const P5 = 4.13813679705723846039e-8; // 0x3E663769, 0x72BEA4D0
const TWO_1023 = fromWords(0x7fe00000, 0);
const TWO_M1000 = fromWords(0x01700000, 0);
// fdlibm's tests of the high word of |x|, as comparisons of |x| (trig.ts says how).
const EXP_BIG = fromWords(0x40862e42, 0); // |x| >= 709.78…: ix >= 0x40862e42
const EXP_HALF_LN2 = fromWords(0x3fd62e43, 0); // |x| > 0.5 ln2: ix > 0x3fd62e42
const EXP_3HALF_LN2 = fromWords(0x3ff0a2b2, 0); // |x| < 1.5 ln2: ix < 0x3ff0a2b2
const TWO_M28 = fromWords(0x3e300000, 0); // |x| < 2^-28: ix < 0x3e300000

/**
 * e^x. exp(±0) = 1, exp(-Infinity) = 0, exp(Infinity) = Infinity; overflows
 * to Infinity above 709.78 and underflows to 0 below -745.13.
 *
 * x = k·ln2 + r with |r| <= 0.5·ln2; exp(r) from a rational approximation;
 * the result is 2^k · exp(r).
 */
export function exp(x: number): number {
  const ax = x < 0 ? -x : x;
  if (!(ax < EXP_BIG)) {
    // |x| >= 709.78…, or NaN
    if (x !== x) return NaN;
    if (ax === Infinity) return x < 0 ? 0 : x; // exp(±Infinity) = Infinity, 0
    if (x > O_THRESHOLD) return Infinity;
    if (x < U_THRESHOLD) return 0;
  }

  // Argument reduction.
  let high = 0;
  let low = 0;
  let k = 0;
  if (ax >= EXP_HALF_LN2) {
    // |x| > 0.5 ln2
    if (ax < EXP_3HALF_LN2) {
      // and |x| < 1.5 ln2
      if (x < 0) {
        k = -1;
        high = x + LN2_HI;
        low = -LN2_LO;
      } else {
        k = 1;
        high = x - LN2_HI;
        low = LN2_LO;
      }
    } else {
      k = (INV_LN2 * x + (x < 0 ? -0.5 : 0.5)) | 0;
      high = x - k * LN2_HI; // k·LN2_HI is exact here
      low = k * LN2_LO;
    }
    x = high - low;
  } else if (ax < TWO_M28) {
    return 1 + x;
  }

  // x is now in the primary range.
  const t = x * x;
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2.0) - x);
  const y = 1 - (low - (x * c) / (2.0 - c) - high);
  if (k >= -1021) {
    if (k === 1024) return y * 2.0 * TWO_1023;
    return y * fromWords(0x3ff00000 + (k << 20), 0);
  }
  return y * fromWords(0x3ff00000 + ((k + 1000) << 20), 0) * TWO_M1000;
}

const TWO54 = 18014398509481984; // 0x43500000, 0x00000000
const LG1 = 6.66666666666673513e-1; // 3FE55555 55555593
const LG2 = 3.999999999940941908e-1; // 3FD99999 9997FA04
const LG3 = 2.857142874366239149e-1; // 3FD24924 94229359
const LG4 = 2.222219843214978396e-1; // 3FCC71C5 1D8E78AF
const LG5 = 1.818357216161805012e-1; // 3FC74664 96CB03DE
const LG6 = 1.531383769920937332e-1; // 3FC39A09 D078C69F
const LG7 = 1.479819860511658591e-1; // 3FC2F112 DF3E5244

/**
 * The natural logarithm of x. log(1) = 0, log(±0) = -Infinity,
 * log(Infinity) = Infinity; NaN when x < 0.
 *
 * x = 2^k · (1 + f) with sqrt(2)/2 < 1 + f < sqrt(2); log(1 + f) from a
 * polynomial in s = f / (2 + f); the result is k·ln2 + log(1 + f).
 */
export function log(x: number): number {
  let hx = hi(x);
  let k = 0;
  if (hx < 0x00100000) {
    // x < 2^-1022
    if (((hx & 0x7fffffff) | lo(x)) === 0) return -Infinity; // log(±0)
    if (hx < 0) return NaN; // log(-#)
    k -= 54;
    x *= TWO54; // a subnormal number: scale it up
    hx = hi(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000;
  x = withHi(x, hx | (i ^ 0x3ff00000)); // normalize x or x/2
  k += i >> 20;
  const f = x - 1.0;
  if ((0x000fffff & (2 + hx)) < 3) {
    // -2^-20 <= f < 2^-20
    if (f === 0) return k === 0 ? 0 : k * LN2_HI + k * LN2_LO;
    const r = f * f * (0.5 - 0.33333333333333333 * f);
    if (k === 0) return f - r;
    return k * LN2_HI - (r - k * LN2_LO - f);
  }
  const s = f / (2.0 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  const r = t2 + t1;
  if (((hx - 0x6147a) | (0x6b851 - hx)) > 0) {
    const hfsq = 0.5 * f * f;
    if (k === 0) return f - (hfsq - s * (hfsq + r));
    return k * LN2_HI - (hfsq - (s * (hfsq + r) + k * LN2_LO) - f);
  }
  if (k === 0) return f - s * (f - r);
  return k * LN2_HI - (s * (f - r) - k * LN2_LO - f);
}
