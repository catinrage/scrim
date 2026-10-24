/**
 * Heist's take (the owner, 2026-10-24: "loot all over, scored in money"; sim/heist/score.ts, sim/teams/mode-heist.ts):
 * the Depot opens with loot lying about besides the safe's — cash boxes, a jewel case, a crate of gold —, the heavier
 * the slower to carry. A piece carried into the way out is secured: gone, its worth counted. With something secured a
 * thief leaves when he likes: LEAVE s standing in the way out empty-handed, and they are away.
 */
import { describe, expect, test } from "bun:test";
import { DEPOT, DEPOT_SPOTS, LOOT_SPOTS } from "../src/maps/depot";
import { BUTTON } from "../src/sim/command";
import { statusMod } from "../src/sim/damage/status";
import { carriedBy, LOOT, takeLoot } from "../src/sim/heist/loot";
import { LEAVE } from "../src/sim/heist/score";
import { heistFor } from "../src/sim/heist/secrets";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_OBJECTIVE, HEIST_RESULT, HEIST_SIDE } from "../src/sim/heist/types";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { cmd, of, runTicks } from "./sim-fixtures";

const MAP = parseMap(DEPOT);
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function heist(): { sim: Sim; thief: Soldier } {
  const { sim, players } = createMatch({ mode: "heist", map: MAP, seed: 5, options: { modeOptions: { guardsAi: 0 }, players: [{ name: "Thief", team: HEIST_SIDE.Thieves }] } });
  return { sim, thief: sim.soldier(players[0]!)! };
}

const put = (s: Soldier, at: { x: number; y: number }): void => {
  s.x = at.x;
  s.y = at.y;
  s.vx = 0;
  s.vy = 0;
};

/** The piece of loot of definition `def` (the first lying about). */
const pieceOf = (sim: Sim, def: string) => sim.world.all(LOOT).find((e) => e.def === def)!;

describe("the loot about the depot", () => {
  test("lies where the level says as the heist opens, anyone's to take — and the job still starts at the safe", () => {
    const { sim } = heist();
    const lying = sim.world.all(LOOT).map((e) => [e.def, e.x, e.y]);
    // (The level as drawn: each piece on its own spot, the spare spots empty — sim/heist/shuffle.ts.)
    expect(lying).toEqual(LOOT_SPOTS.filter((l) => l.def).map((l) => [l.def!, l.x, l.y]));
    expect(heistOf(sim.state)!.objective).toBe(HEIST_OBJECTIVE.Safe);
  });

  test("the heavier it is the slower he goes: a cash box 90 %, the safe's bag 72 %, a crate of gold 55 %", () => {
    for (const [def, speed] of [["cash-box", 0.9], ["gold-crate", 0.55]] as const) {
      const { sim, thief } = heist();
      const e = pieceOf(sim, def);
      put(thief, e);
      takeLoot(sim, thief, e);
      expect(statusMod(thief, "speed")).toBeCloseTo(speed, 9);
    }
  });

  test("carried into the way out it is secured: gone, its burden with it, its worth counted — and he may go back for more", () => {
    const { sim, thief } = heist();
    const st = heistOf(sim.state)!;
    const box = pieceOf(sim, "cash-box");
    put(thief, box);
    takeLoot(sim, thief, box);
    put(thief, DEPOT_SPOTS.wayOut);
    const log = runTicks(sim, 2);
    expect(of(log, "heist").filter((e) => e.what === "secured").map((e) => [e.by, e.value, e.note])).toEqual([[thief.id, 2500, "cash-box"]]);
    expect([st.money, st.secured, st.loot]).toEqual([2500, 1, 1]);
    expect(box.dead).toBe(true);
    expect(carriedBy(sim, thief.id)).toBeNull();
    expect(statusMod(thief, "speed")).toBe(1);
    // Out again before the clock runs out: it stops, and the heist goes on.
    runTicks(sim, ticks(LEAVE - 1));
    expect(st.leaveAt).toBeGreaterThanOrEqual(0);
    put(thief, DEPOT_SPOTS.safeRoom);
    runTicks(sim, 2);
    expect([st.leaveAt, st.result]).toEqual([-1, HEIST_RESULT.Playing]);
  });

  test("with something secured, LEAVE s in the way out empty-handed and they are away with it", () => {
    const { sim, thief } = heist();
    const st = heistOf(sim.state)!;
    const gold = pieceOf(sim, "gold-crate");
    put(thief, gold);
    takeLoot(sim, thief, gold);
    put(thief, DEPOT_SPOTS.wayOut);
    const log = runTicks(sim, ticks(LEAVE + 0.2), () => new Map([[thief.id, cmd({ buttons: 0 })]]));
    expect(of(log, "heist").map((e) => e.what)).toEqual(["secured", "won"]);
    expect(st).toMatchObject({ result: HEIST_RESULT.Won, winner: thief.id, money: 12000, secured: 1 });
  });

  test("nothing secured, the way out is no way out: he stands there and nothing happens", () => {
    const { sim, thief } = heist();
    put(thief, DEPOT_SPOTS.wayOut);
    runTicks(sim, ticks(LEAVE + 1), () => new Map([[thief.id, cmd({ buttons: BUTTON.Use })]]));
    expect(heistOf(sim.state)).toMatchObject({ result: HEIST_RESULT.Playing, leaveAt: -1, money: 0 });
  });

  test("what the thieves have secured is theirs to know while the heist is on", () => {
    const { sim, thief } = heist();
    const st = heistOf(sim.state)!;
    const box = pieceOf(sim, "cash-box");
    put(thief, box);
    takeLoot(sim, thief, box);
    put(thief, DEPOT_SPOTS.wayOut);
    runTicks(sim, 3);
    expect(heistFor(st, { team: HEIST_SIDE.Guards, all: false }, sim.state)).toMatchObject({ money: 0, secured: 0, leaveAt: -1 });
    expect(heistFor(st, { team: HEIST_SIDE.Thieves, all: false }, sim.state)).toMatchObject({ money: 2500, secured: 1 });
  });
});
