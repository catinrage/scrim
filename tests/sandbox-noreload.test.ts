/**
 * The sandbox's "No reloads" (F1 › Rules; `?noreload=1`; SimRules.noReloads):
 * firing never lowers the magazine — a shot, a shotgun's round of pellets, a
 * launch, a laser's cell, a chainsaw's fuel (sim/items/reload.ts `spendRound`, the one place a
 * firing spends one) — so no reload is ever needed or triggered, while the
 * heat, the spin and the charge still apply. Off by default.
 */
import { describe, expect, test } from "bun:test";
import { rulesFrom } from "../src/client/game";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { optionsFromQuery } from "../src/client/url-options";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { held } from "../src/sim/items/inventory";
import { DEFAULT_RULES } from "../src/sim/state";
import { sandboxStatus } from "../src/ui/format";
import { keptFields } from "../src/client/config/store";
import { addAt, arm, cmd, hold, of, rangeSim } from "./sim-fixtures";

const UP = -Math.PI / 2;
const FIRE = cmd({ buttons: BUTTON.Fire, aimAngle: UP });

/** A soldier on the range with `id` in hand, loaded, under `noReloads`. */
function shooter(id: string, noReloads: boolean) {
  const sim = rangeSim({ rules: { noReloads } });
  const s = addAt(sim, 5.5, 4.5, { aim: UP });
  arm(sim, s, id);
  return { sim, s, item: held(s)! };
}

describe("no reloads", () => {
  test("off by default: the sim's rule, the setting, the URL and the preferences", () => {
    expect(DEFAULT_RULES.noReloads).toBe(false);
    expect(DEFAULT_SETTINGS.noReloads).toBe(false);
    expect(rulesFrom(DEFAULT_SETTINGS).noReloads).toBe(false);
    expect(rulesFrom({ ...DEFAULT_SETTINGS, noReloads: true }).noReloads).toBe(true);
    expect(optionsFromQuery(new URLSearchParams("noreload=1")).settings?.noReloads).toBe(true);
    expect(optionsFromQuery(new URLSearchParams("noreload=0")).settings?.noReloads).toBe(false);
    expect(optionsFromQuery(new URLSearchParams("")).settings?.noReloads).toBeUndefined();
    expect(keptFields({ ...DEFAULT_SETTINGS, noReloads: true }).noReloads).toBe(true);
    expect(keptFields({ noReloads: "yes" }).noReloads).toBeUndefined();
    expect(sandboxStatus(DEFAULT_SETTINGS)).not.toContain("No reloads");
    expect(sandboxStatus({ ...DEFAULT_SETTINGS, noReloads: true })).toContain("No reloads");
  });

  test("the magazine never drops, so it never runs dry or reloads; off, it empties and reloads", () => {
    const on = shooter("carbine", true);
    const mag = on.item.mag;
    const log = hold(on.sim, on.s.id, FIRE, 4);
    expect(of(log, "shot").length).toBeGreaterThan(mag);
    expect(on.item.mag).toBe(mag);
    expect(of(log, "shot").every((e) => e.mag === mag)).toBe(true);
    expect(of(log, "reload")).toHaveLength(0);
    expect(of(log, "dryfire")).toHaveLength(0);
    const off = shooter("carbine", false);
    const offLog = hold(off.sim, off.s.id, FIRE, 4);
    expect(of(offLog, "reload").length).toBeGreaterThan(0);
  });

  test("a shotgun's round of pellets and a launcher's rocket spend nothing: the RPG stays loaded", () => {
    const pump = shooter("scattergun", true);
    const shells = pump.item.mag;
    hold(pump.sim, pump.s.id, FIRE, 2);
    expect(pump.item.mag).toBe(shells);
    const rpg = shooter("rpg7", true);
    const log = hold(rpg.sim, rpg.s.id, FIRE, 1);
    expect(of(log, "shot")).toHaveLength(1);
    expect(rpg.item.mag).toBe(ITEMS.get("rpg7").ammo!.magazine);
    expect(of(log, "reload")).toHaveLength(0);
  });

  test("the heat still builds: the minigun overheats and locks as ever", () => {
    const { sim, s, item } = shooter("m134", true);
    const mag = item.mag;
    const log = hold(sim, s.id, FIRE, 9);
    expect(of(log, "overheat").map((e) => e.locked)).toEqual([true]);
    expect(held(s)!.locked).toBe(true);
    expect(item.mag).toBe(mag);
  });

  test("the laser rifle's cell follows the same rule", () => {
    const { sim, s, item } = shooter("laser-rifle", true);
    const cell = item.mag;
    const log = hold(sim, s.id, FIRE, 1);
    expect(of(log, "beam").length).toBeGreaterThan(10);
    expect(item.mag).toBe(cell);
    const off = shooter("laser-rifle", false);
    hold(off.sim, off.s.id, FIRE, 1);
    expect(off.item.mag).toBeLessThan(cell);
  });

  test("the chainsaw's fuel follows the same rule", () => {
    const { sim, s, item } = shooter("chainsaw", true);
    const fuel = item.mag;
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1.5);
    expect(item.spin).toBe(1);
    expect(of(log, "melee").length).toBeGreaterThan(5);
    expect(item.mag).toBe(fuel);
  });
});
