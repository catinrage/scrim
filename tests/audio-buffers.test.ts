import { describe, expect, test } from "bun:test";
import { softClipCurve } from "../src/audio/buffers";

describe("soft clipper curve", () => {
  const curve = softClipCurve(0.85, 0.99);
  const at = (x: number) => curve[Math.round(((x + 1) / 2) * (curve.length - 1))]!;

  test("leaves everything under the knee untouched", () => {
    for (const x of [-0.85, -0.5, 0, 0.3, 0.84]) expect(at(x)).toBeCloseTo(x, 3);
  });

  test("rounds off above it, rising all the way, and never reaches full scale", () => {
    for (let i = 1; i < curve.length; i++) expect(curve[i]!).toBeGreaterThan(curve[i - 1]!);
    expect(at(1)).toBeLessThan(0.99);
    expect(at(1)).toBeGreaterThan(0.95);
    expect(at(-1)).toBeCloseTo(-at(1), 6);
    expect(at(0.95)).toBeLessThan(0.95);
  });
});
