import { describe, expect, test } from "bun:test";
import { rulesFrom } from "../src/client/game";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { sandboxStatus } from "../src/ui/format";

describe("sandbox friendly fire", () => {
  test("is off by default and reaches the sim's rules when switched on", () => {
    expect(DEFAULT_SETTINGS.friendlyFire).toBe(false);
    expect(rulesFrom(DEFAULT_SETTINGS).friendlyFire).toBe(false);
    expect(rulesFrom({ ...DEFAULT_SETTINGS, friendlyFire: true }).friendlyFire).toBe(true);
  });

  test("shows in the HUD's rule badges only when on", () => {
    expect(sandboxStatus(DEFAULT_SETTINGS)).not.toContain("Friendly fire");
    expect(sandboxStatus({ ...DEFAULT_SETTINGS, friendlyFire: true })).toContain("Friendly fire");
  });
});
