/**
 * pow and cbrt, ported from fdlibm (e_pow.c; s_cbrt.c through FreeBSD's msun
 * as kept by musl). Only + − × ÷ √ and a double's words: the same bits in
 * every engine (smath.ts). Errors stay under 1 ulp.
 *
 * ====================================================
 * Copyright (C) 2004 by Sun Microsystems, Inc. All rights reserved.
 *
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 *
 * s_cbrt.c: Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 * Developed at SunPro, a Sun Microsystems, Inc. business. Permission to use,
 * copy, modify, and distribute this software is freely granted, provided
 * that this notice is preserved. Optimized by Bruce D. Evans.
 */
import { clearLo, fromWords, hi, lo, scalbn, withHi } from "./words";

const DP_H = 5.84962487220764160156e-1; // 0x3FE2B803, 0x40000000
const DP_L = 1.35003920212974897128e-8; // 0x3E4CFDEB, 0x43CFD006
const TWO53 = 9007199254740992; // 0x43400000, 0x00000000
// Coefficients for (3/2)·(log(x) - 2s - 2/3·s^3).
const L1 = 5.99999999999994648725e-1; // 0x3FE33333, 0x33333303
const L2 = 4.28571428578550184252e-1; // 0x3FDB6DB6, 0xDB6FABFF
const L3 = 3.33333329818377432918e-1; // 0x3FD55555, 0x518F264D
const L4 = 2.72728123808534006489e-1; // 0x3FD17460, 0xA91D4101
const L5 = 2.30660745775561754067e-1; // 0x3FCD864A, 0x93C9DB65
const L6 = 2.06975017800338417784e-1; // 0x3FCA7E28, 0x4A454EEF
const P1 = 1.66666666666666019037e-1; // 0x3FC55555, 0x5555553E
const P2 = -2.77777777770155933842e-3; // 0xBF66C16C, 0x16BEBD93
const P3 = 6.61375632143793436117e-5; // 0x3F11566A, 0xAF25DE2C
const P4 = -1.6533902205465251539e-6; // 0xBEBBBD41, 0xC5D26BF1
const P5 = 4.13813679705723846039e-8; // 0x3E663769, 0x72BEA4D0
const LG2 = 6.93147180559945286227e-1; // 0x3FE62E42, 0xFEFA39EF
const LG2_H = 6.93147182464599609375e-1; // 0x3FE62E43, 0x00000000
const LG2_L = -1.90465429995776804525e-9; // 0xBE205C61, 0x0CA86C39
const OVT = 8.0085662595372944372e-17; // -(1024 - log2(overflow + 0.5 ulp))
const CP = 9.61796693925975554329e-1; // 0x3FEEC709, 0xDC3A03FD: 2 / (3 ln2)
const CP_H = 9.61796700954437255859e-1; // 0x3FEEC709, 0xE0000000: (float) CP
const CP_L = -7.02846165095275826516e-9; // 0xBE3E2FE0, 0x145B01F5: the tail of CP_H

/** log2(ax), left by log2Parts as log2H + log2L (log2H with its low word clear). */
let log2H = 0;
let log2L = 0;

/** log2 of a positive finite `ax`, to about 70 bits, as log2H + log2L. `ix`: the high word of ax. */
function log2Parts(ax: number, ix: number): void {
  let n = 0;
  if (ix < 0x00100000) {
    // a subnormal number
    ax *= TWO53;
    n -= 53;
    ix = hi(ax);
  }
  n += (ix >> 20) - 0x3ff;
  const j = ix & 0x000fffff;
  // The interval: ax in [1, sqrt(3/2)) (k = 0), [sqrt(3/2), sqrt(3)) (k = 1), or ax/2.
  let k = 0;
  ix = j | 0x3ff00000; // normalize ix
  if (j <= 0x3988e) k = 0; // |x| < sqrt(3/2)
  else if (j < 0xbb67a) k = 1; // |x| < sqrt(3)
  else {
    k = 0;
    n += 1;
    ix -= 0x00100000;
  }
  ax = withHi(ax, ix);
  const bp = k === 0 ? 1.0 : 1.5;

  // ss = s_h + s_l = (x - 1) / (x + 1) or (x - 1.5) / (x + 1.5)
  let u = ax - bp;
  let v = 1 / (ax + bp);
  const ss = u * v;
  const sH = clearLo(ss);
  // t_h = ax + bp, high
  let tH = fromWords(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0);
  let tL = ax - (tH - bp);
  const sL = v * (u - sH * tH - sH * tL);
  // log(ax)
  let s2 = ss * ss;
  let r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
  r += sL * (sH + ss);
  s2 = sH * sH;
  tH = clearLo(3.0 + s2 + r);
  tL = r - (tH - 3.0 - s2);
  // u + v = ss · (1 + …)
  u = sH * tH;
  v = sL * tH + tL * ss;
  // 2 / (3 log2) · (ss + …)
  const pH = clearLo(u + v);
  const pL = v - (pH - u);
  const zH = CP_H * pH; // CP_H + CP_L = 2 / (3 log2)
  const zL = CP_L * pH + pL * CP + (k === 0 ? 0 : DP_L);
  // log2(ax) = (ss + …) · 2 / (3 log2) = n + dp_h + z_h + z_l
  const dpH = k === 0 ? 0 : DP_H;
  log2H = clearLo(zH + zL + dpH + n);
  log2L = zL - (log2H - n - dpH - zH);
}

/**
 * x to the power y, with JavaScript's special cases: pow(x, ±0) = 1,
 * pow(±1, ±Infinity) = NaN, pow(x < 0, a non-integer) = NaN, NaN when either
 * is NaN (and y is not 0).
 *
 * log2(|x|) as a double-double, times y, as a double-double; then 2^(that),
 * with the product's tail carried through.
 */
export function pow(x: number, y: number): number {
  const hx = hi(x);
  const lx = lo(x);
  const hy = hi(y);
  const ly = lo(y);
  const ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;

  if ((iy | ly) === 0) return 1; // x^0 = 1
  if (x !== x || y !== y) return NaN;

  // Is y an odd integer (1), an even one (2) or neither (0)? It matters when x < 0.
  let yisint = 0;
  if (hx < 0) {
    if (iy >= 0x43400000) yisint = 2;
    else if (iy >= 0x3ff00000) {
      const k = (iy >> 20) - 0x3ff; // exponent
      if (k > 20) {
        const j = ly >>> (52 - k);
        if (j << (52 - k) === ly) yisint = 2 - (j & 1);
      } else if (ly === 0) {
        const j = iy >> (20 - k);
        if (j << (20 - k) === iy) yisint = 2 - (j & 1);
      }
    }
  }

  // Special values of y.
  if (ly === 0) {
    if (iy === 0x7ff00000) {
      // y is ±Infinity
      if (((ix - 0x3ff00000) | lx) === 0) return NaN; // (±1)^±Infinity
      if (ix >= 0x3ff00000) return hy >= 0 ? y : 0; // (|x| > 1)^±Infinity = Infinity, 0
      return hy < 0 ? -y : 0; // (|x| < 1)^∓Infinity = Infinity, 0
    }
    if (iy === 0x3ff00000) return hy < 0 ? 1 / x : x; // y is ±1
    if (hy === 0x40000000) return x * x; // y is 2
    if (hy === 0x3fe00000 && hx >= 0) return Math.sqrt(x); // y is 0.5 and x >= +0
  }

  const ax = Math.abs(x);
  // Special values of x: ±0, ±Infinity, ±1.
  if (lx === 0 && (ix === 0x7ff00000 || ix === 0 || ix === 0x3ff00000)) {
    let z = ax;
    if (hy < 0) z = 1 / z; // z = 1 / |x|
    if (hx < 0) {
      if (((ix - 0x3ff00000) | yisint) === 0) z = NaN; // (-1)^non-integer
      else if (yisint === 1) z = -z; // (x < 0)^odd = -(|x|^odd)
    }
    return z;
  }

  if (hx < 0 && yisint === 0) return NaN; // (x < 0)^non-integer
  const sign = hx < 0 && yisint === 1 ? -1 : 1; // (-ve)^odd

  if (iy > 0x41e00000) {
    // |y| > 2^31
    if (iy > 0x43f00000) {
      // |y| > 2^64: must overflow or underflow
      if (ix <= 0x3fefffff) return hy < 0 ? Infinity : 0;
      if (ix >= 0x3ff00000) return hy > 0 ? Infinity : 0;
    }
    // Over- or underflow when x is not close to one.
    if (ix < 0x3fefffff) return hy < 0 ? sign * Infinity : sign * 0;
    if (ix > 0x3ff00000) return hy > 0 ? sign * Infinity : sign * 0;
    // Now |1 - x| <= 2^-20. fdlibm takes log(x) from a short series here, whose
    // product IVLN2_H·(x - 1) is not exact as it assumes: up to 600 ulp off
    // (V8's Math.pow too). log2Parts is accurate there, so it is used.
  }
  log2Parts(ax, ix);

  // Split y into y1 + y2 and compute (y1 + y2) · (log2H + log2L).
  const y1 = clearLo(y);
  const pL = (y - y1) * log2H + y * log2L;
  let pH = y1 * log2H;
  let z = pL + pH;
  const jz = hi(z);
  const iz = lo(z);
  if (jz >= 0x40900000) {
    // z >= 1024
    if (((jz - 0x40900000) | iz) !== 0) return sign * Infinity; // z > 1024: overflow
    if (pL + OVT > z - pH) return sign * Infinity; // overflow
  } else if ((jz & 0x7fffffff) >= 0x4090cc00) {
    // z <= -1075
    if (((jz - 0xc090cc00) | iz) !== 0) return sign * 0; // z < -1075: underflow
    if (pL <= z - pH) return sign * 0; // underflow
  }

  // 2^(p_h + p_l)
  const i = jz & 0x7fffffff;
  let k = (i >> 20) - 0x3ff;
  let n = 0;
  if (i > 0x3fe00000) {
    // |z| > 0.5: n = [z + 0.5]
    n = jz + (0x00100000 >> (k + 1));
    k = ((n & 0x7fffffff) >> 20) - 0x3ff; // the new k, for n
    const t = fromWords(n & ~(0x000fffff >> k), 0);
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
    if (jz < 0) n = -n;
    pH -= t;
  }
  let t = clearLo(pL + pH);
  const u = t * LG2_H;
  const v = (pL - (t - pH)) * LG2 + t * LG2_L;
  z = u + v;
  const w = v - (z - u);
  t = z * z;
  const t3 = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  const r = (z * t3) / (t3 - 2) - (w + z * w);
  z = 1 - (r - z);
  const j = hi(z) + (n << 20);
  if (j >> 20 <= 0) z = scalbn(z, n); // a subnormal output
  else z = withHi(z, j);
  return sign * z;
}

const B1 = 715094163; // (1023 - 1023/3 - 0.03306235651) · 2^20
const B2 = 696219795; // (1023 - 1023/3 - 54/3 - 0.03306235651) · 2^20
// |1 / cbrt(x) - p(x)| < 2^-23.5 (~[-7.93e-8, 7.929e-8]).
const C0 = 1.87595182427177009643; // 0x3FFE03E6, 0x0F61E692
const C1 = -1.88497979543377169875; // 0xBFFE28E0, 0x92F02420
const C2 = 1.62142972010535446614; // 0x3FF9F160, 0x4A49D6C2
const C3 = -0.758397934778766047437; // 0xBFE844CB, 0xBEE751D9
const C4 = 0.145996192886612446982; // 0x3FC2B000, 0xD4E4EDD7
const TWO54 = 18014398509481984;

/** The cube root of x (of either sign). cbrt(±0) = ±0, cbrt(±Infinity) = ±Infinity. */
export function cbrt(x: number): number {
  const hx0 = hi(x);
  let hx = hx0 & 0x7fffffff;
  if (hx >= 0x7ff00000) return x + x; // cbrt(NaN, ±Infinity) is itself

  // A rough cbrt, to 5 bits: divide the exponent (and so the bits) by three.
  if (hx < 0x00100000) {
    // zero or subnormal
    hx = hi(x * TWO54) & 0x7fffffff;
    if (hx === 0) return x; // cbrt(±0) is itself
    hx = ((hx / 3) | 0) + B2;
  } else hx = ((hx / 3) | 0) + B1;
  let t = fromWords((hx0 & 0x80000000) | hx, 0);

  // To 23 bits: cbrt(x) = t · cbrt(x / t^3) ~= t · P(t^3 / x).
  let r = t * t * (t / x);
  t = t * (C0 + r * (C1 + r * C2) + r * r * r * (C3 + r * C4));

  // Round t away from zero to 23 bits, so that t·t is exact below.
  const low = (lo(t) >>> 0) + 0x80000000;
  t = fromWords(hi(t) + (low >= 4294967296 ? 1 : 0), low & 0xc0000000);

  // One step of Newton's iteration to 53 bits, with an error under 0.667 ulp.
  const s = t * t; // exact
  r = x / s; // error <= 0.5 ulp; |r| < |t|
  const w = t + t; // exact
  r = (r - t) / (w + r); // r - t is exact; w + r ~= 3t
  return t + t * r; // error <= 0.5 + 0.5/3 + epsilon
}
