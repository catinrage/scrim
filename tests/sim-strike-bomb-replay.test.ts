/**
 * The bomb is the sim's like everything else (docs/plan principle 2/3: pure, deterministic, snapshotted, replayed): a
 * snapshot taken in the middle of a plant (the bomb in hand, Fire held), of the fuse, of a defuse plays on to the same end; a recorded match with
 * a bomb in it replays hash for hash.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { createMatch } from "../src/sim/recipe";
import { playReplay, replayProblems, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { Sim } from "../src/sim/sim";
import { BOMB_STATE } from "../src/sim/strike/bomb-types";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STRIKE_MODE, STRIKE_PHASE } from "../src/sim/strike/types";
import { objectiveCommands, scriptedStrike } from "./strike-bomb-driver";
import { bombOf, DEFUSE, fireCmd, FUSE, holdFire, holdUse, liveRound, PLANT, plantedRound, stand, takeInHand, ticks, useCmd } from "./strike-bomb-fixtures";
import { runTicks } from "./sim-fixtures";
import { strike, STRIKE_YARD } from "./strike-fixtures";

/** Strike whose bots leave the bomb to the script (tests/strike-bomb-driver.ts), as the recorded match below plays it. */
const SCRIPTED = scriptedStrike("test-strike-scripted-replay");

/** Another sim holding the state of `sim` as it is, by way of JSON, as a client or a file would. */
function resumed(sim: Sim): Sim {
  const snap = JSON.parse(JSON.stringify(sim.snapshot())) as ReturnType<Sim["snapshot"]>;
  const other = new Sim(STRIKE_YARD, { mode: STRIKE_MODE });
  other.loadState(snap);
  expect(other.stateHash()).toBe(sim.stateHash());
  return other;
}

describe("a snapshot of a match with a bomb", () => {
  test("in the middle of a plant: the other sim plants it on the same tick, the same bomb", () => {
    const { sim, carrier } = liveRound(2);
    stand(sim, carrier, 24.5, 5.5);
    takeInHand(sim, carrier);
    holdFire(sim, carrier, 1.5);
    expect(carrier.busy).toMatchObject({ what: "deploy", item: "c4" });
    const other = resumed(sim);
    const hold = () => new Map([[carrier.id, fireCmd(carrier)]]);
    const hashes = (s: Sim): number[] => {
      const out: number[] = [];
      for (let i = 0; i < ticks(PLANT); i++) {
        runTicks(s, 1, hold);
        out.push(s.stateHash());
      }
      return out;
    };
    expect(hashes(other)).toEqual(hashes(sim));
    const bomb = bombOf(sim);
    expect(bomb.state).toBe(BOMB_STATE.Planted);
    expect(bombOf(other)).toEqual(bomb);
    expect(strike(other)).toEqual(strike(sim));
  });

  test("in the middle of the fuse: the other sim's bomb beeps and goes off as this one's does — the same round's end, the same dead", () => {
    const { sim, bomb } = plantedRound(2);
    runTicks(sim, ticks(20));
    expect(bomb.state).toBe(BOMB_STATE.Planted);
    const other = resumed(sim);
    const play = (s: Sim): number[] => {
      const out: number[] = [];
      for (let i = 0; i < ticks(FUSE); i++) {
        runTicks(s, 1);
        if (i % 16 === 0) out.push(s.stateHash());
        if (strike(s).phase !== STRIKE_PHASE.Live) break;
      }
      out.push(s.stateHash());
      return out;
    };
    expect(play(other)).toEqual(play(sim));
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, reason: "exploded" });
    expect(strike(other)).toEqual(strike(sim));
    expect(other.state.soldiers.map((s) => [s.alive, s.hp, s.money])).toEqual(sim.state.soldiers.map((s) => [s.alive, s.hp, s.money]));
  });

  test("in the middle of a defuse: the other sim's defender finishes it on the same tick", () => {
    const { sim, bomb, def } = plantedRound(2);
    const d = def[0]!;
    stand(sim, d, bomb.x + 0.8, bomb.y);
    holdUse(sim, d, 4);
    expect(d.busy?.what).toBe("defuse-bomb");
    const other = resumed(sim);
    const play = (s: Sim): number[] => {
      const out: number[] = [];
      for (let i = 0; i < ticks(DEFUSE); i++) {
        runTicks(s, 1, () => new Map([[d.id, useCmd(d)]]));
        out.push(s.stateHash());
        if (strike(s).phase !== STRIKE_PHASE.Live) break;
      }
      return out;
    };
    expect(play(other)).toEqual(play(sim));
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: "defused" });
    expect(strike(other)).toEqual(strike(sim));
    expect(strikeProblems(other.state)).toEqual([]);
  });
});

describe("a recorded match with a bomb in it", () => {
  test(
    "bots five against five on Dust Yard, the objective played as a player plays it — planted every round, defused in some, let go off in others: the replay checks",
    () => {
      // (A seed whose match has a round ended by the bomb — re-chosen when crouch cover came: the fights went otherwise.)
      const recipe: ReplayRecipe = { mode: SCRIPTED.id, map: "dust-yard", bots: [5, 5], seed: 20, options: { modeOptions: { scoreLimit: 3, freezeTime: 2, overTime: 1, roundTime: 60 } } };
      const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
      const recorder = new ReplayRecorder(sim, recipe);
      const plan = { site: (round: number) => round, defuse: (round: number) => round % 2 === 0 };
      let step = 0;
      const ends = new Set<string>();
      let planted = 0;
      sim.events.on("bomb", (e) => {
        if (e.what === "planted") planted++;
      });
      sim.events.on("strike", (e) => {
        if (e.what === "won") ends.add(e.note);
      });
      while (strike(sim).phase !== STRIKE_PHASE.End && step < 64 * 60 * 8) {
        step++;
        const commands = objectiveCommands(sim, plan);
        sim.step(commands);
        recorder.record(commands);
        expect(strikeProblems(sim.state)).toEqual([]);
      }
      expect(strike(sim).phase).toBe(STRIKE_PHASE.End);
      // The bomb was in play: planted, and a round ended by it.
      expect(planted).toBeGreaterThan(0);
      expect([...ends].some((reason) => reason === "exploded" || reason === "defused")).toBe(true);
      const replay = recorder.replay();
      expect(replayProblems(replay)).toEqual([]);
      expect(playReplay(replay, mapById)).toEqual({ ok: true, differsAt: -1, steps: step, final: sim.stateHash() });
    },
    180_000,
  );
});
