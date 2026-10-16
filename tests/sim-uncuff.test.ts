/**
 * Uncuffing (the owner, 2026-10-16; sim/heist/cuffs.ts): a friend of the cuffed holds E on him — keys a second, a
 * lockpick four, neither not at all — and he stands up free, the cuffs gone. He cannot free himself, and an enemy's
 * keys do nothing for him. A held E breaks on a run, a blow or letting go, as every other.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON, type Command } from "../src/sim/command";
import { CUFFS as CUFFS_ITEM } from "../src/sim/content/heist";
import { applyStatus, isHeld, statusOf } from "../src/sim/damage/status";
import { CUFFS, cuffsOn, freeingTool, UNCUFF } from "../src/sim/heist/cuffs";
import { restrainOf } from "../src/sim/items/restrain";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { freeHint } from "../src/ui/cuff-hints";
import { addAt, cmd, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A thief (team 0) cuffed by a guard (team 1), and his friend `tool` in hand… or not, a metre west of him. */
function scene(...tools: string[]): { sim: Sim; thief: Soldier; guard: Soldier; friend: Soldier } {
  const sim = rangeSim();
  const thief = addAt(sim, 10.5, 4.5, { primary: null });
  const guard = addAt(sim, 11.5, 4.5, { team: 1, primary: null, aim: Math.PI });
  const friend = addAt(sim, 9.5, 4.5, { primary: null, aim: 0 });
  sim.give(guard.id, "cuffs");
  applyStatus(sim, thief, "stunned", 1, { source: "taser", by: guard.id, hold: 3 });
  runTicks(sim, ticks(2.1), () => new Map([[guard.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Use })]]));
  expect(statusOf(thief, "cuffed")?.amount).toBe(1);
  guard.x = 20;
  for (const t of tools) sim.give(friend.id, t);
  return { sim, thief, guard, friend };
}

const holdE = (sim: Sim, who: Soldier, seconds: number, extra: Partial<Command> = {}): Logged[] =>
  runTicks(sim, ticks(seconds), () => new Map([[who.id, cmd({ aimAngle: who.aim, buttons: BUTTON.Use, ...extra })]]));

describe("uncuffing", () => {
  test("is data: keys a second, a lockpick four", () => {
    expect(restrainOf(CUFFS_ITEM)!.free).toEqual([
      { tag: "keys", time: 1 },
      { tag: "lockpick", time: 4 },
    ]);
  });

  test("a friend with keys holds E a second: he is free, the cuffs gone, each step said", () => {
    const { sim, thief, friend } = scene("keys");
    const cuffs = cuffsOn(sim, thief.id)!;
    expect(interactable(sim, friend)).toBe(cuffs);
    const start = holdE(sim, friend, 0.1);
    expect(friend.busy).toMatchObject({ what: UNCUFF, total: 1, entity: cuffs.id });
    expect(of(start, "busy").map((e) => [e.what, e.state])).toEqual([[UNCUFF, "start"]]);
    holdE(sim, friend, 0.8);
    expect(statusOf(thief, "cuffed")).toBeDefined();
    const end = holdE(sim, friend, 0.15);
    expect(statusOf(thief, "cuffed")).toBeUndefined();
    expect(isHeld(thief)).toBe(false);
    expect(sim.world.all(CUFFS)).toEqual([]);
    expect(of(end, "heist").map((e) => [e.what, e.by, e.target])).toEqual([["freed", friend.id, thief.id]]);
    // He stands and walks off.
    const at = thief.x;
    runTicks(sim, ticks(0.5), () => new Map([[thief.id, cmd({ moveX: 1 })]]));
    expect(thief.crouch).toBe(0);
    expect(thief.x).toBeGreaterThan(at + 0.5);
  });

  test("with a lockpick it takes four seconds; with both, the keys win", () => {
    const pick = scene("lockpick");
    holdE(pick.sim, pick.friend, 3.8);
    expect(statusOf(pick.thief, "cuffed")).toBeDefined();
    holdE(pick.sim, pick.friend, 0.3);
    expect(statusOf(pick.thief, "cuffed")).toBeUndefined();

    const both = scene("lockpick", "keys");
    expect(freeingTool(both.friend, cuffsOn(both.sim, both.thief.id)!)?.free.tag).toBe("keys");
  });

  test("with neither, E does nothing; nor can he free himself; an enemy without a tool is not offered them", () => {
    const bare = scene();
    expect(interactable(bare.sim, bare.friend)).toBe(cuffsOn(bare.sim, bare.thief.id));
    holdE(bare.sim, bare.friend, 2);
    expect(bare.friend.busy).toBeNull();
    expect(statusOf(bare.thief, "cuffed")).toBeDefined();

    const self = scene();
    self.sim.give(self.thief.id, "keys");
    holdE(self.sim, self.thief, 2);
    expect(statusOf(self.thief, "cuffed")).toBeDefined();

    const bareFoe = scene();
    bareFoe.guard.x = 11.5;
    expect(interactable(bareFoe.sim, bareFoe.guard)).toBeNull();
  });

  test("an enemy with keys or a lockpick frees him too (the owner, 2026-10-16)", () => {
    for (const tool of ["keys", "lockpick"]) {
      const foe = scene();
      foe.sim.give(foe.guard.id, tool);
      foe.guard.x = 11.5;
      expect(interactable(foe.sim, foe.guard)).toBe(cuffsOn(foe.sim, foe.thief.id));
      // (E let go after the cuffing: a held E starts on a fresh press.)
      runTicks(foe.sim, 2);
      holdE(foe.sim, foe.guard, tool === "keys" ? 2 : 5, { aimAngle: Math.PI });
      expect({ tool, cuffed: statusOf(foe.thief, "cuffed") === undefined ? "free" : "cuffed" }).toEqual({ tool, cuffed: "free" });
    }
  });

  test("the HUD says how, or what it needs", () => {
    const keys = scene("keys");
    expect(freeHint(keys.sim, keys.friend, interactable(keys.sim, keys.friend))).toBe("Hold [E] Uncuff s · 1 s");
    const bare = scene();
    expect(freeHint(bare.sim, bare.friend, interactable(bare.sim, bare.friend))).toBe("Uncuffing s needs keys or a lockpick");
  });

  test("the work breaks as every held E does: let go — the move keys hold him still", () => {
    const { sim, thief, friend } = scene("keys");
    holdE(sim, friend, 0.5);
    runTicks(sim, 1, () => new Map([[friend.id, cmd({ aimAngle: 0 })]]));
    expect(friend.busy).toBeNull();
    holdE(sim, friend, 0.5);
    const walk = holdE(sim, friend, 0.4, { moveY: 1 });
    expect(of(walk, "busy")).toEqual([]);
    expect(friend.y).toBeCloseTo(4.5, 2);
    expect(of(runTicks(sim, 1), "busy").map((e) => [e.state, e.reason])).toEqual([["cancel", "released"]]);
    expect(statusOf(thief, "cuffed")).toBeDefined();
  });
});
