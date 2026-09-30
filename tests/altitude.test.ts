/**
 * What flies high, as the camera shows it (client/altitude.ts; the playtest: a mortar's shell vanished at the top of
 * its arc and popped back lower): its own height up to half the camera's, then eased under the lens — continuously,
 * climbing all the while, never reaching `to` of the camera's height — and softer the higher it truly is.
 */
import { describe, expect, test } from "bun:test";
import { ALTITUDE, altitudeBlur, shownHeight } from "../src/client/altitude";

const CAM = 20.4;

describe("shownHeight", () => {
  test("up to half the camera's height, the true height", () => {
    for (const z of [0, 1.2, 6, CAM * ALTITUDE.from]) expect(shownHeight(z, CAM)).toBe(z);
  });

  test("above it: climbing with the true height, no jump where it starts, never at or over the lens", () => {
    const from = CAM * ALTITUDE.from;
    expect(shownHeight(from + 1e-4, CAM) - from).toBeCloseTo(1e-4, 7);
    let last = from;
    for (let z = from + 0.5; z <= 120; z += 0.5) {
      const shown = shownHeight(z, CAM);
      expect(shown).toBeGreaterThan(last);
      expect(shown).toBeLessThan(CAM * ALTITUDE.to);
      last = shown;
    }
    // A shell at the top of its steepest arc (~89 m) is drawn just under the cap.
    expect(shownHeight(89, CAM)).toBeGreaterThan(CAM * ALTITUDE.to - 0.01);
  });

  test("it scales with the camera: over the mortar's targeting view (87 m up) a shell at 60 m is drawn lower, still over 44 m", () => {
    const shown = shownHeight(60, 87);
    expect(shown).toBeLessThan(60);
    expect(shown).toBeGreaterThan(87 * ALTITUDE.from);
  });
});

describe("altitudeBlur", () => {
  test("sharp up to half the camera's height, then softer the higher it truly is, toward 1", () => {
    expect(altitudeBlur(CAM * ALTITUDE.from, CAM)).toBe(0);
    expect(altitudeBlur(3, CAM)).toBe(0);
    const a = altitudeBlur(20, CAM);
    const b = altitudeBlur(60, CAM);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(1);
  });
});
