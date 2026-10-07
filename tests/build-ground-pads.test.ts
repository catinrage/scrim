/**
 * Buildings, batch 3 — the Teleporter Pads (sim/build/work-pad.ts): stand on the entrance for a second and you are
 * on the exit; enemies can use them too; the jump is a jump like any other (sim/warp.ts), by its one room rule.
 */
import { describe, expect, test } from "bun:test";
import { exitOf, PAD_JUMP, type PadState } from "../src/sim/build/work-pad";
import type { BuildingEntity, PadWork } from "../src/sim/build/types";
import { BUTTON } from "../src/sim/command";
import { PAD_ENTRANCE } from "../src/sim/content/buildings/ground";
import { HE_BLAST } from "../src/sim/content/projectiles";
import { debugAction } from "../src/sim/debug-ops";
import { blast } from "../src/sim/projectiles/blast";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { buildSim, builder, built, putUp, ruins, ticks } from "./build-fixtures";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";
import { onAim } from "./grid-fixtures";

const PAD = PAD_ENTRANCE.works.find((w): w is PadWork => w.kind === "pad")!;

/** An entrance on tile (10, 12) and an exit on tile (30, 20) — their middles at (10.5, 12.5) and (30.5, 20.5) —, team 0's: a pair of one owner. */
function pair(): { sim: Sim; own: Soldier; entrance: BuildingEntity; exit: BuildingEntity } {
  const sim = buildSim();
  const own = builder(sim, 4.5, 4.5);
  return { sim, own, ...pairOn(sim, own) };
}
const pairOn = (sim: Sim, own: Soldier): { entrance: BuildingEntity; exit: BuildingEntity } => ({ entrance: putUp(sim, "pad-entrance", own, 10.5, 12.5), exit: putUp(sim, "pad-exit", own, 30.5, 20.5) });
const state = (e: BuildingEntity): PadState => e.work[0] as PadState;

describe("the teleporter pads", () => {
  test("stand on the entrance for a second and you are on the exit: a jump, its velocity and facing kept", () => {
    const { sim, entrance, exit } = pair();
    expect(exitOf(sim, entrance)).toBe(exit);
    const s = addAt(sim, 10.6, 12.6, { team: 0 });
    const early = runTicks(sim, ticks(PAD.dwell) - 2, () => new Map([[s.id, cmd({ aimAngle: 1.1 })]]));
    expect(of(early, "building").map((b) => [b.what, b.by])).toEqual([["charging", s.id]]);
    expect(of(early, "warp")).toHaveLength(0);
    expect(state(entrance)).toMatchObject({ rider: s.id });
    expect(state(entrance).dwell).toBeGreaterThan(0.9);
    const log = runTicks(sim, 4, () => new Map([[s.id, cmd({ aimAngle: 1.1 })]]));
    expect(of(log, "warp")).toMatchObject([{ soldierId: s.id, how: PAD_JUMP, item: "pad-entrance", x2: 30.5, y2: 20.5, sourceId: entrance.id }]);
    expect(of(log, "building").map((b) => [b.what, b.entityId, b.by])).toEqual([["sent", entrance.id, s.id], ["received", exit.id, s.id]]);
    expect([s.x, s.y]).toEqual([30.5, 20.5]);
    expect(s.aim).toBe(onAim(1.1));
    // The exit sends nobody back: he stands on it for as long as he likes.
    const stay = runTicks(sim, ticks(2.5), () => new Map([[s.id, cmd({ aimAngle: 1.1 })]]));
    expect(of(stay, "warp")).toHaveLength(0);
    expect(Math.hypot(s.x - 30.5, s.y - 20.5)).toBeLessThan(0.01);
  });

  test("walking across it is not standing on it; stepping off starts the count again", () => {
    const { sim, entrance } = pair();
    const s = addAt(sim, 8.2, 12.5, { team: 0 });
    const log = runTicks(sim, ticks(1.2), () => new Map([[s.id, cmd({ moveX: 1 })]]));
    expect(of(log, "warp")).toHaveLength(0);
    expect(s.x).toBeGreaterThan(11);
    // On it for half a second, off, on again: the count is from the last step on.
    s.x = 10.5;
    s.vx = 0;
    runTicks(sim, ticks(0.6));
    s.x = 12.5;
    runTicks(sim, 4);
    expect(state(entrance)).toMatchObject({ rider: -1, dwell: 0 });
    s.x = 10.5;
    const again = runTicks(sim, ticks(0.6));
    expect(of(again, "warp")).toHaveLength(0);
    expect(of(runTicks(sim, ticks(0.5)), "warp")).toHaveLength(1);
  });

  test("enemies can use them too; one at a time, and it rests after each", () => {
    const { sim, entrance } = pair();
    const foe = addAt(sim, 10.4, 12.4, { team: 1 });
    const mate = addAt(sim, 10.65, 12.65, { team: 0 });
    const log = runTicks(sim, ticks(PAD.dwell) + 2);
    // The first of the two by the roster: the enemy went, the friend still stands there.
    expect(of(log, "warp").map((w) => w.soldierId)).toEqual([foe.id]);
    expect(Math.hypot(foe.x - 30.5, foe.y - 20.5)).toBeLessThan(0.8);
    expect(mate.x).toBeLessThan(11);
    // It rests 1.5 s, then counts a second for the friend.
    expect(state(entrance).rest).toBeGreaterThan(1.3);
    const rest = runTicks(sim, ticks(PAD.rest + PAD.dwell) - 6);
    expect(of(rest, "warp")).toHaveLength(0);
    const next = runTicks(sim, 12);
    expect(of(next, "warp").map((w) => w.soldierId)).toEqual([mate.id]);
    // Two on the exit are eased apart: nobody is left inside another.
    runTicks(sim, ticks(0.5));
    expect(Math.hypot(foe.x - mate.x, foe.y - mate.y)).toBeGreaterThan(0.45);
  });

  test("the room rule: no room on the exit, no jump — and the count starts again; a wall is never built over a pad", () => {
    const { sim, own } = pair();
    // Nothing is raised through a pad: sandbags over its tile are refused.
    const bag = putUp(sim, "sandbags", own, 30.5, 20.5);
    expect(bag.raised).toBe(0);
    expect(sim.map.isSolid(30, 20)).toBe(false);
    sim.dispatch(debugAction("build.clear"));
    const again = pairOn(sim, own);
    // A hull parked over the exit: no room on it, nor within the nudge.
    const { entrance, exit } = again;
    expect(sim.spawnVehicle("humvee", exit.x, exit.y, 0, true)).not.toBeNull();
    const s = addAt(sim, 10.5, 12.5, { team: 0 });
    const log = runTicks(sim, ticks(PAD.dwell) + 2);
    expect(of(log, "warp")).toHaveLength(0);
    expect(of(log, "warpFail")).toMatchObject([{ soldierId: s.id, how: PAD_JUMP, item: "pad-entrance", reason: "no-room", x: 30.5, y: 20.5 }]);
    // It says so, and that it counts again for whoever still stands on it.
    expect(of(log, "building").map((b) => b.what)).toEqual(["charging", "jammed", "charging"]);
    expect([s.x, s.y]).toEqual([10.5, 12.5]);
    expect(state(entrance).dwell).toBeLessThan(0.1);
    // Another soldier standing on the exit does not count: two on one spot are eased apart afterwards.
    const sim2 = buildSim();
    const o2 = builder(sim2, 4.5, 4.5);
    putUp(sim2, "pad-entrance", o2, 10.5, 12.5);
    putUp(sim2, "pad-exit", o2, 30.5, 20.5);
    addAt(sim2, 30.5, 20.5, { team: 1 });
    const s2 = addAt(sim2, 10.5, 12.5, { team: 0 });
    runTicks(sim2, ticks(PAD.dwell) + 2);
    expect(Math.hypot(s2.x - 30.5, s2.y - 20.5)).toBeLessThan(0.7);
  });

  test("an entrance with no exit standing takes nobody; nor does a site; a seated or raised soldier is not on it", () => {
    const sim = buildSim();
    const own = builder(sim, 4.5, 4.5);
    const entrance = putUp(sim, "pad-entrance", own, 10.5, 12.5);
    const s = addAt(sim, 10.5, 12.5, { team: 0 });
    expect(of(runTicks(sim, ticks(2)), "building")).toHaveLength(0);
    // The exit as a site: still none.
    const exit = putUp(sim, "pad-exit", own, 30.5, 20.5, 0, 0.6);
    expect(exitOf(sim, entrance)).toBeNull();
    expect(of(runTicks(sim, ticks(2)), "warp")).toHaveLength(0);
    // Another player's exit is not this one's.
    const other = builder(sim, 6.5, 4.5);
    putUp(sim, "pad-exit", other, 30.5, 8.5);
    expect(exitOf(sim, entrance)).toBeNull();
    exit.progress = 1;
    expect(exitOf(sim, entrance)).toBe(exit);
    s.lift = 1.2;
    expect(of(runTicks(sim, ticks(1.5)), "warp")).toHaveLength(0);
    s.lift = 0;
    expect(of(runTicks(sim, ticks(1.2)), "warp")).toHaveLength(1);
  });

  test("rounds pass over a pad; a grenade on it wrecks it, and the pair is broken", () => {
    const { sim, entrance, exit } = pair();
    const a = addAt(sim, 6.5, 12.5, { team: 1, primary: "carbine" });
    const b = addAt(sim, 14.5, 12.5, { team: 0 });
    const log = runTicks(sim, 10, () => new Map([[a.id, cmd({ aimAngle: 0, aimDist: 8, buttons: BUTTON.Fire })]]));
    expect(of(log, "hit").some((h) => h.targetId === b.id)).toBe(true);
    expect(of(log, "buildingHit")).toHaveLength(0);
    blast(sim, { id: -1, owner: a.id, team: 1, item: "he", x: 30.5, y: 20.9, z: 0.1 }, HE_BLAST);
    expect(built(sim).map((e) => e.id)).toEqual([entrance.id]);
    expect(ruins(sim).map((r) => r.def)).toEqual(["pad-exit"]);
    void exit;
    expect(exitOf(sim, entrance)).toBeNull();
  });
});
