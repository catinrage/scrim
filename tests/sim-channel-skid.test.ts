/**
 * A channel that a run breaks (sim/items/channel.ts: `breaks.speed` — cuffs, a held E on a door or the bomb, a
 * bandage) is broken by the soldier's legs, not by the skid of its stop: one that comes at a run, lets go of the keys
 * and holds the button on the same tick keeps its work while it brakes; one that keeps its keys down loses it.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { BANDAGE } from "../src/sim/content/items-equipment";
import { applyStatus, statusOf } from "../src/sim/damage/status";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** The sandbox: the player running east at 5 m/s, a metre from an enemy a taser has stunned; cuffs in the pouch. */
function running(): { sim: Sim; me: Soldier; foe: Soldier } {
  const sim = rangeSim();
  const me = addAt(sim, 10.5, 4.5, { primary: null, aim: 0 });
  const foe = addAt(sim, 11.6, 4.5, { team: 1, primary: null, aim: Math.PI });
  applyStatus(sim, foe, "stunned", 1, { source: "taser", by: me.id, hold: 3 });
  sim.give(me.id, "cuffs");
  me.vx = 5;
  return { sim, me, foe };
}

const cancels = (log: ReturnType<typeof runTicks>, s: Soldier) => of(log, "busy").filter((e) => e.soldierId === s.id && e.state === "cancel").map((e) => e.reason);

describe("a run breaks a channel, the skid of a stop does not", () => {
  test("keys let go and E held at a run: the cuffs go on while the soldier brakes", () => {
    const { sim, me, foe } = running();
    const log = runTicks(sim, ticks(2.3), () => new Map([[me.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));
    expect(cancels(log, me)).toEqual([]);
    expect(statusOf(foe, "cuffed")?.amount).toBe(1);
  });

  test("the keys kept down: the run breaks it (\"moved\")", () => {
    const { sim, me, foe } = running();
    const log = runTicks(sim, ticks(0.5), () => new Map([[me.id, cmd({ aimAngle: 0, moveX: 1, buttons: BUTTON.Use })]]));
    expect(cancels(log, me)).toEqual(["moved"]);
    expect(statusOf(foe, "cuffed")).toBeUndefined();
  });

  test("a bandage on Fire: the same — the stop's skid keeps it, a run on breaks it", () => {
    for (const [moveX, want] of [[0, []], [1, ["moved"]]] as const) {
      const sim = rangeSim();
      const s = addAt(sim, 3.5, 4.5);
      sim.give(s.id, BANDAGE.id);
      s.drawTimer = 0;
      s.vx = 5;
      const log = runTicks(sim, ticks(0.6), () => new Map([[s.id, cmd({ aimAngle: 0, moveX, buttons: BUTTON.Fire })]]));
      expect(of(log, "busy").filter((e) => e.state === "start")).toHaveLength(1);
      expect(cancels(log, s)).toEqual([...want]);
    }
  });
});
