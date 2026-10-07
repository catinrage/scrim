/**
 * Body armour on the HUD, functional (ui/armour-hud.ts): the piece worn named on the vitals' line, the stealth suit's
 * "Cloaked" while it hides its wearer, a blast vest's hint and its arming bar.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { TICK_DT } from "../src/sim/types";
import { armourHud, DETONATE_HINT } from "../src/ui/armour-hud";
import { addAt, cmd, rangeSim, runTicks } from "./sim-fixtures";

describe("the armour's line", () => {
  test("nothing worn, nothing shown; a piece by its name; down, nothing", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    expect(armourHud(s, sim.state.tick)).toBeNull();
    sim.give(s.id, "plate-carrier");
    expect(armourHud(s, sim.state.tick)).toEqual({ name: "Plate carrier", item: "plate-carrier", state: "", hint: "", arming: -1 });
    s.alive = false;
    expect(armourHud(s, sim.state.tick)).toBeNull();
  });

  test("the stealth suit says it is cloaked while it hides its wearer, and not for a second after a shot", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    sim.give(s.id, "stealth-suit");
    runTicks(sim, 2);
    expect(armourHud(s, sim.state.tick)).toMatchObject({ name: "Stealth suit", state: "Cloaked" });
    s.sinceShot = 0;
    runTicks(sim, 1);
    expect(armourHud(s, sim.state.tick)?.state).toBe("");
  });

  test("a blast vest: the key to hold, and a bar filling while it arms", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    sim.give(s.id, "blast-vest");
    expect(armourHud(s, sim.state.tick)).toEqual({ name: "Blast vest", item: "blast-vest", state: "", hint: DETONATE_HINT, arming: -1 });
    expect(DETONATE_HINT).toBe("[Y] Hold to detonate");
    runTicks(sim, 20, () => new Map([[s.id, cmd({ buttons: BUTTON.Detonate })]]));
    expect(armourHud(s, sim.state.tick)!.arming).toBeCloseTo((19 * TICK_DT) / 0.6, 9);
  });
});
