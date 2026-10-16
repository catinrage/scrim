/**
 * The match modes (foundation P6b; sim/teams/match.ts, mode-tdm.ts,
 * mode-dm.ts): Team Deathmatch — teams score their kills of enemies to a
 * limit or a clock — and Deathmatch — everyone on their own, each scoring
 * their kills, spawning away from the rest. Their lifecycle: a match plays,
 * ends (by score or time; a tie is a draw), freezes play for the
 * intermission and begins again with every score at 0 and everyone back at a
 * spawn point; kills after the end do not score; the same seed and commands
 * play the same matches.
 */
import { describe, expect, test } from "bun:test";
import { TEAMS } from "../src/sim/content";
import { SANDBOX_TEAMS, TEST_TEAM_DEFS } from "../src/sim/content/teams";
import { applyDamage } from "../src/sim/damage/damage";
import { Sim } from "../src/sim/sim";
import { MATCH, nextMatchIn, timeLeft, type MatchState } from "../src/sim/teams/match";
import { soldierLead, spawnAway } from "../src/sim/teams/mode-dm";
import { teamLead } from "../src/sim/teams/mode-tdm";
import { freeForAll, REL, versus } from "../src/sim/teams/teams";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, of, RANGE, runTicks } from "./sim-fixtures";
import { BUTTON } from "../src/sim/command";
import { held } from "../src/sim/items/inventory";
import { ARENA } from "./sim-yards";
import { DUST_YARD } from "../src/maps/dust-yard";
import { DM_SPAWN } from "../src/sim/teams/dm-spawns";
import { parseMap } from "../src/sim/map-parser";
import { withTestDefs } from "./test-defs";

// The N-team proofs' third team (test-militia), for "any number of teams".
withTestDefs(TEAMS, ...TEST_TEAM_DEFS);

const match = (sim: Sim): MatchState => sim.state.mode.state as MatchState;
const kill = (sim: Sim, victim: number, by: number) => applyDamage(sim, victim, blow({ damage: 500, attackerId: by }));
const ticks = (seconds: number) => Math.round(seconds / TICK_DT);

describe("Team Deathmatch", () => {
  test("the sandbox's two teams, hostile; a match begins: its limits (the options' over the defaults), on the clock", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 3 } });
    expect(sim.state.teams.map((t) => t.def)).toEqual([...SANDBOX_TEAMS]);
    expect(sim.state.relations).toEqual(versus(2));
    expect(match(sim)).toEqual({ phase: MATCH.Play, match: 1, startedAt: 0, endedAt: -1, scoreLimit: 3, timeLimit: 600, intermission: 10, winner: -1, endedBy: "" });
    expect(timeLeft(sim.state.time, match(sim))).toBe(600);
    // Any number of teams: three, each against the rest.
    const three = new Sim(RANGE, { mode: "tdm", teams: ["raiders", "taskforce", "test-militia"] });
    expect(three.state.relations).toEqual(versus(3));
  });

  test("a kill of an enemy scores for the team; a teammate's does not; the first team to the limit wins, and play freezes", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 2 } });
    const [a, b] = [addAt(sim, 5.5, 3.5, { team: 0 }), addAt(sim, 7.5, 3.5, { team: 0 })];
    const [x, y] = [addAt(sim, 20.5, 3.5, { team: 1 }), addAt(sim, 22.5, 3.5, { team: 1 })];
    kill(sim, b.id, a.id);
    kill(sim, x.id, a.id);
    expect([sim.state.teams[0]!.score, a.kills]).toEqual([1, 1]);
    runTicks(sim, 1);
    expect(match(sim).phase).toBe(MATCH.Play);
    kill(sim, y.id, b.id);
    const log = runTicks(sim, 1);
    expect(match(sim)).toMatchObject({ phase: MATCH.Over, winner: 0, endedBy: "score", endedAt: sim.state.time });
    expect(of(log, "mode")).toEqual([expect.objectContaining({ mode: "tdm", what: "end", winner: 0, match: 1 })]);
    expect(teamLead(sim)).toEqual({ leader: 0, score: 2, tied: false });
    // Frozen: nobody moves or fires, the dead stay down, a kill no longer scores.
    const at = a.x;
    const frozen = runTicks(sim, ticks(5), () => new Map([[a.id, cmd({ moveX: 1, buttons: 1 })]]));
    expect([a.x, of(frozen, "shot").length, x.alive, y.alive]).toEqual([at, 0, false, false]);
    kill(sim, a.id, x.id);
    expect(sim.state.teams[1]!.score).toBe(0);
    expect(nextMatchIn(sim.state.time, match(sim))).toBeCloseTo(5, 6);
  });

  test("after the intermission the next match: scores 0, everyone back at a spawn point, alive and armed; then play goes on", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 2 } });
    const a = addAt(sim, 5.5, 3.5, { team: 0 });
    const x = addAt(sim, 20.5, 3.5, { team: 1 });
    kill(sim, x.id, a.id);
    runTicks(sim, 1);
    expect(match(sim).phase).toBe(MATCH.Over);
    const log = runTicks(sim, ticks(2));
    expect(match(sim)).toMatchObject({ phase: MATCH.Play, match: 2, winner: -1, endedBy: "", endedAt: -1 });
    expect([sim.state.teams[0]!.score, a.kills, x.deaths, x.alive, a.alive]).toEqual([0, 0, 0, true, true]);
    const [spawnA, spawnB] = [RANGE.spawns.find((p) => p.team === 0)!, RANGE.spawns.find((p) => p.team === 1)!];
    expect([a.x, a.y, x.x, x.y]).toEqual([spawnA.x, spawnA.y, spawnB.x, spawnB.y]);
    const tail = of(log, "spawn").map((e) => e.soldierId);
    expect(tail).toEqual([a.id, x.id]);
    expect(of(log, "mode")).toEqual([expect.objectContaining({ what: "start", match: 2 })]);
    expect(log.findIndex((e) => e.type === "mode")).toBeGreaterThan(log.findIndex((e) => e.type === "spawn"));
    runTicks(sim, 10, () => new Map([[a.id, cmd({ moveX: 1 })]]));
    expect(a.x).toBeGreaterThan(spawnA.x);
  });

  test("a pin pulled when the match ends is not let go while play is frozen; the next match hands a fresh kit", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 1 } });
    const a = addAt(sim, 5.5, 3.5, { team: 0 });
    const x = addAt(sim, 20.5, 3.5, { team: 1 });
    arm(sim, a, "he");
    runTicks(sim, 30, () => new Map([[a.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(a.grenadeHold).toBe(1);
    kill(sim, x.id, a.id);
    // The match ends as that tick's mode phase runs, Fire still held; then Fire is let go all through the freeze: no throw.
    runTicks(sim, 1, () => new Map([[a.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(match(sim).phase).toBe(MATCH.Over);
    const frozen = runTicks(sim, ticks(1) - 2, () => new Map([[a.id, cmd()]]));
    expect(of(frozen, "throw")).toEqual([]);
    expect([match(sim).phase, a.grenadeHold]).toEqual([MATCH.Over, 1]);
    runTicks(sim, 5);
    expect([match(sim).match, a.grenadeHold, held(a)?.def]).toEqual([2, 0, "carbine"]);
  });

  test("the clock: the team ahead wins when time runs out; level, it is a draw", () => {
    for (const [lead, winner] of [
      [true, 1],
      [false, -1],
    ] as const) {
      const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { timeLimit: 2 } });
      const a = addAt(sim, 5.5, 3.5, { team: 0 });
      const x = addAt(sim, 20.5, 3.5, { team: 1 });
      if (lead) kill(sim, a.id, x.id);
      const log = runTicks(sim, ticks(2) + 1);
      expect(match(sim)).toMatchObject({ phase: MATCH.Over, winner, endedBy: "time" });
      expect(of(log, "mode")).toHaveLength(1);
      expect(timeLeft(sim.state.time, match(sim))).toBe(0);
    }
  });

  test("a reset starts the first match afresh", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1 } });
    const a = addAt(sim, 5.5, 3.5, { team: 0 });
    const x = addAt(sim, 20.5, 3.5, { team: 1 });
    kill(sim, x.id, a.id);
    runTicks(sim, 5);
    sim.reset();
    expect(match(sim)).toMatchObject({ phase: MATCH.Play, match: 1, scoreLimit: 1, startedAt: 0 });
    expect(sim.state.teams.map((t) => t.score)).toEqual([0, 0]);
  });
});

describe("Deathmatch", () => {
  test("one team, everyone, hostile to itself; faster respawns; a kill scores for the killer, not the team", () => {
    const sim = new Sim(RANGE, { mode: "dm" });
    expect(sim.state.teams.map((t) => t.def)).toEqual(["everyone"]);
    expect(sim.state.relations).toEqual(freeForAll(1));
    expect(sim.state.relations[0]).toBe(REL.Enemy);
    expect([sim.rules.respawnDelay, sim.rules.botRespawnDelay]).toEqual([2, 2]);
    expect(match(sim).scoreLimit).toBe(15);
    const a = addAt(sim, 5.5, 3.5);
    const b = addAt(sim, 9.5, 3.5);
    kill(sim, b.id, a.id);
    expect([a.kills, b.deaths, sim.state.teams[0]!.score, b.respawnTimer]).toEqual([1, 1, 0, 2]);
    expect(soldierLead(sim)).toEqual({ leader: a.id, score: 1, tied: false });
  });

  test("the first to the limit wins (a soldier's id); a tie on time is a draw", () => {
    const sim = new Sim(RANGE, { mode: "dm", modeOptions: { scoreLimit: 2 } });
    const [a, b, c] = [addAt(sim, 5.5, 3.5), addAt(sim, 9.5, 3.5), addAt(sim, 13.5, 3.5)];
    kill(sim, b.id, c.id);
    kill(sim, a.id, c.id);
    const log = runTicks(sim, 1);
    expect(match(sim)).toMatchObject({ phase: MATCH.Over, winner: c.id, endedBy: "score" });
    expect(of(log, "mode")[0]).toMatchObject({ mode: "dm", what: "end", winner: c.id });
    const tie = new Sim(RANGE, { mode: "dm", modeOptions: { timeLimit: 1 } });
    const [p, q] = [addAt(tie, 5.5, 3.5), addAt(tie, 9.5, 3.5)];
    kill(tie, q.id, p.id);
    runTicks(tie, ticks(0.5));
    kill(tie, p.id, q.id);
    runTicks(tie, ticks(0.6));
    expect(match(tie)).toMatchObject({ phase: MATCH.Over, winner: -1, endedBy: "time" });
  });

  test("a soldier spawns away from the others: out of every living enemy's reach, wherever the dice put it", () => {
    const sim = new Sim(ARENA, { mode: "dm" });
    // Every living enemy in the west: a soldier comes in away from them; moved east, it comes back away from them there.
    const west = [addAt(sim, 3.5, 6.5), addAt(sim, 4.5, 5.5)];
    const s = sim.addSoldier({ name: "late", team: 0 });
    const away = (): number => Math.min(...west.map((o) => Math.hypot(o.x - s.x, o.y - s.y)));
    expect(away()).toBeGreaterThanOrEqual(DM_SPAWN.gap);
    for (const o of west) {
      o.x += 24;
    }
    kill(sim, s.id, west[0]!.id);
    runTicks(sim, ticks(2) + 2);
    expect(s.alive).toBe(true);
    expect(away()).toBeGreaterThanOrEqual(DM_SPAWN.gap);
    // The spawn points stay the way in where no place is found (sim/teams/dm-spawns.ts): far from the living.
    const alone = new Sim(ARENA, { mode: "dm" });
    const first = alone.addSoldier({ name: "a", team: 0 });
    expect(spawnAway(alone, first, false)).not.toBeNull();
  });

  test("spawns are random: the dice pick among the points far enough away, not the same few in turn", () => {
    const sim = new Sim(parseMap(DUST_YARD), { mode: "dm", seed: 3 });
    const s = sim.addSoldier({ name: "a", team: 0 });
    const picks = new Set<number>();
    for (let i = 0; i < 40; i++) picks.add(spawnAway(sim, s, false)!.index);
    expect(picks.size).toBeGreaterThan(4);
    // The same seed, the same draws: a match replays.
    const draws = (): number[] => {
      const twin = new Sim(parseMap(DUST_YARD), { mode: "dm", seed: 3 });
      const me = twin.addSoldier({ name: "a", team: 0 });
      return [0, 1, 2, 3, 4].map(() => spawnAway(twin, me, false)!.index);
    };
    expect(draws()).toEqual(draws());
  });

  test("bots fight it out, each for himself: kills score for the soldiers and the leader is the one with the most", () => {
    const sim = new Sim(ARENA, { mode: "dm", seed: 9 });
    const bots = [0, 1, 2, 3].map((i) => sim.addSoldier({ name: `b${i}`, team: 0, isBot: true }));
    const log = runTicks(sim, ticks(40));
    const deaths = of(log, "death");
    expect(deaths.length).toBeGreaterThan(3);
    expect(bots.reduce((n, s) => n + s.kills, 0)).toBe(deaths.filter((d) => d.killerId !== d.victimId).length);
    const top = Math.max(...bots.map((s) => s.kills));
    expect(soldierLead(sim).score).toBe(top);
    expect(sim.state.teams[0]!.score).toBe(0);
  });
});

describe("matches replay exactly", () => {
  for (const mode of ["tdm", "dm"] as const) {
    test(`${mode}: two sims, the same seed and roster — bots fighting through an end and the next match — hash the same every second`, () => {
      const make = () => {
        const sim = new Sim(ARENA, { mode, seed: 21, modeOptions: { scoreLimit: 3, intermission: 1.5 } });
        for (let i = 0; i < 4; i++) sim.addSoldier({ name: `b${i}`, team: mode === "tdm" ? i % 2 : 0, isBot: true });
        return sim;
      };
      const [a, b] = [make(), make()];
      let matches = 1;
      for (let t = 0; t < ticks(60); t++) {
        a.step(new Map());
        b.step(new Map());
        if (t % 64 === 0) expect(a.stateHash()).toBe(b.stateHash());
        matches = Math.max(matches, match(a).match);
      }
      expect(a.stateHash()).toBe(b.stateHash());
      expect(matches).toBeGreaterThan(1);
    });
  }
});
