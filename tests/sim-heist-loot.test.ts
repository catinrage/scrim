/**
 * The loot (docs/plan M14; sim/heist/loot.ts): a bag taken up with E by the
 * side it belongs to, carried — where its carrier is, who is burdened: slower
 * — and put down by Drop, at a death, or when its carrier is caught; each
 * change said with a `heist` event.
 */
import { describe, expect, test } from "bun:test";
import { SENSES } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { LOOTS, STATUSES } from "../src/sim/content";
import { LOOT_BAG } from "../src/sim/content/heist";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, statusOf } from "../src/sim/damage/status";
import { carriedBy, LOOT, LOOT_REACH, spawnLoot } from "../src/sim/heist/loot";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { blow } from "./damage-fixtures";
import { addAt, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

/** A status that makes a carrier let go, as the cuffs' does (the loot's `dropsOn` names it). */
const CAUGHT = "test-caught";
withTestDefs(STATUSES, { id: CAUGHT, stack: "refresh", maxAmount: 1, hold: 5, decay: 0, keepOnDeath: false, cleansedBy: [], blockedBy: [], holds: true });
withTestDefs(LOOTS, { ...LOOT_BAG, id: "test-bag", dropsOn: [CAUGHT] });

const E = cmd({ buttons: BUTTON.Use });
/** One press of `buttons` by `s`, facing `aimAngle`. */
const press = (sim: Sim, s: Soldier, buttons: number, aimAngle = 0): void => {
  sim.step(new Map([[s.id, cmd({ buttons, aimAngle })]]));
  sim.step(new Map([[s.id, cmd({ aimAngle })]]));
};

/** A thief (team 0) and a guard (team 1) on the range, a bag lying 0.8 m in front of the thief. */
function setup(def = LOOT_BAG.id): { sim: Sim; thief: Soldier; guard: Soldier; bag: ReturnType<typeof spawnLoot> } {
  const sim = rangeSim();
  const thief = addAt(sim, 10.5, 4.5, { primary: null });
  const guard = addAt(sim, 30.5, 4.5, { team: 1, primary: null });
  const bag = spawnLoot(sim, LOOTS.get(def), { x: 11.3, y: 4.5, owner: thief.id, team: thief.team });
  return { sim, thief, guard, bag };
}

describe("the loot", () => {
  test("lies where it was put, for E: the side it belongs to takes it up, the other cannot", () => {
    const { sim, thief, guard, bag } = setup();
    expect(sim.world.all(LOOT)).toEqual([bag]);
    expect(interactable(sim, thief)).toBe(bag);
    guard.x = 12.1;
    expect(interactable(sim, guard)).toBeNull();
    // Out of reach, nobody's hands find it.
    thief.x = bag.x - LOOT_REACH - 0.2;
    expect(interactable(sim, thief)).toBeNull();
  });

  test("E takes it up: it rides with its carrier, who is laden — slower — and says so", () => {
    const { sim, thief, bag } = setup();
    const free = hold(sim, thief.id, cmd({ moveX: -1 }), 1);
    expect(free.length).toBeGreaterThan(0);
    const fast = Math.abs(thief.vx);
    thief.x = 10.5;
    const log = runTicks(sim, 1, () => new Map([[thief.id, E]]));
    expect(bag.carrier).toBe(thief.id);
    expect(carriedBy(sim, thief.id)).toBe(bag);
    expect(bag.taken).toBe(true);
    expect(of(log, "heist").map((e) => [e.what, e.by, e.entityId, e.note, e.value])).toEqual([["loot", thief.id, bag.id, "loot-bag", 1]]);
    expect(statusOf(thief, "laden")?.amount).toBe(1);
    hold(sim, thief.id, cmd({ moveX: 1 }), 1.5);
    expect(Math.abs(thief.vx)).toBeCloseTo(fast * 0.72, 6);
    expect([bag.x, bag.y]).toEqual([thief.x, thief.y]);
    // Nothing to take while it is carried, and its carrier takes no second one.
    const other = spawnLoot(sim, LOOT_BAG, { x: thief.x + 0.6, y: thief.y, owner: thief.id, team: thief.team });
    expect(interactable(sim, thief)).toBeNull();
    press(sim, thief, BUTTON.Use);
    expect(other.carrier).toBe(-1);
  });

  test("Drop puts it down a step ahead, the burden gone; a Drop held as it was taken up is no press", () => {
    const { sim, thief, bag } = setup();
    sim.step(new Map([[thief.id, cmd({ buttons: BUTTON.Use | BUTTON.Drop })]]));
    expect(bag.carrier).toBe(thief.id);
    hold(sim, thief.id, cmd({ buttons: BUTTON.Drop }), 0.2);
    expect(bag.carrier).toBe(thief.id);
    sim.step(new Map([[thief.id, cmd()]]));
    const log = runTicks(sim, 1, () => new Map([[thief.id, cmd({ buttons: BUTTON.Drop })]]));
    expect(bag.carrier).toBe(-1);
    expect(of(log, "heist").map((e) => [e.what, e.by, e.note])).toEqual([["lootDropped", thief.id, "dropped"]]);
    expect(statusOf(thief, "laden")).toBeUndefined();
    expect(bag.x).toBeCloseTo(thief.x + 0.45, 9);
    expect(bag.y).toBeCloseTo(thief.y, 9);
    // It can be taken up again.
    expect(interactable(sim, thief)).toBe(bag);
  });

  test("against a wall it is put down at the feet, never in the wall", () => {
    const { sim, thief, bag } = setup();
    press(sim, thief, BUTTON.Use);
    thief.x = 1.4;
    thief.y = 4.5;
    press(sim, thief, BUTTON.Drop, Math.PI);
    expect(bag.carrier).toBe(-1);
    expect([bag.x, bag.y]).toEqual([thief.x, thief.y]);
  });

  test("its carrier dies: it lies where he fell", () => {
    const { sim, thief, guard, bag } = setup();
    press(sim, thief, BUTTON.Use);
    applyDamage(sim, thief.id, blow({ damage: 500, attackerId: guard.id }));
    const log = runTicks(sim, 1);
    expect(bag.carrier).toBe(-1);
    expect(of(log, "heist").map((e) => [e.what, e.note])).toEqual([["lootDropped", "died"]]);
    expect([bag.x, bag.y]).toEqual([thief.x, thief.y]);
  });

  test("its carrier is caught (a status its definition names): it lets go", () => {
    const { sim, thief, guard, bag } = setup("test-bag");
    press(sim, thief, BUTTON.Use);
    expect(bag.carrier).toBe(thief.id);
    applyStatus(sim, thief, CAUGHT, 1, { source: "test", by: guard.id });
    const log = runTicks(sim, 1);
    expect(bag.carrier).toBe(-1);
    expect(of(log, "heist").map((e) => [e.what, e.by, e.note])).toEqual([["lootDropped", thief.id, "caught"]]);
    expect(statusOf(thief, "laden")).toBeUndefined();
  });

  test("running under it is heard further than a step: the bag's noise at a running step, 1.6 times a step's reach, now and then; walking, none", () => {
    const { sim, thief, bag } = setup();
    press(sim, thief, BUTTON.Use);
    const run = hold(sim, thief.id, cmd({ moveX: 1 }), 4);
    const steps = of(run, "step").filter((e) => e.loud);
    const heard = of(run, "noise");
    expect(steps.length).toBeGreaterThan(6);
    expect(heard.every((e) => e.source === "loot-bag" && e.sourceId === bag.id && e.by === thief.id)).toBe(true);
    expect(heard[0]!.reach).toBe(LOOT_BAG.noise);
    expect(LOOT_BAG.noise).toBeCloseTo(SENSES.hearStep * 1.6, 9);
    // At the first running step, then at a step once its gap has passed: three or four in four seconds, not one a step.
    expect(heard[0]!.at).toBe(steps[0]!.at);
    expect(heard.every((e) => steps.some((s) => s.at === e.at))).toBe(true);
    expect(heard.length).toBeGreaterThanOrEqual(3);
    expect(heard.length).toBeLessThan(steps.length);
    for (let i = 1; i < heard.length; i++) expect((heard[i]!.at - heard[i - 1]!.at) * TICK_DT).toBeGreaterThanOrEqual(LOOT_BAG.noiseGap - 1e-9);
    const walk = hold(sim, thief.id, cmd({ moveX: -1, buttons: BUTTON.Walk }), 2);
    expect(of(walk, "step").length).toBeGreaterThan(1);
    expect(of(walk, "noise")).toEqual([]);
  });

  test("its carrier leaves the game: it stays, nobody's burden", () => {
    const { sim, thief, bag } = setup();
    press(sim, thief, BUTTON.Use);
    sim.removeSoldier(thief.id);
    const log = runTicks(sim, 1);
    expect(bag.carrier).toBe(-1);
    expect(of(log, "heist").map((e) => e.note)).toEqual(["gone"]);
  });

  test("a restart clears it", () => {
    const { sim, thief } = setup();
    press(sim, thief, BUTTON.Use);
    sim.reset();
    expect(sim.world.all(LOOT)).toEqual([]);
    expect(statusOf(sim.state.soldiers[0]!, "laden")).toBeUndefined();
  });
});
