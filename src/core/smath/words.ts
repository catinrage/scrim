/**
 * A double's two 32-bit words, read and written through typed arrays, and the
 * exact powers of two: what fdlibm does with `__HI(x)`, `__LO(x)` and
 * `scalbn`. Every engine stores the same IEEE 754 bits, so these are
 * bit-identical everywhere (smath.ts says why that matters).
 */
const F64 = new Float64Array(1);
const I32 = new Int32Array(F64.buffer);

F64[0] = 1;
if (I32[1] !== 0x3ff00000) throw new Error("smath reads a double's words little-endian: this machine is not");

/** The high word of `x` (sign, exponent, top 20 bits of the mantissa), as a signed 32-bit integer. */
export function hi(x: number): number {
  F64[0] = x;
  return I32[1]!;
}

/** The low word of `x` (the mantissa's low 32 bits), as a signed 32-bit integer (`>>> 0` for its unsigned value). */
export function lo(x: number): number {
  F64[0] = x;
  return I32[0]!;
}

/** The double with these high and low words. */
export function fromWords(high: number, low: number): number {
  I32[1] = high;
  I32[0] = low;
  return F64[0]!;
}

/** `x` with its low word cleared (fdlibm's `SET_LOW_WORD(x, 0)`): its leading 21 bits. */
export function clearLo(x: number): number {
  F64[0] = x;
  I32[0] = 0;
  return F64[0]!;
}

/** `x` with its high word replaced (fdlibm's `SET_HIGH_WORD`). */
export function withHi(x: number, high: number): number {
  F64[0] = x;
  I32[1] = high;
  return F64[0]!;
}

const TWO_1023 = fromWords(0x7fe00000, 0); // 2^1023
const TWO_M969 = fromWords(0x03600000, 0); // 2^-1022 · 2^53

/**
 * x · 2^n, rounded once (musl's scalbn: the steps keep a subnormal result
 * from being rounded twice).
 */
export function scalbn(x: number, n: number): number {
  let y = x;
  if (n > 1023) {
    y *= TWO_1023;
    n -= 1023;
    if (n > 1023) {
      y *= TWO_1023;
      n -= 1023;
      if (n > 1023) n = 1023;
    }
  } else if (n < -1022) {
    y *= TWO_M969;
    n += 1022 - 53;
    if (n < -1022) {
      y *= TWO_M969;
      n += 1022 - 53;
      if (n < -1022) n = -1022;
    }
  }
  return y * fromWords((0x3ff + n) << 20, 0);
}
