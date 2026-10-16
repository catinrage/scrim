/**
 * An icon per mode (the Arsenal polish): a `ModeLook` may name its own icon, `lookOf(item, mode)` carries it, and
 * the HUD shows the icon of the mode the gun in hand is in — the USP-S and the M4A1-S without their cans when they
 * are bare. Generic: any item whose mode looks name an icon.
 */
import { describe, expect, test } from "bun:test";
import { ICONS, ITEM_LOOKS, lookOf } from "../src/client/looks";
import { ITEMS } from "../src/sim/content";
import { held } from "../src/sim/items/inventory";
import { heldIcon, hudModel } from "../src/ui/format";
import { addAt, arm, rangeSim } from "./sim-fixtures";
import { shipped } from "./test-defs";

/** How far right an icon's path reaches (its muzzle, in the 64 × 20 frame): its absolute coordinates' x. */
function reach(path: string): number {
  let x = 0;
  let far = 0;
  // Every command here is absolute (M, L, H, Q, Z) or a relative rectangle (h w v h −w z).
  for (const m of path.matchAll(/([MLHVQhvZz])([^MLHVQhvZz]*)/g)) {
    const nums = [...m[2]!.matchAll(/-?\d+(\.\d+)?/g)].map((n) => Number(n[0]));
    if (m[1] === "M" || m[1] === "L" || m[1] === "Q") for (let i = 0; i < nums.length; i += 2) x = nums[i]!;
    else if (m[1] === "H") x = nums[nums.length - 1]!;
    else if (m[1] === "h") x += nums[0]!;
    far = Math.max(far, x);
  }
  return far;
}

describe("an icon per mode", () => {
  test("the USP-S and the M4A1-S bare show their bare icons; with the can on, their own", () => {
    for (const id of ["usp-s", "m4a1s"]) {
      expect({ id, on: lookOf(id, 0)!.icon, bare: lookOf(id, 1)!.icon, none: lookOf(id)!.icon }).toEqual({ id, on: id, bare: `${id}-bare`, none: id });
    }
  });

  test("every mode's icon is in ICONS, and a mode without one shows the item's", () => {
    for (const look of shipped(ITEM_LOOKS.all)) {
      for (const m of look.modes ?? []) if (m.icon) expect({ id: look.id, mode: m.mode, icon: ICONS.find(m.icon) !== undefined }).toEqual({ id: look.id, mode: m.mode, icon: true });
      const modes = ITEMS.find(look.id)?.modes ?? [];
      modes.forEach((mode, i) => {
        const own = look.modes?.find((m) => m.mode === mode.id)?.icon;
        expect({ id: look.id, mode: mode.id, icon: lookOf(look.id, i)!.icon }).toEqual({ id: look.id, mode: mode.id, icon: own ?? look.icon });
      });
    }
    // The Glock's burst and the FAMAS's selector name no icon of their own.
    expect([lookOf("glock-18", 1)!.icon, lookOf("famas", 1)!.icon]).toEqual(["glock-18", "famas"]);
  });

  test("the bare icons are the guns without their cans: shorter, and the USP-S's centred as a pistol's", () => {
    const path = (id: string) => ICONS.get(id).path;
    expect(reach(path("m4a1s-bare"))).toBeLessThan(reach(path("m4a1s")) - 8);
    expect(reach(path("usp-s-bare"))).toBeLessThan(reach(path("usp-s")) - 8);
    // A pistol's icon sits in the middle of the frame: the bare USP-S reaches as far as the Glock's, give or take.
    expect(Math.abs(reach(path("usp-s-bare")) - reach(path("glock-18")))).toBeLessThan(4);
  });

  test("the HUD shows the icon of the mode in hand, and follows it as the can comes off and goes on", () => {
    for (const id of ["usp-s", "m4a1s"]) {
      const sim = rangeSim({ rules: { infiniteAmmo: true } });
      const s = addAt(sim, 5.5, 4.5);
      const it = arm(sim, s, id);
      // It comes bare (sim/items/modes.ts startMode); screwed on, its own icon.
      expect({ id, icon: hudModel(s, sim.state.rules).weapon }).toEqual({ id, icon: `${id}-bare` });
      it.mode = 0;
      expect({ id, icon: hudModel(s, sim.state.rules).weapon }).toEqual({ id, icon: id });
      it.mode = 1;
      expect({ id, icon: hudModel(s, sim.state.rules).weapon, held: heldIcon(s) }).toEqual({ id, icon: `${id}-bare`, held: `${id}-bare` });
      it.mode = 0;
      expect({ id, icon: heldIcon(s) }).toEqual({ id, icon: id });
      expect(held(s)!.def).toBe(id);
    }
    // A gun without modes shows its own icon, as ever.
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "p250");
    expect(heldIcon(s)).toBe("p250");
  });
});
