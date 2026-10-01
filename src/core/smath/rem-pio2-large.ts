/**
 * x rem pi/2 for huge x (|x| >= 2^20·pi/2), ported from fdlibm's k_rem_pio2.c
 * (through FreeBSD's msun as kept by musl), for double precision only: the
 * integer and fraction of (2/pi)·x from a table of 2/pi's bits, without the
 * full multiplication. Only + − × and integer operations (smath.ts).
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
import { scalbn } from "./words";

/** 2/pi after the binary point, 24 bits a term: 1584 bits, enough for every double. */
// prettier-ignore
const IPIO2 = new Int32Array([
  0xa2f983, 0x6e4e44, 0x1529fc, 0x2757d1, 0xf534dd, 0xc0db62, 0x95993c, 0x439041, 0xfe5163, 0xabdebb, 0xc561b7,
  0x246e3a, 0x424dd2, 0xe00649, 0x2eea09, 0xd1921c, 0xfe1deb, 0x1cb129, 0xa73ee8, 0x8235f5, 0x2ebb44, 0x84e99c,
  0x7026b4, 0x5f7e41, 0x3991d6, 0x398353, 0x39f49c, 0x845f8b, 0xbdf928, 0x3b1ff8, 0x97ffde, 0x05980f, 0xef2f11,
  0x8b5a0a, 0x6d1f6d, 0x367ecf, 0x27cb09, 0xb74f46, 0x3f669e, 0x5fea2d, 0x7527ba, 0xc7ebe5, 0xf17b3d, 0x0739f7,
  0x8a5292, 0xea6bfb, 0x5fb11f, 0x8d5d08, 0x560330, 0x46fc7b, 0x6babf0, 0xcfbc20, 0x9af436, 0x1da9e3, 0x91615e,
  0xe61b08, 0x659985, 0x5f14a0, 0x68408d, 0xffd880, 0x4d7327, 0x310606, 0x1556ca, 0x73a8c9, 0x60e27b, 0xc08c6b,
]);

/** pi/2 cut into chunks of 24 bits. */
const PIO2 = new Float64Array([
  1.57079625129699707031, // 0x3FF921FB, 0x40000000
  7.54978941586159635335e-8, // 0x3E74442D, 0x00000000
  5.39030252995776476554e-15, // 0x3CF84698, 0x80000000
  3.28200341580791294123e-22, // 0x3B78CC51, 0x60000000
  1.27065575308067607349e-29, // 0x39F01B83, 0x80000000
  1.22933308981111328932e-36, // 0x387A2520, 0x40000000
  2.73370053816464559624e-44, // 0x36E38222, 0x80000000
  2.16741683877804819444e-51, // 0x3569F31D, 0x00000000
]);

const TWO24 = 16777216;
const TWO_M24 = 5.9604644775390625e-8;

/** The terms of 2/pi first used (jk + 1 of them); jk = 4 is fdlibm's value for doubles. */
const JK = 4;

const F = new Float64Array(20);
const FQ = new Float64Array(20);
const Q = new Float64Array(20);
const IQ = new Int32Array(20);

/** q[from..to]: x times the terms of 2/pi from `jv + from` on (f[jx + i] = ipio2[jv + i]). */
function products(x: Float64Array, jx: number, jv: number, from: number, to: number): void {
  for (let i = from; i <= to; i++) {
    F[jx + i] = IPIO2[jv + i]!;
    let fw = 0;
    for (let k = 0; k <= jx; k++) fw += x[k]! * F[jx + i - k]!;
    Q[i] = fw;
  }
}

/**
 * y[0] + y[1] = x - N·pi/2 with |y| < pi/2; returns N's last three bits.
 * `x[0..nx-1]`: the (positive) input in 24-bit integer chunks, the first
 * scaled by 2^e0.
 */
export function remPio2Large(x: Float64Array, y: Float64Array, e0: number, nx: number): number {
  const jx = nx - 1;
  const jv = Math.max(0, ((e0 - 3) / 24) | 0);
  let q0 = e0 - 24 * (jv + 1);

  // f[i] = ipio2[jv - jx + i] (zero before the table), then q[0..JK].
  for (let i = 0; i < jx; i++) {
    const j = jv - jx + i;
    F[i] = j < 0 ? 0 : IPIO2[j]!;
  }
  products(x, jx, jv, 0, JK);

  let jz = JK;
  let n = 0;
  let ih = 0;
  let z = 0;
  for (;;) {
    // Distil q[] into iq[], in reverse.
    z = Q[jz]!;
    for (let i = 0, j = jz; j > 0; i++, j--) {
      const fw = (TWO_M24 * z) | 0;
      IQ[i] = (z - TWO24 * fw) | 0;
      z = Q[j - 1]! + fw;
    }

    // n, and the fraction left in z.
    z = scalbn(z, q0);
    z -= 8.0 * Math.floor(z * 0.125); // trim off integer >= 8
    n = z | 0;
    z -= n;
    ih = 0;
    if (q0 > 0) {
      // iq[jz - 1] is needed to determine n
      const i = IQ[jz - 1]! >> (24 - q0);
      n += i;
      IQ[jz - 1] = IQ[jz - 1]! - (i << (24 - q0));
      ih = IQ[jz - 1]! >> (23 - q0);
    } else if (q0 === 0) ih = IQ[jz - 1]! >> 23;
    else if (z >= 0.5) ih = 2;

    if (ih > 0) {
      // q > 0.5: compute 1 - q
      n += 1;
      let carry = 0;
      for (let i = 0; i < jz; i++) {
        const j = IQ[i]!;
        if (carry === 0) {
          if (j !== 0) {
            carry = 1;
            IQ[i] = 0x1000000 - j;
          }
        } else IQ[i] = 0xffffff - j;
      }
      if (q0 === 1) IQ[jz - 1] = IQ[jz - 1]! & 0x7fffff;
      else if (q0 === 2) IQ[jz - 1] = IQ[jz - 1]! & 0x3fffff;
      if (ih === 2) {
        z = 1.0 - z;
        if (carry !== 0) z -= scalbn(1.0, q0);
      }
    }

    // Recompute with more terms of 2/pi when every bit so far cancelled.
    if (z !== 0) break;
    let any = 0;
    for (let i = jz - 1; i >= JK; i--) any |= IQ[i]!;
    if (any !== 0) break;
    let k = 1;
    while (IQ[JK - k] === 0) k++; // k = the number of terms needed
    products(x, jx, jv, jz + 1, jz + k);
    jz += k;
  }

  // Chop off zero terms, or break z into 24-bit chunks.
  if (z === 0) {
    jz -= 1;
    q0 -= 24;
    while (IQ[jz] === 0) {
      jz--;
      q0 -= 24;
    }
  } else {
    z = scalbn(z, -q0);
    if (z >= TWO24) {
      const fw = (TWO_M24 * z) | 0;
      IQ[jz] = (z - TWO24 * fw) | 0;
      jz += 1;
      q0 += 24;
      IQ[jz] = fw;
    } else IQ[jz] = z | 0;
  }

  // The integer chunks as floating-point values, times pi/2.
  let fw = scalbn(1.0, q0);
  for (let i = jz; i >= 0; i--) {
    Q[i] = fw * IQ[i]!;
    fw *= TWO_M24;
  }
  for (let i = jz; i >= 0; i--) {
    fw = 0;
    for (let k = 0; k <= JK && k <= jz - i; k++) fw += PIO2[k]! * Q[i + k]!;
    FQ[jz - i] = fw;
  }

  // Compress fq[] into y[0] + y[1].
  fw = 0;
  for (let i = jz; i >= 0; i--) fw += FQ[i]!;
  y[0] = ih === 0 ? fw : -fw;
  fw = FQ[0]! - fw;
  for (let i = 1; i <= jz; i++) fw += FQ[i]!;
  y[1] = ih === 0 ? fw : -fw;
  return n & 7;
}
