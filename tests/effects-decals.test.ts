/**
 * Decals (effects track): packing stamps for the instanced draw, and the
 * client queue — stamps only when new, bounded memory, footprints that fade
 * through FadeLayer rebuilds, marks held back until the eye sees them.
 */
import { describe, expect, test } from "bun:test";
import { DecalQueue, MAX_HIDDEN, MAX_PENDING, MAX_PRINTS, PRINT_FADE, PRINT_HOLD, REFADE_EVERY, printFade } from "../src/client/systems/effects-decals";
import type { VisibilityQuery } from "../src/client/visibility";
import { DECAL_KIND, DECAL_RES, MAX_STAMPS, STAMP_FLOATS, packStamps } from "../src/render/decals";
import type { DecalStamp } from "../src/render/frame";

const stamp = (x: number, y: number, kind: number = DECAL_KIND.Blood, radius = 0.2): DecalStamp => ({ x, y, radius, rot: 0.5, kind, color: [0.3, 0.02, 0.02], alpha: 0.9, seed: 0.25 });

const eye = (see: (x: number, y: number) => boolean): VisibilityQuery => ({ enabled: true, eyeX: 0, eyeY: 0, eyeZ: 1.6, canSee: see, canSeeSoldier: see });

describe("packing stamps", () => {
  test("every field lands at its offset; quads reach past the radius for satellite drops", () => {
    const out = new Float32Array(4 * STAMP_FLOATS);
    const n = packStamps([{ ...stamp(3, 4, DECAL_KIND.Scorch, 1.5), alpha: 1.7 }], out);
    expect(n).toBe(1);
    expect(Array.from(out.subarray(0, STAMP_FLOATS)).map((v) => +v.toFixed(4))).toEqual([3, 4, 1.95, 0.5, 0.3, 0.02, 0.02, 1, 1, 0.25, 1.5, -1, 0, 0, 0, 0]);
    // A burn mark's shape parameters follow (four at most).
    packStamps([{ ...stamp(3, 4, DECAL_KIND.BurnLine, 0.4), p: [0.2, -0.5, 0.01, 0.8, 9] }], out);
    expect(Array.from(out.subarray(12, 16)).map((v) => +v.toFixed(4))).toEqual([0.2, -0.5, 0.01, 0.8]);
    // A stamp made on a surface carries its height (only tiles at that height take it).
    packStamps([{ ...stamp(3, 4, DECAL_KIND.Blood, 0.1), z: 0.95 }], out);
    expect(out[11]).toBeCloseTo(0.95, 5);
  });

  test("tiny marks still cover more than a texel, so they land on the grid", () => {
    const out = new Float32Array(STAMP_FLOATS);
    packStamps([stamp(1, 1, DECAL_KIND.BulletHole, 0.02)], out);
    expect(out[2]!).toBeGreaterThanOrEqual(0.02 + 1.5 / DECAL_RES - 1e-6);
  });

  test("control stamps, broken stamps and overflow are skipped", () => {
    const out = new Float32Array(2 * STAMP_FLOATS);
    const list = [stamp(1, 1, DECAL_KIND.FadeLayer), { ...stamp(1, 1), x: Number.NaN }, { ...stamp(1, 1), radius: 0 }, stamp(2, 2), stamp(3, 3), stamp(4, 4)];
    expect(packStamps(list, out)).toBe(2);
    expect(out[0]).toBe(2);
    expect(out[STAMP_FLOATS]).toBe(3);
  });

  test("a filter splits footprints from marks", () => {
    const out = new Float32Array(8 * STAMP_FLOATS);
    const list = [stamp(1, 1), stamp(2, 2, DECAL_KIND.Footprint), stamp(3, 3, DECAL_KIND.Scorch)];
    expect(packStamps(list, out, (s) => s.kind === DECAL_KIND.Footprint)).toBe(1);
    expect(packStamps(list, out, (s) => s.kind !== DECAL_KIND.Footprint)).toBe(2);
  });
});

describe("the decal queue", () => {
  test("a stamp is handed to exactly one frame", () => {
    const q = new DecalQueue();
    q.add(stamp(1, 1));
    const a: DecalStamp[] = [];
    q.flush(a);
    const b: DecalStamp[] = [];
    q.flush(b);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(0);
  });

  test("memory is bounded: pending, prints and hidden marks all have caps", () => {
    const q = new DecalQueue();
    for (let i = 0; i < MAX_PENDING * 3; i++) q.add(stamp(i % 50, 1));
    for (let i = 0; i < MAX_PRINTS * 3; i++) q.addPrint(i % 50, 2, 0, 0.5, [0, 0, 0], 0);
    for (let i = 0; i < MAX_HIDDEN * 3; i++) q.add(stamp(i % 50, 3), true);
    const c = q.counts;
    expect(c.pending).toBe(MAX_PENDING);
    expect(c.prints).toBe(MAX_PRINTS);
    expect(c.hidden).toBe(MAX_HIDDEN);
    const out: DecalStamp[] = [];
    q.flush(out);
    expect(out.length).toBeLessThanOrEqual(MAX_STAMPS);
  });

  test("footprints hold, then fade out through FadeLayer rebuilds every half second, then vanish", () => {
    expect(printFade(0)).toBe(1);
    expect(printFade(PRINT_HOLD + PRINT_FADE / 2)).toBeCloseTo(0.5, 6);
    expect(printFade(PRINT_HOLD + PRINT_FADE)).toBe(0);
    const q = new DecalQueue();
    q.addPrint(5, 5, 0, 0.6, [0.1, 0.08, 0.05], 0.3);
    let out: DecalStamp[] = [];
    q.flush(out);
    expect(out.map((s) => s.kind)).toEqual([DECAL_KIND.Footprint]);
    expect(out[0]!.alpha).toBeCloseTo(0.6, 6);
    // While it holds, nothing is re-sent.
    const dt = 1 / 30;
    let refades = 0;
    let lastAlpha = 1;
    for (let t = 0; t < PRINT_HOLD + PRINT_FADE + 2; t += dt) {
      q.update(dt, null);
      out = [];
      q.flush(out);
      if (out.some((s) => s.kind === DECAL_KIND.FadeLayer)) {
        refades++;
        const print = out.find((s) => s.kind === DECAL_KIND.Footprint);
        if (print) {
          expect(print.alpha).toBeLessThanOrEqual(lastAlpha + 1e-9);
          lastAlpha = print.alpha;
        }
      }
    }
    expect(refades).toBeGreaterThanOrEqual(Math.floor(PRINT_FADE / REFADE_EVERY) - 1);
    expect(refades).toBeLessThanOrEqual(Math.ceil(PRINT_FADE / REFADE_EVERY) + 2);
    expect(q.counts.prints).toBe(0);
    // Once gone, the layer is quiet.
    out = [];
    q.update(dt, null);
    q.flush(out);
    expect(out).toHaveLength(0);
  });

  test("a busy fight rebuilds the fade layer at most every half second, whatever drops or expires", () => {
    // Regression: a print pushed out by MAX_PRINTS, or one running out, used to rebuild the
    // whole layer (a full-map copy plus every live print) on the very next frame.
    const q = new DecalQueue();
    const dt = 1 / 60;
    const seconds = 40;
    const perSecond = 40;
    let refades = 0;
    let printsSent = 0;
    let t = 0;
    let owed = 0;
    for (let f = 0; f < seconds * 60; f++) {
      t += dt;
      owed += perSecond * dt;
      for (; owed >= 1; owed--) q.addPrint((t * 7) % 50, 3, 0, 0.5, [0.1, 0.08, 0.05], 0.2);
      q.update(dt, null);
      const out: DecalStamp[] = [];
      q.flush(out);
      if (out.some((s) => s.kind === DECAL_KIND.FadeLayer)) refades++;
      printsSent += out.filter((s) => s.kind === DECAL_KIND.Footprint).length;
    }
    expect(refades / seconds).toBeLessThanOrEqual(1 / REFADE_EVERY + 0.1);
    // New prints are still sent incrementally between rebuilds (about MAX_PRINTS per rebuild plus the new ones).
    expect(printsSent / seconds).toBeLessThan((MAX_PRINTS + 1) / REFADE_EVERY + perSecond * 1.5);
  });

  test("a steady trickle of expiring prints does not rebuild every time one runs out", () => {
    const q = new DecalQueue();
    const dt = 1 / 60;
    let refades = 0;
    let owed = 0;
    const seconds = 60;
    for (let f = 0; f < seconds * 60; f++) {
      owed += 5 * dt;
      for (; owed >= 1; owed--) q.addPrint(f % 50, 3, 0, 0.5, [0.1, 0.08, 0.05], 0.2);
      q.update(dt, null);
      const out: DecalStamp[] = [];
      q.flush(out);
      if (out.some((s) => s.kind === DECAL_KIND.FadeLayer)) refades++;
    }
    expect(refades / seconds).toBeLessThanOrEqual(1 / REFADE_EVERY + 0.1);
  });

  test("a print's stamp is reused between rebuilds (no allocation per print per rebuild)", () => {
    const q = new DecalQueue();
    q.addPrint(5, 5, 0, 0.6, [0.1, 0.08, 0.05], 0.3);
    const first: DecalStamp[] = [];
    q.flush(first);
    let later: DecalStamp | undefined;
    for (let i = 0; i < 60 * (PRINT_HOLD + 1) && !later; i++) {
      q.update(1 / 60, null);
      const out: DecalStamp[] = [];
      q.flush(out);
      later = out.find((s) => s.kind === DECAL_KIND.Footprint);
    }
    expect(later).toBe(first[0]);
  });

  test("marks made where the eye cannot see wait until it can", () => {
    const q = new DecalQueue();
    q.add(stamp(10, 10), true);
    let visible = false;
    const v = eye(() => visible);
    let out: DecalStamp[] = [];
    q.update(0.1, v);
    q.flush(out);
    expect(out).toHaveLength(0);
    visible = true;
    q.update(0.1, v);
    out = [];
    q.flush(out);
    expect(out).toHaveLength(1);
    expect(q.counts.hidden).toBe(0);
  });

  test("reset forgets everything", () => {
    const q = new DecalQueue();
    q.add(stamp(1, 1));
    q.addPrint(1, 1, 0, 1, [0, 0, 0], 0);
    q.add(stamp(1, 1), true);
    q.reset();
    expect(q.counts).toMatchObject({ pending: 0, prints: 0, hidden: 0 });
  });
});
