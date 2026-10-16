/**
 * The cuffs (docs/plan M14; sim/items/restrain.ts, sim/heist/cuffs.ts): a
 * guard within reach of a stunned thief holds E for two seconds — the stun
 * kept on under his hands — and the thief is cuffed: held for good, the
 * cuffs on him as an entity. Let go, walk off or be hit and the work is
 * lost. What a caught thief carried falls.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS, LOOTS, STATUSES } from "../src/sim/content";
import { CUFFS as CUFFS_ITEM, LOOT_BAG } from "../src/sim/content/heist";
import { applyStatus, isHeld, statusOf } from "../src/sim/damage/status";
import { tase } from "../src/sim/damage/stun";
import { CUFFS, cuffsOn } from "../src/sim/heist/cuffs";
import { carriedBy, LOOT, spawnLoot } from "../src/sim/heist/loot";
import { hasBehaviour } from "../src/sim/items/behaviours";
import { restrainOf, restrainTarget } from "../src/sim/items/restrain";
import { putIn } from "../src/sim/loadout";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";

const ACTION = restrainOf(CUFFS_ITEM)!;
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const E = (s: Soldier, extra: Partial<Parameters<typeof cmd>[0]> = {}) => cmd({ aimAngle: s.aim, buttons: BUTTON.Use, ...extra });
const holdUse = (sim: Sim, who: Soldier, seconds: number): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[who.id, E(who)]]));
const heist = (log: readonly Logged[]) => of(log, "heist").map((e) => [e.what, e.by, e.target]);
const busyOf = (log: readonly Logged[], who: Soldier) => of(log, "busy").filter((e) => e.soldierId === who.id).map((e) => [e.what, e.state, e.reason ?? ""]);

/** A guard (team 1) with cuffs a metre east of a thief (team 0), facing him; the thief stunned for `stun` s when given. */
function setup(stun = 3): { sim: Sim; thief: Soldier; guard: Soldier } {
  const sim = rangeSim();
  const thief = addAt(sim, 10.5, 4.5, { primary: null });
  const guard = addAt(sim, 11.5, 4.5, { team: 1, primary: null, aim: Math.PI });
  putIn(sim.state, guard, "cuffs");
  if (stun > 0) applyStatus(sim, thief, ACTION.needs, 1, { source: "taser", by: guard.id, hold: stun });
  return { sim, thief, guard };
}

describe("the cuffs", () => {
  test("are a tool with an action of their own: two seconds on a stunned enemy within 1.3 m, and a status that holds", () => {
    // (In the kit pouch, key 7: held in the hand as well — tests/sandbox-cuffs.test.ts.)
    expect(CUFFS_ITEM).toMatchObject({ category: "consumable", tags: ["tool", "cuffs"] });
    expect(ACTION).toMatchObject({ kind: "restrain", time: 2, reach: 1.3, needs: "stunned", status: "cuffed" });
    expect(hasBehaviour("restrain")).toBe(true);
    expect(ITEMS.get("cuffs")).toBe(CUFFS_ITEM);
    expect(STATUSES.get(ACTION.status).holds).toBe(true);
    expect(LOOT_BAG.dropsOn).toContain(ACTION.status);
  });

  test("E held two seconds over a stunned thief cuffs him: held for good, the cuffs on him, each step said", () => {
    const { sim, thief, guard } = setup();
    expect(restrainTarget(sim, guard, ACTION)).toBe(thief);
    const start = runTicks(sim, 1, () => new Map([[guard.id, E(guard)]]));
    expect(busyOf(start, guard)).toEqual([["restrain", "start", ""]]);
    expect(heist(start)).toEqual([["cuffing", guard.id, thief.id]]);
    expect(guard.busy).toMatchObject({ what: "restrain", item: "cuffs", total: 2, hold: BUTTON.Use });
    holdUse(sim, guard, 1.9);
    expect(statusOf(thief, "cuffed")).toBeUndefined();
    expect(sim.world.all(CUFFS)).toEqual([]);
    const end = holdUse(sim, guard, 0.2);
    expect(busyOf(end, guard)).toEqual([["restrain", "done", ""]]);
    const cuffs = cuffsOn(sim, thief.id)!;
    expect(cuffs).toMatchObject({ kind: "cuffs", item: "cuffs", on: thief.id, owner: guard.id, team: guard.team, holds: "cuffed" });
    expect(of(end, "heist").map((e) => [e.what, e.by, e.target, e.entityId, e.note])).toEqual([["caught", guard.id, thief.id, cuffs.id, "cuffs"]]);
    // For good: long after the stun and its numbness are gone he kneels where he was caught, whatever he presses.
    const at = [thief.x, thief.y];
    runTicks(sim, ticks(20), () => new Map([[thief.id, cmd({ moveX: 1, buttons: BUTTON.Use | BUTTON.Fire })]]));
    expect(statusOf(thief, "stunned")).toBeUndefined();
    expect(isHeld(thief)).toBe(true);
    expect([thief.x, thief.y]).toEqual(at);
    expect(thief.crouch).toBe(1);
    expect([cuffs.x, cuffs.y]).toEqual(at);
    // Nobody is cuffed twice.
    expect(restrainTarget(sim, guard, ACTION)).toBeNull();
  });

  test("the stun is kept on under the guard's hands: one about to run out lasts the channel", () => {
    const { sim, thief, guard } = setup(0.4);
    holdUse(sim, guard, 1.5);
    expect(statusOf(thief, "stunned")?.amount).toBe(1);
    expect(guard.busy?.what).toBe("restrain");
    holdUse(sim, guard, 0.6);
    expect(statusOf(thief, "cuffed")?.amount).toBe(1);
  });

  test("the work is lost when E is let go and when the guard is hit — not to his move keys — and the thief gets up", () => {
    const released = setup();
    holdUse(released.sim, released.guard, 1);
    expect(busyOf(runTicks(released.sim, 1, () => new Map([[released.guard.id, cmd({ aimAngle: Math.PI })]])), released.guard)).toEqual([["restrain", "cancel", "released"]]);

    const moved = setup();
    holdUse(moved.sim, moved.guard, 1);
    // The move keys down: he holds still and works on — then lets go.
    const x = moved.guard.x;
    const walk = runTicks(moved.sim, ticks(0.5), () => new Map([[moved.guard.id, E(moved.guard, { moveX: 1 })]]));
    expect(busyOf(walk, moved.guard)).toEqual([]);
    expect(moved.guard.x).toBeCloseTo(x, 2);
    expect(busyOf(runTicks(moved.sim, 1, () => new Map([[moved.guard.id, cmd({ aimAngle: Math.PI })]])), moved.guard)).toEqual([["restrain", "cancel", "released"]]);

    // A taser on the guard: the current's blow breaks his work (and stuns him).
    const hit = setup();
    holdUse(hit.sim, hit.guard, 1);
    tase(hit.sim, { targetId: hit.guard.id, by: hit.thief.id, item: "taser", x: hit.guard.x, y: hit.guard.y, z: 1, angle: 0, damage: 5, damageType: "shock", hold: 3, byId: -1, probes: false });
    expect(hit.guard.busy).toBeNull();
    expect(isHeld(hit.guard)).toBe(true);

    for (const { sim, thief, guard } of [released, moved, hit]) {
      runTicks(sim, ticks(4), () => new Map([[guard.id, cmd({ aimAngle: Math.PI })]]));
      expect(statusOf(thief, "cuffed")).toBeUndefined();
      expect(sim.world.all(CUFFS)).toEqual([]);
      expect(isHeld(thief)).toBe(false);
    }
  });

  test("E does nothing to a thief on his feet, to one out of reach, to a friend, or without cuffs", () => {
    const free = setup(0);
    holdUse(free.sim, free.guard, 0.5);
    expect(free.guard.busy).toBeNull();

    const far = setup();
    far.guard.x = far.thief.x + ACTION.reach + 0.2;
    expect(restrainTarget(far.sim, far.guard, ACTION)).toBeNull();
    holdUse(far.sim, far.guard, 0.5);
    expect(far.guard.busy).toBeNull();

    // A stunned guard is not his partner's to cuff.
    const { sim, thief, guard } = setup();
    const partner = addAt(sim, 11.5, 5.4, { team: 1, primary: null });
    applyStatus(sim, partner, "stunned", 1, { source: "taser", by: thief.id, hold: 3 });
    thief.x = 30;
    expect(restrainTarget(sim, guard, ACTION)).toBeNull();
    // And a thief has no cuffs: his E finds nothing to do to a stunned guard.
    const bare = setup(0);
    applyStatus(bare.sim, bare.guard, "stunned", 1, { source: "taser", by: bare.thief.id, hold: 3 });
    holdUse(bare.sim, bare.thief, 0.5);
    expect(bare.thief.busy).toBeNull();
  });

  test("a thief caught with the loot lets go of it: it lies where he kneels", () => {
    const { sim, thief, guard } = setup(0);
    const bag = spawnLoot(sim, LOOTS.get("loot-bag"), { x: 10.9, y: 4.5, owner: thief.id, team: thief.team });
    sim.step(new Map([[thief.id, E(thief)]]));
    expect(carriedBy(sim, thief.id)).toBe(bag);
    applyStatus(sim, thief, "stunned", 1, { source: "taser", by: guard.id, hold: 3 });
    // Stunned, he still has it.
    runTicks(sim, 4);
    expect(bag.carrier).toBe(thief.id);
    const log = holdUse(sim, guard, 2.1);
    expect(of(log, "heist").map((e) => [e.what, e.note])).toEqual([["cuffing", "cuffs"], ["caught", "cuffs"], ["lootDropped", "caught"]]);
    expect(bag.carrier).toBe(-1);
    expect([bag.x, bag.y]).toEqual([thief.x, thief.y]);
    expect(statusOf(thief, "laden")).toBeUndefined();
    expect(sim.world.all(LOOT)).toEqual([bag]);
  });

  test("they go with whom they hold: he leaves the game, or a restart", () => {
    const { sim, thief, guard } = setup();
    holdUse(sim, guard, 2.1);
    expect(sim.world.all(CUFFS).length).toBe(1);
    sim.removeSoldier(thief.id);
    const log = runTicks(sim, 1);
    expect(sim.world.all(CUFFS)).toEqual([]);
    expect(of(log, "entityEnd").map((e) => [e.kind, e.reason])).toEqual([["cuffs", "freed"]]);
    const again = setup();
    holdUse(again.sim, again.guard, 2.1);
    again.sim.reset();
    expect(again.sim.world.all(CUFFS)).toEqual([]);
    expect(again.sim.state.soldiers.every((s) => !isHeld(s))).toBe(true);
  });
});
