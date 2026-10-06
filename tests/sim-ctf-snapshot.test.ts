/**
 * Capture the Flag is the sim's like everything else (docs/plan principles 2/3: pure, deterministic, snapshotted): a
 * snapshot taken while a flag is carried, and one taken while a flag lies on its clock, play on to the same end — the
 * same capture on the same tick, the same return.
 */
import { describe, expect, test } from "bun:test";
import { CTF_MODE, FLAG_STATE } from "../src/sim/ctf/types";
import { ctfProblems } from "../src/sim/ctf/invariants";
import { Sim } from "../src/sim/sim";
import { CTF_YARD, ctf, ctfSim, flagOf, kill, pair, SPOT, stand, ticks, touch } from "./ctf-fixtures";
import { cmd, runTicks } from "./sim-fixtures";

/** Another sim holding the state of `sim` as it is, by way of JSON, as a client or a file would. */
function resumed(sim: Sim): Sim {
  const snap = JSON.parse(JSON.stringify(sim.snapshot())) as ReturnType<Sim["snapshot"]>;
  const other = new Sim(CTF_YARD, { mode: CTF_MODE });
  other.loadState(snap);
  expect(other.stateHash()).toBe(sim.stateHash());
  return other;
}

describe("a snapshot of a match of Capture the Flag", () => {
  test("in the middle of a carry: the other sim's carrier runs home and captures on the same tick", () => {
    const sim = ctfSim();
    const [raider] = pair(sim);
    touch(sim, raider, SPOT.east);
    stand(sim, raider, SPOT.mid.x, SPOT.mid.y);
    runTicks(sim, 1);
    const other = resumed(sim);
    // West, along the open bottom of the yard, home.
    const run = (s: Sim): number[] => {
      const out: number[] = [];
      for (let i = 0; i < ticks(5); i++) {
        runTicks(s, 1, () => new Map([[raider.id, cmd({ moveX: -1, moveY: 0, aimAngle: Math.PI })]]));
        out.push(s.stateHash());
        expect(ctfProblems(s.state)).toEqual([]);
      }
      return out;
    };
    expect(run(other)).toEqual(run(sim));
    expect(ctf(sim).captures).toEqual([1, 0]);
    expect(ctf(other)).toEqual(ctf(sim));
    expect(flagOf(other, 1)).toEqual(flagOf(sim, 1));
  });

  test("in the middle of a dropped flag's clock: the other sim's flag goes home on the same tick", () => {
    const sim = ctfSim();
    const [raider] = pair(sim);
    touch(sim, raider, SPOT.east);
    stand(sim, raider, SPOT.mid.x, SPOT.mid.y);
    runTicks(sim, 1);
    kill(sim, raider);
    runTicks(sim, ticks(8));
    expect(flagOf(sim, 1).state).toBe(FLAG_STATE.Dropped);
    const other = resumed(sim);
    const play = (s: Sim): number[] => {
      const out: number[] = [];
      for (let i = 0; i < ticks(14); i++) {
        runTicks(s, 1);
        if (i % 8 === 0) out.push(s.stateHash());
      }
      return out;
    };
    expect(play(other)).toEqual(play(sim));
    expect(flagOf(sim, 1).state).toBe(FLAG_STATE.Home);
    expect(flagOf(other, 1)).toEqual(flagOf(sim, 1));
  });
});
