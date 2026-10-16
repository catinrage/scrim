/**
 * The reload clips are timed on the rig's keyframes (tools/reload-sfx/timelines.ts): an animation changed without
 * them is a sound out of step. Each event's moment is checked against what the rig does there.
 */
import { describe, expect, test } from "bun:test";
import { lookOf } from "../src/client/looks";
import { MAG_STATE } from "../src/client/rig/body";
import { magReload, pumpTravel, type ActionLayer } from "../src/client/rig/reloads";
import { BELT_KEYS, CARTRIDGE, CYLINDER, MAG_KEYS, MUZZLE, REFUEL, SHELL_KEYS, type Mark } from "../tools/reload-sfx/timelines";

const E = 0.006;

/** The rig's reload of `item` at fraction `u`. */
function at(item: string, u: number): ActionLayer {
  const layer = magReload(lookOf(item)!, u);
  if (!layer) throw new Error(`${item} has no magazine-style reload`);
  return layer;
}

const markOf = (marks: readonly Mark[], clip: string): number => marks.find((m) => m.clip === clip)!.u;

describe("a magazine's clips sit on the rig's keys", () => {
  for (const item of ["m4a4", "glock-18", "ak47", "awp", "p90"]) {
    test(`${item}: out of the well, seated`, () => {
      expect(at(item, MAG_KEYS.out - E).mag).toBe(MAG_STATE.In);
      expect(at(item, MAG_KEYS.out).mag).toBe(MAG_STATE.InHand);
      expect(at(item, MAG_KEYS.seat - E).mag).toBe(MAG_STATE.InHand);
      expect(at(item, MAG_KEYS.seat).mag).toBe(MAG_STATE.In);
    });
  }

  test("the off hand's handle: back at its stop, then home", () => {
    for (const item of ["m4a4", "glock-18", "mp7", "mag7"]) {
      expect(lookOf(item)!.reload).not.toBe("bolt-right");
      expect(at(item, MAG_KEYS.offBack - 2 * E).action).toBeLessThan(1);
      expect(at(item, MAG_KEYS.offBack).action).toBeCloseTo(1, 6);
      expect(at(item, MAG_KEYS.home - E).action).toBeGreaterThan(0);
      expect(at(item, MAG_KEYS.home).action).toBeCloseTo(0, 6);
    }
  });

  test("the firing hand's bolt: closed as it is lifted, back at its stop, home, closed as it is turned down", () => {
    for (const item of ["ak47", "awp", "garand"]) {
      expect(lookOf(item)!.reload).toBe("bolt-right");
      expect(at(item, MAG_KEYS.boltUp).action).toBeCloseTo(0, 6);
      expect(at(item, MAG_KEYS.boltBack).action).toBeCloseTo(1, 6);
      expect(at(item, MAG_KEYS.home - E).action).toBeGreaterThan(0);
      expect(at(item, MAG_KEYS.home).action).toBeCloseTo(0, 6);
      expect(at(item, MAG_KEYS.boltDown).action).toBeCloseTo(0, 6);
    }
  });
});

describe("the other reloads' clips sit on their keys", () => {
  test("a belt box: the cover lifted, the box off and on, the cover slammed", () => {
    for (const item of ["m249", "m134", "flamethrower"]) {
      expect(at(item, BELT_KEYS.cover).action).toBeCloseTo(0, 6);
      expect(at(item, BELT_KEYS.cover + 0.03).action).toBeGreaterThan(0);
      expect(at(item, BELT_KEYS.off + 0.011).mag).toBe(MAG_STATE.Out);
      expect(at(item, BELT_KEYS.on - E).mag).toBe(MAG_STATE.InHand);
      expect(at(item, BELT_KEYS.on).mag).toBe(MAG_STATE.In);
      expect(at(item, BELT_KEYS.slam - 0.02).action).toBeGreaterThan(0);
      expect(at(item, BELT_KEYS.slam).action).toBeCloseTo(0, 6);
    }
  });

  test("a revolver: the crane swung out, the speedloader let go, the crane shut", () => {
    expect(at("r8-revolver", markOf(CYLINDER, "revolver-open")).crane).toBeCloseTo(0, 6);
    expect(at("r8-revolver", markOf(CYLINDER, "revolver-open") + 0.02).crane).toBeGreaterThan(0);
    expect(at("r8-revolver", markOf(CYLINDER, "revolver-load") - E).mag).toBe(MAG_STATE.InHand);
    expect(at("r8-revolver", markOf(CYLINDER, "revolver-load")).mag).toBe(MAG_STATE.Out);
    expect(at("r8-revolver", markOf(CYLINDER, "revolver-close") - 0.02).crane).toBeGreaterThan(0);
    expect(at("r8-revolver", markOf(CYLINDER, "revolver-close")).crane).toBeCloseTo(0, 6);
  });

  test("the RPG: the rocket seated, the hammer back", () => {
    expect(at("rpg7", markOf(MUZZLE, "rpg-rocket-seat") - E).mag).toBe(MAG_STATE.InHand);
    expect(at("rpg7", markOf(MUZZLE, "rpg-rocket-seat")).mag).toBe(MAG_STATE.In);
    expect(at("rpg7", markOf(MUZZLE, "rpg-hammer")).action).toBeCloseTo(1, 6);
  });

  test("the taser's cartridge off and on; the chainsaw's can taken", () => {
    expect(at("taser", markOf(CARTRIDGE, "taser-cart-off")).mag).toBe(MAG_STATE.InHand);
    expect(at("taser", markOf(CARTRIDGE, "taser-cart-on") - E).mag).toBe(MAG_STATE.InHand);
    expect(at("taser", markOf(CARTRIDGE, "taser-cart-on")).mag).toBe(MAG_STATE.In);
    expect(at("chainsaw", markOf(REFUEL, "can-lift") - E).mag).toBe(MAG_STATE.In);
    expect(at("chainsaw", markOf(REFUEL, "can-lift")).mag).toBe(MAG_STATE.InHand);
  });

  test("a tube's closing stage: back at its stop, then home", () => {
    expect(pumpTravel(SHELL_KEYS.back, 0)).toBeCloseTo(1, 6);
    expect(pumpTravel(SHELL_KEYS.home - E, 0)).toBeGreaterThan(0);
    expect(pumpTravel(SHELL_KEYS.home, 0)).toBeCloseTo(0, 6);
  });
});
