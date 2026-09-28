import { describe, expect, test } from "bun:test";
import { SMOKE_SWELL, smokeExtent } from "../src/sim/smoke";

const cloud = (age: number) => ({ id: 1, x: 0, y: 0, age, duration: 15, radius: 3.5, carves: [] });

describe("smoke extent", () => {
  test("swells from nothing to full size over SMOKE_SWELL seconds", () => {
    expect(smokeExtent(cloud(0))).toEqual({ radius: 0, density: 0 });
    const mid = smokeExtent(cloud(SMOKE_SWELL / 2));
    expect(mid.radius).toBeGreaterThan(0);
    expect(mid.radius).toBeLessThan(3.5);
    expect(smokeExtent(cloud(SMOKE_SWELL))).toEqual({ radius: 3.5, density: 1 });
  });

  test("holds, then thins out to nothing at the end", () => {
    expect(smokeExtent(cloud(10)).density).toBe(1);
    const late = smokeExtent(cloud(14));
    expect(late.density).toBeGreaterThan(0);
    expect(late.density).toBeLessThan(1);
    expect(smokeExtent(cloud(15)).density).toBe(0);
  });
});
