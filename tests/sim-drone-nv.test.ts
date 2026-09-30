/**
 * The drone feed's night vision (playtest: "quadcopter should have a toggleable night vision"): N while flying a drone
 * (`Command.equip`, the eyes' slot) switches that drone's `nv` (sim/drone/fly.ts) — its own, not another drone's, nor
 * the pilot's goggles; it starts off and goes off when its pilot hands control back (sim/drone/flight.ts). The view
 * shows it (client/systems/drone-view.ts), the HUD's NV chip with it.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { KIT } from "../src/sim/drone/drone";
import { categoryIndex } from "../src/sim/items/inventory";
import { WORN_SLOTS } from "../src/sim/items/types";
import { cmd, runTicks } from "./sim-fixtures";
import { droneSim, drones, fly, launchKit, pilotAt } from "./drone-fixtures";

const N = WORN_SLOTS.indexOf("eyes");

describe("a drone feed's night vision", () => {
  test("N switches the flown drone's own night vision; it starts off, and goes off when its pilot lets go", () => {
    const sim = droneSim();
    const a = pilotAt(sim, 10.5, 10.5);
    const b = pilotAt(sim, 30.5, 10.5);
    // A's soldier wears night-vision goggles (off): N while it flies is the drone's, not theirs.
    sim.give(a.id, "night-vision");
    const goggles = a.items.find((it) => it.def === "night-vision")!;
    const da = launchKit(sim, a);
    runTicks(sim, 64, () => new Map([[b.id, cmd({ aimAngle: b.aim, aimDist: 3, buttons: BUTTON.Fire })]]));
    runTicks(sim, 1);
    const db = drones(sim).find((d) => d.owner === b.id)!;
    expect([a.seat, b.seat]).toEqual([da.id, db.id]);
    const nv = () => [da.nv === true, db.nv === true];
    const press = (...who: (typeof a)[]) => runTicks(sim, 2, (i) => new Map(who.map((s) => [s.id, i === 0 ? { ...fly(s, 0, 0), equip: N } : fly(s, 0, 0)])));
    expect(nv()).toEqual([false, false]);
    press(a);
    expect(nv()).toEqual([true, false]);
    press(b);
    press(a);
    expect(nv()).toEqual([false, true]);
    // The pilot's own goggles are not what N switches while it flies.
    expect(goggles.on).toBe(false);
    press(a);
    expect(nv()).toEqual([true, true]);
    // Back to the soldier (the kit's key): its drone's night vision goes off; the other flies on with its own.
    runTicks(sim, 2, (i) => new Map([[a.id, i === 0 ? { ...fly(a, 0, 0), slot: categoryIndex(KIT) } : cmd()]]));
    expect(a.seat).toBe(-1);
    expect(nv()).toEqual([false, true]);
  });
});
