/**
 * Whole matches of Strike (docs/plan M6 "acceptance": a full five against five of bots plays to completion): the
 * round machine driven by bots from the first freeze to the match's end — first to 13 on Dust Yard, first to 7 on the
 * small yard, a draw —, every tick held to the match's invariants (sim/strike/invariants.ts); the same seed plays the
 * same match; a snapshot taken in the middle of a round plays on to the same hashes; a recorded match, a player's
 * purchases in it, replays.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { STRIKE_SHORT } from "../src/sim/content/strike";
import { parseMap } from "../src/sim/map-parser";
import type { MapData } from "../src/sim/map-types";
import { createMatch } from "../src/sim/recipe";
import { playReplay, replayProblems, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { Sim, type CommandSet } from "../src/sim/sim";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STRIKE_END, STRIKE_MODE, STRIKE_PHASE, STRIKE_REASON, type StrikeState } from "../src/sim/strike/types";
import type { ModeOptions } from "../src/sim/teams/modes";
import { strike, STRIKE_YARD } from "./strike-fixtures";

const NONE: CommandSet = new Map();
const YARD = parseMap(DUST_YARD);
/** Short clocks for the small yard: bots meet inside ten seconds there. */
const BRISK: ModeOptions = { freezeTime: 1, overTime: 1, roundTime: 12, buyTime: 5 };

/** A match of bots, five a side. */
const bots = (map: MapData, seed: number, modeOptions: ModeOptions = {}, rules = {}): Sim => createMatch({ mode: STRIKE_MODE, map, bots: [5, 5], seed, options: { modeOptions, rules } }).sim;

/**
 * Step `sim` until its match is over (at most `most` sim seconds), every tick held to the invariants; `each` sees
 * every tick. Returns the ticks it took.
 */
function playOut(sim: Sim, most: number, each?: (sim: Sim) => void): number {
  let ticks = 0;
  const limit = most * 64;
  while (strike(sim).phase !== STRIKE_PHASE.End && ticks < limit) {
    sim.step(NONE);
    ticks++;
    const problems = strikeProblems(sim.state);
    if (problems.length > 0) throw new Error(`tick ${sim.state.tick}: ${problems.join("; ")}`);
    each?.(sim);
  }
  return ticks;
}

/** What a finished match must add up to. */
function expectSound(sim: Sim): StrikeState {
  const st = strike(sim);
  const scores = sim.state.teams.map((t) => t.score);
  expect(st.phase).toBe(STRIKE_PHASE.End);
  expect(st.history.length).toBe(st.round);
  expect(scores[0]! + scores[1]!).toBe(st.round);
  if (st.endedBy === STRIKE_END.Score) {
    expect(Math.max(...scores)).toBe(st.scoreLimit);
    expect(scores[st.champion]).toBe(st.scoreLimit);
  } else {
    expect([st.endedBy, st.round]).toEqual([STRIKE_END.Rounds, st.rounds]);
    expect(st.champion).toBe(scores[0] === scores[1] ? -1 : scores[0]! > scores[1]! ? 0 : 1);
  }
  return st;
}

describe("whole matches of bots", () => {
  test(
    "five against five on Dust Yard, first to 13 of 24: it plays to its end, the sides swapping after the twelfth round",
    () => {
      const sim = bots(YARD, 21);
      let swappedAt = -1;
      sim.events.on("strike", (e) => {
        if (e.what === "swap") swappedAt = e.round;
      });
      // 24 rounds of 15 + 115 + 5 s at the most.
      playOut(sim, 24 * 135 + 10);
      const st = expectSound(sim);
      expect([st.scoreLimit, st.rounds]).toEqual([13, 24]);
      expect(st.round).toBeGreaterThanOrEqual(13);
      expect([swappedAt, st.half]).toEqual([13, 2]);
      // The first half's rounds were played Raiders attacking, the second's the other way round.
      expect(st.history.slice(0, 12).every((h) => h.side === h.team)).toBe(true);
      expect(st.history.slice(12).every((h) => h.side !== h.team)).toBe(true);
      // Bots that fight end rounds by kills.
      expect(st.history.some((h) => h.reason === STRIKE_REASON.Eliminated)).toBe(true);
      // People died, were paid and bought: nobody is as it started.
      expect(sim.state.soldiers.every((s) => s.deaths > 0)).toBe(true);
    },
    240_000,
  );

  test(
    "the short match, first to 7 of 12, on the small yard — and the same seed plays the same match",
    () => {
      const run = (seed: number): { sim: Sim; hashes: number[] } => {
        const sim = bots(STRIKE_YARD, seed, { ...STRIKE_SHORT, ...BRISK });
        const hashes: number[] = [];
        playOut(sim, 12 * 14 + 10, (s) => {
          if (s.state.tick % 64 === 0) hashes.push(s.stateHash());
        });
        hashes.push(sim.stateHash());
        return { sim, hashes };
      };
      const first = run(3);
      const st = expectSound(first.sim);
      expect([st.scoreLimit, st.rounds]).toEqual([7, 12]);
      expect(st.round).toBeGreaterThanOrEqual(7);
      const again = run(3);
      expect(again.hashes).toEqual(first.hashes);
      expect(run(4).hashes).not.toEqual(first.hashes);
    },
    120_000,
  );

  test("bots that only stand: every round is the clock's, so the defenders' — six each of twelve, a draw", () => {
    const sim = bots(STRIKE_YARD, 9, { ...STRIKE_SHORT, freezeTime: 0.25, roundTime: 0.5, overTime: 0.25 }, { botsAi: false });
    playOut(sim, 60);
    const st = expectSound(sim);
    expect(st).toMatchObject({ champion: -1, endedBy: STRIKE_END.Rounds, round: 12 });
    expect(sim.state.teams.map((t) => t.score)).toEqual([6, 6]);
    expect(st.history.every((h) => h.reason === STRIKE_REASON.Time && h.side === 1)).toBe(true);
    // The first half the Task Force defended (team 1), the second the team that began as the Raiders.
    expect(st.history.map((h) => h.team)).toEqual([1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
    // The attackers who lived the clock out were paid nothing; the defenders 3,250 a round, to the cap.
    expect(sim.state.soldiers.map((s) => s.money).every((m) => m >= 0 && m <= 16000)).toBe(true);
  });
});

describe("a snapshot in the middle of a round", () => {
  test(
    "loads into another sim and plays on to the same hash, second by second, to the match's end",
    () => {
      const sim = bots(STRIKE_YARD, 3, { scoreLimit: 3, ...BRISK });
      // Into the second round, live, with the dead lying about and money spent.
      while (!(strike(sim).round === 2 && strike(sim).phase === STRIKE_PHASE.Live && sim.state.time - strike(sim).phaseAt > 2)) sim.step(NONE);
      expect(sim.state.soldiers.some((s) => s.bought.length > 0)).toBe(true);
      const snap = JSON.parse(JSON.stringify(sim.snapshot())) as ReturnType<Sim["snapshot"]>;
      const other = new Sim(STRIKE_YARD, { mode: STRIKE_MODE });
      other.loadState(snap);
      expect(other.stateHash()).toBe(sim.stateHash());
      const hashes = (s: Sim): number[] => {
        const out: number[] = [];
        playOut(s, 200, (x) => {
          if (x.state.tick % 64 === 0) out.push(x.stateHash());
        });
        out.push(s.stateHash());
        return out;
      };
      const a = hashes(sim);
      const b = hashes(other);
      expect(b).toEqual(a);
      expect(a.length).toBeGreaterThan(5);
      expect(strike(other)).toEqual(strike(sim));
      expectSound(other);
    },
    120_000,
  );
});

describe("a recorded match replays", () => {
  test(
    "a whole match on Dust Yard with a player in it who buys, fights and gives a purchase back: the replay checks",
    () => {
      const recipe: ReplayRecipe = { mode: STRIKE_MODE, map: "dust-yard", bots: [4, 5], seed: 77, options: { players: [{ name: "Ada", team: 0 }], modeOptions: { scoreLimit: 3, freezeTime: 2, overTime: 1, roundTime: 40 } } };
      const { sim, players } = createMatch({ ...recipe, map: mapById(recipe.map) });
      const me = players[0]!;
      const recorder = new ReplayRecorder(sim, recipe);
      const command = (step: number): Command => {
        const c: Command = { ...idleCommand(0), aimAngle: 0.2 * Math.sin(step * 0.01), aimDist: 12 };
        // After the freeze: out of the west room into the court, firing now and then.
        const st = strike(sim);
        if (st.phase !== STRIKE_PHASE.Freeze) {
          c.moveX = 1;
          c.moveY = Math.sin(step * 0.02) * 0.4;
          if (step % 48 < 20) c.buttons = BUTTON.Fire;
        }
        return c;
      };
      let step = 0;
      const answers: (string | undefined)[] = [];
      while (strike(sim).phase !== STRIKE_PHASE.End && step < 64 * 60 * 6) {
        step++;
        // In each round's freeze: armour and a gun; in the second round the gun goes back and another is bought.
        const st = strike(sim);
        const into = Math.round((sim.state.time - st.phaseAt) * 64);
        if (st.phase === STRIKE_PHASE.Freeze && into === 20) answers.push(sim.dispatch({ type: "buy", id: me, item: "kevlar" }), sim.dispatch({ type: "buy", id: me, item: st.round === 1 ? "p250" : "galil" }));
        if (st.phase === STRIKE_PHASE.Freeze && into === 40 && st.round === 2) answers.push(sim.dispatch({ type: "refund", id: me, item: "galil" }), sim.dispatch({ type: "buy", id: me, item: "mac10" }));
        const commands = new Map([[me, command(step)]]);
        sim.step(commands);
        recorder.record(commands);
        expect(strikeProblems(sim.state)).toEqual([]);
      }
      expectSound(sim);
      // The first round's purchases went through (the later ones as the money allowed: a word each).
      expect(answers.slice(0, 2)).toEqual(["", "money"]);
      expect(answers.every((a) => typeof a === "string")).toBe(true);
      const replay = recorder.replay();
      expect(replay.actions.length).toBe(answers.length);
      expect(replayProblems(replay)).toEqual([]);
      expect(playReplay(replay, mapById)).toEqual({ ok: true, differsAt: -1, steps: step, final: sim.stateHash() });
    },
    180_000,
  );
});
