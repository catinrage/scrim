import { describe, expect, test } from "bun:test";
import { DECAL_KIND } from "../src/render/decal-layout";
import type { DecalStamp } from "../src/render/frame";
import { extendRut, mudPrint, newRut, onMud, RUT_STEP } from "../src/client/systems/mud-marks";
import { FLOOR } from "../src/sim/map-types";

describe("the marks mud keeps (client/systems/mud-marks.ts)", () => {
  test("a wheel driven across mud lays one rut of segments that abut, end to start, with no gap and no overlap", () => {
    const rut = newRut();
    const out: DecalStamp[] = [];
    // Along a gentle curve, a little each frame.
    for (let i = 0; i <= 200; i++) {
      const t = i * 0.05;
      extendRut(rut, t, Math.sin(t * 0.3), true, 0.6, false, out);
    }
    expect(out.length).toBeGreaterThan(20);
    for (let k = 0; k < out.length; k++) {
      const s = out[k]!;
      expect(s.kind).toBe(DECAL_KIND.MudRut);
      const half = s.p![0]!;
      expect(half * 2).toBeGreaterThanOrEqual(RUT_STEP - 1e-9);
      // Its quad reaches past its own ends (the ridges need the room).
      expect(s.radius).toBeGreaterThanOrEqual(half);
      if (k === 0) continue;
      const prev = out[k - 1]!;
      const endX = prev.x + Math.cos(prev.rot) * prev.p![0]!;
      const endY = prev.y + Math.sin(prev.rot) * prev.p![0]!;
      const startX = s.x - Math.cos(s.rot) * half;
      const startY = s.y - Math.sin(s.rot) * half;
      expect(Math.hypot(endX - startX, endY - startY)).toBeLessThan(1e-9);
      // The lugs run on: the phase moves by the distance between the middles, modulo the lugs' period.
      const period = (Math.PI * 2) / 37;
      const step = (prev.p![0]! + half) % period;
      const moved = (s.p![1]! - prev.p![1]! + period) % period;
      expect(Math.min(Math.abs(moved - step), period - Math.abs(moved - step))).toBeLessThan(1e-6);
    }
  });

  test("off mud the rut breaks, and starts again where the wheel next touches mud; a jump leaves none", () => {
    const rut = newRut();
    const out: DecalStamp[] = [];
    extendRut(rut, 0, 0, true, 0.5, false, out);
    extendRut(rut, 1, 0, true, 0.5, false, out);
    expect(out.length).toBe(1);
    extendRut(rut, 2, 0, false, 0.5, false, out);
    extendRut(rut, 3, 0, true, 0.5, false, out);
    expect(out.length).toBe(1);
    extendRut(rut, 3.5, 0, true, 0.5, false, out);
    expect(out.length).toBe(2);
    expect(out[1]!.x).toBeCloseTo(3.25, 9);
    extendRut(rut, 9, 0, true, 0.5, false, out);
    expect(out.length).toBe(2);
  });

  test("a print in mud is a mark that stays, on the floor; only mud's floor counts", () => {
    const s = mudPrint(4.5, 2.5, 1, 0.3);
    expect(s.kind).toBe(DECAL_KIND.MudPrint);
    expect(s.z).toBe(0);
    const map = { floorAt: (tx: number) => (tx === 1 ? FLOOR.mud : FLOOR.sand), groundAt: (x: number) => (x > 1.5 ? 0.9 : 0) };
    expect(onMud(map, 1.2, 0)).toBe(true);
    expect(onMud(map, 1.7, 0)).toBe(false);
    expect(onMud(map, 0.5, 0)).toBe(false);
  });
});
