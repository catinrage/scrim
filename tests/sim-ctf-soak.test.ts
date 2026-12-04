/**
 * Whole bot matches of Capture the Flag (sim/ctf/; the bots sim/ctf/bot-*.ts), five a side, on Dust Yard and Dust Valley
 * at Normal and at Hard: every tick held to the match's invariants (sim/ctf/invariants.ts — two flags, each in exactly
 * one state, at most one carrier each, the score the captures); matches end, flags are taken, captured and returned;
 * nobody on the way somewhere stands still for eight seconds (a defender at its post, a carrier waiting on its base, an
 * escort at its carrier's back and an attack waiting outside a base for a team mate may); nothing becomes NaN. Two runs
 * of one seed agree tick for tick.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { STAGE, TASK } from "../src/sim/ctf/bot-types";
import { ctfProblems } from "../src/sim/ctf/invariants";
import { ctfOf } from "../src/sim/ctf/state";
import { CTF_MODE } from "../src/sim/ctf/types";
import { parseMap } from "../src/sim/map-parser";
import { MATCH } from "../src/sim/teams/match";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";

/** Sample every half second; a bot on the way somewhere this long (s) must have moved a metre or fired. */
const SAMPLE = 32;
const WINDOW = 8;
/** The game's spawn protection (sim/spawn-guard.ts SPAWN_PROTECTION: what a match of the mode is made with). */
const PROTECTION = 3;

interface Tally {
  taken: number;
  captured: number;
  returned: number;
  ends: number;
  deaths: number;
  stuck: string[];
}

function finite(v: unknown, path: string, bad: string[]): void {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) bad.push(path);
  } else if (Array.isArray(v)) v.forEach((x, i) => finite(x, `${path}[${i}]`, bad));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) finite(x, `${path}.${k}`, bad);
}

/** A bot that may stand: at its post, waiting on its base, at its carrier's back, waiting outside a base for a team mate. */
const mayStand = (s: Soldier): boolean => {
  const m = s.bot?.ctf;
  // (Waiting outside a base: its mind holds the time it began, never STAGE.None or STAGE.Gone.)
  return !m || m.task === TASK.Defend || m.task === TASK.Wait || m.task === TASK.Escort || (m.stagedAt !== STAGE.None && m.stagedAt !== STAGE.Gone);
};

/** `minutes` of a match of ten bots on map `id` at `difficulty`, seed `seed`: every tick held to the invariants. */
function soak(id: string, difficulty: string, seed: number, minutes: number): Tally {
  const sim = new Sim(parseMap(mapById(id)), { seed, mode: CTF_MODE, rules: { botDifficulty: difficulty, spawnProtection: PROTECTION } });
  for (let i = 0; i < 5; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true });
    sim.addSoldier({ name: `task${i}`, team: 1, isBot: true });
  }
  const tally: Tally = { taken: 0, captured: 0, returned: 0, ends: 0, deaths: 0, stuck: [] };
  sim.events.on("flag", (e) => {
    if (e.what === "taken") tally.taken++;
    else if (e.what === "captured") tally.captured++;
    else if (e.what === "returned") tally.returned++;
  });
  sim.events.on("mode", (e) => {
    if (e.what === "end") tally.ends++;
  });
  sim.events.on("death", (e) => {
    if (e.victimKind === "soldier") tally.deaths++;
  });
  const since = new Map<number, { x: number; y: number; tick: number; shots: number }>();
  const none = new Map();
  const ticks = Math.round((minutes * 60) / TICK_DT);
  for (let t = 1; t <= ticks; t++) {
    sim.step(none);
    const problems = ctfProblems(sim.state);
    if (problems.length > 0) throw new Error(`${id} ${difficulty} seed ${seed}, tick ${sim.state.tick}: ${problems.join("; ")}`);
    if (t % SAMPLE !== 0) continue;
    const playing = ctfOf(sim.state)!.phase === MATCH.Play;
    for (const s of sim.state.soldiers) {
      const l = since.get(s.id);
      if (!playing || !s.alive || !l || mayStand(s) || Math.hypot(s.x - l.x, s.y - l.y) > 1 || s.shotCount !== l.shots) {
        since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount });
      } else if ((t - l.tick) * TICK_DT > WINDOW) {
        tally.stuck.push(`${s.name} (${s.bot!.ctf?.task}) at ${s.x.toFixed(1)},${s.y.toFixed(1)}`);
        since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount });
      }
    }
  }
  const bad: string[] = [];
  finite(sim.state, "state", bad);
  expect(bad).toEqual([]);
  for (const s of sim.state.soldiers) expect(sim.map.isSolid(Math.floor(s.x), Math.floor(s.y))).toBe(false);
  return tally;
}

/** Two soaks of a map — Normal and Hard — and what they did between them. */
function both(id: string, normal: number, hard: number): Tally[] {
  return [soak(id, "normal", normal, 10.1), soak(id, "hard", hard, 10.1)];
}

const sum = (runs: readonly Tally[], k: "taken" | "captured" | "returned" | "ends" | "deaths"): number => runs.reduce((n, r) => n + r[k], 0);

describe("whole bot matches of Capture the Flag", () => {
  test(
    "Dust Yard, Normal and Hard: matches end, flags are taken, captured and returned, nobody is stuck, every tick sound",
    () => {
      // (Seeds whose matches end in ten minutes — one tied at its time limit plays overtime —, updated when the
      // sim began to hold commands to their grids and when finite-top props joined `linePosts`: sim/game-map.ts.)
      const runs = both("dust-yard", 1, 1);
      for (const r of runs) expect(r.ends).toBeGreaterThanOrEqual(1);
      expect(runs.flatMap((r) => r.stuck)).toEqual([]);
      expect(sum(runs, "captured")).toBeGreaterThanOrEqual(6);
      expect(sum(runs, "returned")).toBeGreaterThanOrEqual(6);
      expect(sum(runs, "taken")).toBeGreaterThanOrEqual(sum(runs, "captured") + 6);
      expect(sum(runs, "deaths")).toBeGreaterThan(200);
    },
    180_000,
  );

  test(
    "Dust Valley, Normal and Hard: the long way between the bases is run, flags are captured and returned, nobody is stuck",
    () => {
      const runs = both("dust-valley", 1, 3);
      for (const r of runs) expect(r.ends).toBeGreaterThanOrEqual(1);
      expect(runs.flatMap((r) => r.stuck)).toEqual([]);
      expect(sum(runs, "captured")).toBeGreaterThanOrEqual(3);
      expect(sum(runs, "returned")).toBeGreaterThanOrEqual(2);
      expect(sum(runs, "deaths")).toBeGreaterThan(100);
    },
    180_000,
  );

  test(
    "two runs of one seed agree tick for tick",
    () => {
      const make = (): Sim => {
        const sim = new Sim(parseMap(mapById("dust-yard")), { seed: 9, mode: CTF_MODE, rules: { spawnProtection: PROTECTION } });
        for (let i = 0; i < 4; i++) {
          sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true });
          sim.addSoldier({ name: `task${i}`, team: 1, isBot: true });
        }
        return sim;
      };
      const a = make();
      const b = make();
      const none = new Map();
      for (let t = 1; t <= Math.round(90 / TICK_DT); t++) {
        a.step(none);
        b.step(none);
        if (t % 64 === 0) expect(a.stateHash()).toBe(b.stateHash());
      }
    },
    60_000,
  );
});
