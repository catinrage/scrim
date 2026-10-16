/**
 * Cuffs from behind (the owner, 2026-10-16; sim/items/restrain.ts): with the cuffs in hand, E — or Fire held — on an
 * enemy on his feet works from behind him (within 60° of straight behind his facing), two seconds; he gets away if he
 * steps 0.3 m off or turns 45°, and he bears `seized` meanwhile (his HUD: "Being cuffed"). Stunned, he is the easy
 * case still: any side, the cuffs anywhere in the kit, and nothing he does breaks it.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON, type Command } from "../src/sim/command";
import { CUFFS as CUFFS_ITEM } from "../src/sim/content/heist";
import { applyStatus, statusOf } from "../src/sim/damage/status";
import { cuffsOn } from "../src/sim/heist/cuffs";
import { held } from "../src/sim/items/inventory";
import { restrainOf, restrainTarget, SEIZED } from "../src/sim/items/restrain";
import { CATEGORIES } from "../src/sim/content";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";

const ACTION = restrainOf(CUFFS_ITEM)!;
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** Me at (10.5, 4.5) facing east, cuffs in hand; the foe a metre east, facing `foeAim` (0: away from me). */
function scene(foeAim = 0): { sim: Sim; me: Soldier; foe: Soldier } {
  const sim = rangeSim();
  const me = addAt(sim, 10.5, 4.5, { primary: null, aim: 0 });
  const foe = addAt(sim, 11.5, 4.5, { team: 1, primary: null, aim: foeAim });
  sim.give(me.id, "cuffs");
  expect(held(me)?.def).toBe("cuffs");
  return { sim, me, foe };
}

/** `seconds` of me holding `buttons`, the foe doing `foe` (by tick) — still, facing as he does, by default. */
function hold(sim: Sim, me: Soldier, foe: Soldier, buttons: number, seconds: number, foeCmd?: (i: number) => Partial<Command>): Logged[] {
  const aim = foe.aim;
  return runTicks(sim, ticks(seconds), (i) => new Map([[me.id, cmd({ aimAngle: me.aim, buttons })], [foe.id, cmd({ aimAngle: aim, ...(foeCmd?.(i) ?? {}) })]]));
}

const busyOf = (log: readonly Logged[], who: Soldier) => of(log, "busy").filter((e) => e.soldierId === who.id).map((e) => [e.state, e.reason ?? ""]);

describe("cuffs from behind", () => {
  test("are data: a 60° arc behind, 0.3 m and 45° of give", () => {
    expect(ACTION.behind).toEqual({ arc: Math.PI / 3, move: 0.3, turn: Math.PI / 4 });
  });

  for (const [name, button] of [["E", BUTTON.Use], ["Fire", BUTTON.Fire]] as const) {
    test(`${name} held two seconds behind one on his feet cuffs him; he bears "seized" meanwhile`, () => {
      const { sim, me, foe } = scene();
      expect(restrainTarget(sim, me, ACTION, true)).toBe(foe);
      const start = hold(sim, me, foe, button, 0.1);
      expect(busyOf(start, me)).toEqual([["start", ""]]);
      expect(me.busy?.on).toEqual({ id: foe.id, x: foe.x, y: foe.y, aim: foe.aim });
      hold(sim, me, foe, button, 1);
      const seized = statusOf(foe, SEIZED)!;
      expect(seized.by).toBe(me.id);
      expect(seized.amount).toBeGreaterThan(0.45);
      expect(seized.amount).toBeLessThan(0.65);
      hold(sim, me, foe, button, 1);
      expect(statusOf(foe, "cuffed")?.amount).toBe(1);
      expect(cuffsOn(sim, foe.id)).toMatchObject({ on: foe.id, owner: me.id });
      runTicks(sim, 4);
      expect(statusOf(foe, SEIZED)).toBeUndefined();
    });
  }

  test("from in front, or beside him, nothing happens", () => {
    for (const aim of [Math.PI, Math.PI / 2]) {
      const { sim, me, foe } = scene(aim);
      expect(restrainTarget(sim, me, ACTION, true)).toBeNull();
      hold(sim, me, foe, BUTTON.Use, 0.5);
      expect(me.busy).toBeNull();
      expect(statusOf(foe, SEIZED)).toBeUndefined();
    }
    // Just inside the arc (55° off straight behind): it does.
    const edge = scene((55 * Math.PI) / 180);
    expect(restrainTarget(edge.sim, edge.me, ACTION, true)).toBe(edge.foe);
  });

  test("the cuffs only in the pouch: nothing on one on his feet", () => {
    const { sim, me, foe } = scene();
    runTicks(sim, 2, (i) => new Map([[me.id, cmd({ slot: i === 0 ? CATEGORIES.get("melee").index : -1 })]]));
    expect(held(me)?.def).not.toBe("cuffs");
    expect(restrainTarget(sim, me, ACTION, false)).toBeNull();
    hold(sim, me, foe, BUTTON.Use, 0.5);
    expect(me.busy).toBeNull();
  });

  test("he steps away: the work is lost ('slipped'), and he is free", () => {
    const { sim, me, foe } = scene();
    hold(sim, me, foe, BUTTON.Use, 0.8);
    const log = hold(sim, me, foe, BUTTON.Use, 0.6, () => ({ moveX: 1 }));
    expect(busyOf(log, me)).toEqual([["cancel", "slipped"]]);
    hold(sim, me, foe, BUTTON.Use, 2);
    expect(statusOf(foe, "cuffed")).toBeUndefined();
    expect(statusOf(foe, SEIZED)).toBeUndefined();
  });

  test("he turns past 45°: lost; a glance (15°) is not", () => {
    const glance = scene();
    hold(glance.sim, glance.me, glance.foe, BUTTON.Use, 0.5);
    hold(glance.sim, glance.me, glance.foe, BUTTON.Use, 1.7, () => ({ aimAngle: (15 * Math.PI) / 180 }));
    expect(statusOf(glance.foe, "cuffed")?.amount).toBe(1);

    const turn = scene();
    hold(turn.sim, turn.me, turn.foe, BUTTON.Use, 0.5);
    const log = hold(turn.sim, turn.me, turn.foe, BUTTON.Use, 0.5, () => ({ aimAngle: Math.PI / 2 }));
    expect(busyOf(log, turn.me)).toEqual([["cancel", "slipped"]]);
    hold(turn.sim, turn.me, turn.foe, BUTTON.Use, 2);
    expect(statusOf(turn.foe, "cuffed")).toBeUndefined();
  });

  test("stunned, from in front: it works, and nothing he presses breaks it", () => {
    const { sim, me, foe } = scene(Math.PI);
    applyStatus(sim, foe, "stunned", 1, { source: "taser", by: me.id, hold: 3 });
    hold(sim, me, foe, BUTTON.Use, 0.1);
    expect(me.busy?.on).toBeUndefined();
    const log = hold(sim, me, foe, BUTTON.Use, 2.1, () => ({ moveX: -1, aimAngle: 0 }));
    expect(busyOf(log, me)).toEqual([["done", ""]]);
    expect(statusOf(foe, "cuffed")?.amount).toBe(1);
  });
});
