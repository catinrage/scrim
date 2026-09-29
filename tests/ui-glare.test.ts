/**
 * A flashbang's whiteout hides what the HUD pins to the world — name tags
 * with their health bars, damage numbers, the pickup hint — with the world
 * (ui/floaters.ts `glareFade`, read from the local player's `blinded`
 * status): all of it through a clear view, none through a full whiteout,
 * partly through a partial one. The HUD's own panels stay (the flash-hud
 * scenario shows both).
 */
import { describe, expect, test } from "bun:test";
import { glareFade } from "../src/ui/floaters";

describe("the whiteout fades what the HUD pins to the world", () => {
  test("clear, partial, full — and out-of-range amounts clamp", () => {
    expect(glareFade(0)).toBe(1);
    expect(glareFade(0.4)).toBeCloseTo(0.6, 12);
    expect(glareFade(1)).toBe(0);
    expect(glareFade(1.3)).toBe(0);
    expect(glareFade(-0.2)).toBe(1);
  });
});
