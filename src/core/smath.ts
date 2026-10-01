/**
 * smath: the sim's maths, the same bits in every JavaScript engine
 * (decision D18).
 *
 * `Math.sin`, `Math.atan2`, `Math.hypot`, `Math.exp`, `Math.pow` … are only
 * "implementation-approximated": JavaScriptCore (Bun: the tests, the golden
 * master, the dedicated server) and V8 (Chrome, the desktop app, Node) differ
 * in their last bits, and one bit is enough for a fight to take another turn.
 * These are built ONLY from what IEEE 754 and ECMAScript define exactly:
 * + − × ÷, `Math.sqrt`, abs, floor, ceil, round, trunc, sign, min, max,
 * fround, and a double's words read through typed arrays. So a replay, the
 * golden master and a client's prediction agree with the server bit for bit.
 *
 * The rule (tests/smath-lint.test.ts enforces it): every module the
 * sim's results depend on (src/sim, src/maps and the core modules they
 * import) calls these, never the transcendental `Math.*`; a square is
 * `x * x`, a cube `x * x * x`, any other power `smath.pow`.
 *
 *     import * as smath from "../core/smath";
 *     const d = smath.hypot(dx, dy);
 *
 * Accuracy: under 1 ulp for the fdlibm functions (under 2 for hypot), the
 * special values of `Math.*` (±0, ±Infinity, NaN). Cost: hypot is several
 * times faster than `Math.hypot`; sin and cos cost what the native ones do in
 * JavaScriptCore and about twice that in V8 (20 ns); the sim's tick, a few
 * per cent more.
 *
 * sin, cos, tan, atan, atan2, asin, acos, exp, log, pow and cbrt are ports of
 * fdlibm (smath/*.ts), whose notice is kept here and in each of them:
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
export { exp, log } from "./smath/exp";
export { acos, asin, atan, atan2 } from "./smath/inverse";
export { cbrt, pow } from "./smath/pow";
export { cos, sin, tan } from "./smath/trig";

/** Below this, a sum of squares has lost bits to underflow (2^-969: a term may be subnormal). */
const TINY = 2.004168360008973e-292;
const SCALE_UP = 4.149515568880993e180; // 2^600
const SCALE_DOWN = 2.409919865102884e-181; // 2^-600

/** A length whose squares overflow or underflow: the same sum, scaled by 2^±600 first. */
function scaled(x: number, y: number, z: number): number {
  x = Math.abs(x);
  y = Math.abs(y);
  z = Math.abs(z);
  if (x === Infinity || y === Infinity || z === Infinity) return Infinity; // even beside a NaN, as Math.hypot
  const m = Math.max(x, y, z);
  if (m !== m) return NaN;
  if (m === 0) return 0;
  const up = m < 1 ? SCALE_UP : SCALE_DOWN;
  x *= up;
  y *= up;
  z *= up;
  return Math.sqrt(x * x + y * y + z * z) * (m < 1 ? SCALE_DOWN : SCALE_UP);
}

/** √(x² + y²): the length of (x, y). */
export function hypot(x: number, y: number): number {
  const s = x * x + y * y;
  if (s > TINY && s < Infinity) return Math.sqrt(s);
  return scaled(x, y, 0);
}

/** √(x² + y² + z²): the length of (x, y, z). */
export function hypot3(x: number, y: number, z: number): number {
  const s = x * x + y * y + z * z;
  if (s > TINY && s < Infinity) return Math.sqrt(s);
  return scaled(x, y, z);
}
