/**
 * atan, atan2, asin and acos, ported from fdlibm (through FreeBSD's msun as
 * kept by musl: s_atan.c, e_atan2.c, e_asin.c, e_acos.c). Only + − × ÷ √ and
 * a double's words: the same bits in every engine (smath.ts). Errors stay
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
import { clearLo, fromWords, hi, lo } from "./words";

const ATAN_HI0 = 4.63647609000806093515e-1; // atan(0.5)hi 0x3FDDAC67, 0x0561BB4F
const ATAN_HI1 = 7.85398163397448278999e-1; // atan(1.0)hi 0x3FE921FB, 0x54442D18
const ATAN_HI2 = 9.82793723247329054082e-1; // atan(1.5)hi 0x3FEF730B, 0xD281F69B
const ATAN_HI3 = 1.570796326794896558; // atan(inf)hi 0x3FF921FB, 0x54442D18
const ATAN_LO0 = 2.26987774529616870924e-17; // atan(0.5)lo 0x3C7A2B7F, 0x222F65E2
const ATAN_LO1 = 3.06161699786838301793e-17; // atan(1.0)lo 0x3C81A626, 0x33145C07
const ATAN_LO2 = 1.39033110312309984516e-17; // atan(1.5)lo 0x3C700788, 0x7AF0CBBD
const ATAN_LO3 = 6.12323399573676603587e-17; // atan(inf)lo 0x3C91A626, 0x33145C07
const AT0 = 3.33333333333329318027e-1; // 0x3FD55555, 0x5555550D
const AT1 = -1.99999999998764832476e-1; // 0xBFC99999, 0x9998EBC4
const AT2 = 1.42857142725034663711e-1; // 0x3FC24924, 0x920083FF
const AT3 = -1.1111110405462355788e-1; // 0xBFBC71C6, 0xFE231671
const AT4 = 9.09088713343650656196e-2; // 0x3FB745CD, 0xC54C206E
const AT5 = -7.69187620504482999495e-2; // 0xBFB3B0F2, 0xAF749A6D
const AT6 = 6.66107313738753120669e-2; // 0x3FB10D66, 0xA0D03D51
const AT7 = -5.83357013379057348645e-2; // 0xBFADDE2D, 0x52DEFD9A
const AT8 = 4.97687799461593236017e-2; // 0x3FA97B4B, 0x24760DEB
const AT9 = -3.6531572744216915527e-2; // 0xBFA2B444, 0x2C6A6C2F
const AT10 = 1.62858201153657823623e-2; // 0x3F90AD3A, 0xE322DA11

const TWO66 = 73786976294838206464;
const TWO_M27 = 7.450580596923828125e-9;

/** x - atan(x) for a reduced x: x times the sum of aT[i]·x^(2i+2), split into its odd and even terms. */
function atanTail(x: number): number {
  const z = x * x;
  const w = z * z;
  const s1 = z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10)))));
  const s2 = w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9))));
  return x * (s1 + s2);
}

/**
 * The arctangent of x, in [-pi/2, pi/2]. atan(±0) = ±0; atan(±Infinity) = ±pi/2.
 *
 * fdlibm picks the interval by the high word of |x|; the bounds are doubles
 * with a zero low word, so comparing |x| with them picks the same one.
 */
export function atan(x: number): number {
  const ax = x < 0 ? -x : x;
  if (!(ax < TWO66)) {
    // |x| >= 2^66, or NaN
    if (x !== x) return x;
    return x < 0 ? -ATAN_HI3 : ATAN_HI3;
  }
  if (ax < 0.4375) return ax < TWO_M27 ? x : x - atanTail(x);
  let r: number;
  if (ax < 1.1875) {
    if (ax < 0.6875) {
      // 7/16 <= |x| < 11/16: atan(1/2) + atan((t - 0.5) / (1 + t/2))
      const t = (2.0 * ax - 1.0) / (2.0 + ax);
      r = ATAN_HI0 - (atanTail(t) - ATAN_LO0 - t);
    } else {
      // 11/16 <= |x| < 19/16: atan(1) + atan((t - 1) / (1 + t))
      const t = (ax - 1.0) / (ax + 1.0);
      r = ATAN_HI1 - (atanTail(t) - ATAN_LO1 - t);
    }
  } else if (ax < 2.4375) {
    // 19/16 <= |x| < 39/16: atan(3/2) + atan((t - 1.5) / (1 + 1.5t))
    const t = (ax - 1.5) / (1.0 + 1.5 * ax);
    r = ATAN_HI2 - (atanTail(t) - ATAN_LO2 - t);
  } else {
    // 39/16 <= |x| < 2^66: atan(inf) + atan(-1/t)
    const t = -1.0 / ax;
    r = ATAN_HI3 - (atanTail(t) - ATAN_LO3 - t);
  }
  return x < 0 ? -r : r;
}

const PI = 3.141592653589793116; // 0x400921FB, 0x54442D18
const PI_LO = 1.2246467991473531772e-16; // 0x3CA1A626, 0x33145C07

const RATIO_MIN = 1.0842021724855044e-19; // 2^-63
const RATIO_MAX = 9223372036854775808; // 2^63

/** fdlibm's atan2, case by case on the words of x and y: zeros, infinities and extreme ratios. */
function atan2Cases(y: number, x: number): number {
  if (x !== x || y !== y) return NaN;
  const hx = hi(x);
  const lx = lo(x);
  const hy = hi(y);
  const ly = lo(y);
  if (((hx - 0x3ff00000) | lx) === 0) return atan(y); // x = 1.0
  const m = ((hy >>> 31) & 1) | ((hx >>> 30) & 2); // 2·sign(x) + sign(y)
  const ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;

  if ((iy | ly) === 0) {
    // y = 0
    if (m < 2) return y; // atan(±0, +anything) = ±0
    return m === 2 ? PI : -PI; // atan(±0, -anything) = ±pi
  }
  if ((ix | lx) === 0) return m & 1 ? -PI / 2 : PI / 2; // x = 0
  if (ix === 0x7ff00000) {
    // x is ±Infinity
    if (iy === 0x7ff00000) {
      const q = m < 2 ? PI / 4 : (3 * PI) / 4;
      return m & 1 ? -q : q;
    }
    if (m < 2) return m === 0 ? 0.0 : -0.0;
    return m === 2 ? PI : -PI;
  }
  // |y/x| > 2^64
  if (ix + 0x04000000 < iy || iy === 0x7ff00000) return m & 1 ? -PI / 2 : PI / 2;

  // z = atan(|y/x|), without spurious underflow.
  const z = (m & 2) !== 0 && iy + 0x04000000 < ix ? 0 : atan(Math.abs(y / x)); // |y/x| < 2^-64, x < 0
  switch (m) {
    case 0:
      return z; // atan(+, +)
    case 1:
      return -z; // atan(-, +)
    case 2:
      return PI - (z - PI_LO); // atan(+, -)
    default:
      return z - PI_LO - PI; // atan(-, -)
  }
}

/**
 * The angle of the point (x, y), in [-pi, pi]: atan2(±0, +x) = ±0,
 * atan2(±0, -x) = ±pi, atan2(±y, 0) = ±pi/2, and the infinities as IEEE 754
 * says; NaN when either is NaN.
 */
export function atan2(y: number, x: number): number {
  // A ratio strictly between 2^-63 and 2^63 means both are finite and not zero, and none of fdlibm's
  // special cases applies: what is left of them is atan(|y/x|), placed in its quadrant.
  const q = y / x;
  const aq = q < 0 ? -q : q;
  if (aq > RATIO_MIN && aq < RATIO_MAX) {
    const z = atan(aq);
    if (x > 0) return y > 0 ? z : -z;
    return y > 0 ? PI - (z - PI_LO) : z - PI_LO - PI;
  }
  return atan2Cases(y, x);
}

const PIO2_HI = 1.570796326794896558; // 0x3FF921FB, 0x54442D18
const PIO2_LO = 6.12323399573676603587e-17; // 0x3C91A626, 0x33145C07
const PS0 = 1.66666666666666657415e-1; // 0x3FC55555, 0x55555555
const PS1 = -3.25565818622400915405e-1; // 0xBFD4D612, 0x03EB6F7D
const PS2 = 2.01212532134862925881e-1; // 0x3FC9C155, 0x0E884455
const PS3 = -4.00555345006794114027e-2; // 0xBFA48228, 0xB5688F3B
const PS4 = 7.91534994289814532176e-4; // 0x3F49EFE0, 0x7501B288
const PS5 = 3.4793310759602116757e-5; // 0x3F023DE1, 0x0DFDF709
const QS1 = -2.40339491173441421878; // 0xC0033A27, 0x1C8A2D4B
const QS2 = 2.02094576023350569471; // 0x40002AE5, 0x9C598AC8
const QS3 = -6.8828397160545329303e-1; // 0xBFE6066C, 0x1B8D0159
const QS4 = 7.70381505559019352791e-2; // 0x3FB3B8C5, 0xB12E9282

/** The rational approximation of (asin(x) - x) / x^3, as a function of z = x^2. */
function rational(z: number): number {
  const p = z * (PS0 + z * (PS1 + z * (PS2 + z * (PS3 + z * (PS4 + z * PS5)))));
  const q = 1.0 + z * (QS1 + z * (QS2 + z * (QS3 + z * QS4)));
  return p / q;
}

const TWO_M26 = 1.4901161193847656e-8;
const MIN_NORMAL = 2.2250738585072014e-308; // 2^-1022
const ASIN_NEAR_ONE = fromWords(0x3fef3333, 0); // |x| > 0.975: ix >= 0x3fef3333
const ACOS_TINY = fromWords(0x3c600001, 0); // |x| < 2^-57: ix <= 0x3c600000

/** The arcsine of x, in [-pi/2, pi/2]. asin(±0) = ±0; NaN when |x| > 1. */
export function asin(x: number): number {
  const ax = x < 0 ? -x : x;
  if (!(ax < 1)) return ax === 1 ? x * PIO2_HI : NaN; // asin(±1) = ±pi/2; |x| > 1 or NaN
  if (ax < 0.5) {
    if (ax < TWO_M26 && ax >= MIN_NORMAL) return x;
    return x + x * rational(x * x);
  }
  // 1 > |x| >= 0.5
  const z = (1 - ax) * 0.5;
  const s = Math.sqrt(z);
  const r = rational(z);
  let out: number;
  if (ax >= ASIN_NEAR_ONE) {
    out = PIO2_HI - (2 * (s + s * r) - PIO2_LO);
  } else {
    const f = clearLo(s); // f + c = sqrt(z)
    const c = (z - f * f) / (s + f);
    out = 0.5 * PIO2_HI - (2 * s * r - (PIO2_LO - 2 * c) - (0.5 * PIO2_HI - 2 * f));
  }
  return x < 0 ? -out : out;
}

/** The arccosine of x, in [0, pi]. acos(1) = 0; NaN when |x| > 1. */
export function acos(x: number): number {
  const ax = x < 0 ? -x : x;
  if (!(ax < 1)) {
    // |x| >= 1 or NaN
    if (ax === 1) return x < 0 ? 2 * PIO2_HI : 0; // acos(-1) = pi, acos(1) = 0
    return NaN;
  }
  if (ax < 0.5) {
    if (ax < ACOS_TINY) return PIO2_HI;
    return PIO2_HI - (x - (PIO2_LO - x * rational(x * x)));
  }
  if (x < 0) {
    // x < -0.5
    const z = (1.0 + x) * 0.5;
    const s = Math.sqrt(z);
    const w = rational(z) * s - PIO2_LO;
    return 2 * (PIO2_HI - (s + w));
  }
  // x > 0.5
  const z = (1.0 - x) * 0.5;
  const s = Math.sqrt(z);
  const df = clearLo(s);
  const c = (z - df * df) / (s + df);
  const w = rational(z) * s + c;
  return 2 * (df + w);
}
