/**
 * The drone feed's camera (playtest: "quadcopter should have a toggleable night vision"; then "quadcopters are
 * equipped with [thermal] too"): N while flying a drone (`Command.equip`, the eyes' slot) cycles that drone's camera
 * off → night vision (`nv`) → thermal (`thermal`) → off (sim/drone/fly.ts, sim/drone/feed.ts) — its own, not another
 * drone's, nor the pilot's goggles; it starts off and goes off when its pilot hands control back (sim/drone/flight.ts).
 * The view shows it (client/systems/drone-view.ts), the HUD's chip with it.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { KIT } from "../src/sim/drone/drone";
import { feedMode } from "../src/sim/drone/feed";
import { categoryIndex } from "../src/sim/items/inventory";
import { WORN_SLOTS } from "../src/sim/items/types";
import { cmd, runTicks } from "./sim-fixtures";
import { droneSim, drones, fly, launchKit, pilotAt } from "./drone-fixtures";

const N = WORN_SLOTS.indexOf("eyes");

describe("a drone feed's camera", () => {
  test("N cycles the flown drone's own camera off → NV → thermal → off; it starts off, and goes off when its pilot lets go", () => {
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
    const modes = () => [feedMode(da), feedMode(db)];
    const press = (...who: (typeof a)[]) => runTicks(sim, 2, (i) => new Map(who.map((s) => [s.id, i === 0 ? { ...fly(s, 0, 0), equip: N } : fly(s, 0, 0)])));
    expect(modes()).toEqual(["off", "off"]);
    press(a);
    expect(modes()).toEqual(["nv", "off"]);
    expect([da.nv, da.thermal]).toEqual([true, false]);
    press(b);
    press(a);
    expect(modes()).toEqual(["thermal", "nv"]);
    expect([da.nv, da.thermal]).toEqual([false, true]);
    // The pilot's own goggles are not what N switches while it flies.
    expect(goggles.on).toBe(false);
    press(a);
    expect(modes()).toEqual(["off", "nv"]);
    press(a, b);
    press(a);
    expect(modes()).toEqual(["thermal", "thermal"]);
    // Back to the soldier (the kit's key): its drone's camera goes off; the other flies on with its own.
    runTicks(sim, 2, (i) => new Map([[a.id, i === 0 ? { ...fly(a, 0, 0), slot: categoryIndex(KIT) } : cmd()]]));
    expect(a.seat).toBe(-1);
    expect(modes()).toEqual(["off", "thermal"]);
  });
});
