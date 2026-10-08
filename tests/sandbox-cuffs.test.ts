/**
 * Handcuffs outside Heist (the owner: "I can't use handcuffs in the sandbox: I can never equip them"). They were
 * filed with the worn equipment — a category with no key, whose things are toggled and never raised —, so the Give
 * panel's cuffs went into the pouch unseen and no key ever brought them to the hands. They are a tool held in the
 * hand now (the kit pouch, key 7, as the binoculars are): given, they are raised; held, Fire held two seconds over a
 * stunned enemy cuffs him (sim/items/restrain.ts), and E does it from the pouch as Heist's guards do. Heist keeps its
 * kits and its rule: who can be cuffed, and how.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import { HEIST_KITS } from "../src/sim/content/heist";
import { applyStatus, isHeld, statusOf } from "../src/sim/damage/status";
import { cuffsOn } from "../src/sim/heist/cuffs";
import { held } from "../src/sim/items/inventory";
import { restrainOf } from "../src/sim/items/restrain";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { cuffHint } from "../src/ui/cuff-hints";
import { familyOf } from "../src/ui/give-picker";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const CONSUMABLE = CATEGORIES.get("consumable").index;

/** The sandbox (the range's mode): the player, a knife in hand, and an enemy a metre ahead of it, stunned by a taser. */
function scene(): { sim: Sim; me: Soldier; foe: Soldier } {
  const sim = rangeSim();
  expect(sim.state.mode.id).toBe("sandbox");
  const me = addAt(sim, 10.5, 4.5, { primary: null, aim: 0 });
  const foe = addAt(sim, 11.5, 4.5, { team: 1, primary: null, aim: Math.PI });
  applyStatus(sim, foe, "stunned", 1, { source: "taser", by: me.id, hold: 4 });
  return { sim, me, foe };
}

const press = (sim: Sim, s: Soldier, buttons: number, seconds: number) => runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ aimAngle: s.aim, buttons })]]));

describe("handcuffs in the sandbox", () => {
  test("the Give panel's cuffs come into the hands, and key 7 raises them again", () => {
    const { sim, me } = scene();
    sim.give(me.id, "cuffs");
    expect(held(me)?.def).toBe("cuffs");
    // Put away for the knife (key 3), then back with the pouch's key (7).
    runTicks(sim, 2, (i) => new Map([[me.id, cmd({ slot: i === 0 ? CATEGORIES.get("melee").index : -1 })]]));
    expect(held(me)?.def).toBe("knife");
    runTicks(sim, 2, (i) => new Map([[me.id, cmd({ slot: i === 0 ? CONSUMABLE : -1 })]]));
    expect(held(me)?.def).toBe("cuffs");
    // On the panel they stay with the equipment.
    expect(familyOf(ITEMS.get("cuffs"))).toBe("Equipment");
  });

  test("held, Fire held two seconds over a stunned enemy cuffs him; he is held as a caught thief is", () => {
    const { sim, me, foe } = scene();
    sim.give(me.id, "cuffs");
    const start = press(sim, me, BUTTON.Fire, 0.1);
    expect(of(start, "busy").filter((e) => e.soldierId === me.id).map((e) => [e.what, e.state])).toEqual([["restrain", "start"]]);
    expect(me.busy).toMatchObject({ what: "restrain", item: "cuffs", hold: BUTTON.Fire });
    press(sim, me, BUTTON.Fire, 2);
    expect(statusOf(foe, "cuffed")?.amount).toBe(1);
    expect(cuffsOn(sim, foe.id)).toMatchObject({ on: foe.id, owner: me.id, item: "cuffs" });
    // Long after the stun is gone he kneels where he was caught, whatever he presses.
    const at = [foe.x, foe.y] as const;
    runTicks(sim, ticks(8), () => new Map([[foe.id, cmd({ moveX: 1, buttons: BUTTON.Fire })]]));
    expect([isHeld(foe), foe.crouch, foe.x, foe.y]).toEqual([true, 1, at[0], at[1]]);
  });

  test("E cuffs from the pouch as before, and the HUD says so; nobody stunned, nothing happens", () => {
    const { sim, me, foe } = scene();
    expect(cuffHint(sim, me)).toBe("");
    sim.give(me.id, "cuffs");
    expect(cuffHint(sim, me)).toBe("Hold [E] Cuff s");
    runTicks(sim, 2, (i) => new Map([[me.id, cmd({ slot: i === 0 ? CATEGORIES.get("melee").index : -1 })]]));
    press(sim, me, BUTTON.Use, 2.1);
    expect(statusOf(foe, "cuffed")?.amount).toBe(1);
    expect(cuffHint(sim, me)).toBe("");
    const free = scene();
    free.foe.status.length = 0;
    free.sim.give(free.me.id, "cuffs");
    press(free.sim, free.me, BUTTON.Fire, 0.5);
    expect(free.me.busy).toBeNull();
  });

  test("Heist keeps its kits and its rule: the guards' cuffs, on a stunned enemy within 1.3 m, two seconds", () => {
    expect(HEIST_KITS.guards.map((e) => e.item)).toEqual(["taser", "keys", "cuffs", "duty-flashlight"]);
    expect(restrainOf(ITEMS.get("cuffs"))).toMatchObject({ kind: "restrain", time: 2, reach: 1.3, needs: "stunned", status: "cuffed" });
  });
});
