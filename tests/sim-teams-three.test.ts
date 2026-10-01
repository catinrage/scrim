/**
 * N teams (foundation P6a): a sim with a third team — the N-team proofs'
 * test-militia (sim/content/teams.ts), never in the sandbox — plays by the
 * same rules as two. Each team spawns at its own spawn group's markers,
 * rounds pass friends and strike the other two teams, three sides of bots
 * fight each other and nobody their own, kills score for the killer's team,
 * each team keeps its own sightings; two teams allied against the third
 * fight it and never each other. Deterministic.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { TEAMS } from "../src/sim/content";
import { TEST_TEAM_DEFS } from "../src/sim/content/teams";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { hostile, REL, relation, teamDef, versus } from "../src/sim/teams/teams";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

// The third team is test-only: in TEAMS for this file alone.
withTestDefs(TEAMS, ...TEST_TEAM_DEFS);
const TEAMS3 = ["raiders", "taskforce", "test-militia"] as const;

/**
 * A 32 × 21 arena for three teams: spawns 1 (west, group 0), 2 (east, group
 * 1) and 3 (south, group 2), a block in the middle to fight round, waypoints
 * at the corners.
 */
const TRIANGLE = parseMap({
  id: "test-three",
  name: "Three",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H..............................H",
    "H..w........................w..H",
    "H..............................H",
    "H..............................H",
    "H..1.........................2.H",
    "H..1.........................2.H",
    "H.............######...........H",
    "H.............######...........H",
    "H.............######...........H",
    "H..............................H",
    "H..............................H",
    "H..............................H",
    "H..............................H",
    "H..............................H",
    "H..............................H",
    "H..w..........3..3..........w..H",
    "H..............................H",
    "H..............................H",
    "H..............................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {
    "1": { marker: { kind: "spawn", team: 0, angle: 0 } },
    "2": { marker: { kind: "spawn", team: 1, angle: Math.PI } },
    "3": { marker: { kind: "spawn", team: 2, angle: -Math.PI / 2 } },
  },
});

const three = (seed = 1, relations?: readonly (0 | 1 | 2)[]) => new Sim(TRIANGLE, { seed, teams: TEAMS3, ...(relations ? { relations } : {}) });

/** One press of Fire every 20 ticks, `n` times, along `aimAngle`. */
const taps = (sim: Sim, id: number, n: number, aimAngle = 0) =>
  runTicks(sim, n * 20, (i) => new Map([[id, cmd({ aimAngle, buttons: i % 20 === 0 ? BUTTON.Fire : 0 })]]));

/** `n` bots on each team, their roster's names and guns. */
function crews(sim: Sim, n: number): Soldier[][] {
  return [0, 1, 2].map((team) =>
    Array.from({ length: n }, (_, i) => {
      const r = teamDef(sim.state, team).roster;
      return sim.addSoldier({ name: r.names[i]!, team, isBot: true, primary: r.primaries[i % r.primaries.length]! });
    }),
  );
}

describe("three teams", () => {
  test("each spawns at its own spawn group's markers; every team hostile to the other two", () => {
    const sim = three();
    expect(sim.state.teams.map((t) => [t.def, t.spawns])).toEqual([
      ["raiders", 0],
      ["taskforce", 1],
      ["test-militia", 2],
    ]);
    expect(sim.state.relations).toEqual(versus(3));
    const s = [0, 1, 2].map((team) => sim.addSoldier({ name: `s${team}`, team }));
    for (const [team, soldier] of s.entries()) {
      expect(TRIANGLE.spawns.some((p) => p.team === team && p.x === soldier.x && p.y === soldier.y)).toBe(true);
    }
    for (const a of s) for (const b of s) expect(relation(sim.state, a, b)).toBe(a === b ? REL.Self : REL.Enemy);
  });

  test("rounds pass a teammate and strike both other teams (friendly fire off)", () => {
    const sim = three(2);
    sim.dispatch({ type: "setRules", rules: { infiniteAmmo: true, botsAi: false } });
    const a = addAt(sim, 3.5, 12.5);
    const mate = addAt(sim, 7.5, 12.5, { name: "mate" });
    const foe = addAt(sim, 11.5, 12.5, { team: 1, name: "foe" });
    const militia = addAt(sim, 15.5, 12.5, { team: 2, name: "militia" });
    const hits = of(taps(sim, a.id, 1), "hit");
    expect(hits.map((h) => h.targetId)).toEqual([foe.id]);
    foe.alive = false;
    foe.hp = 0;
    const next = of(taps(sim, a.id, 1), "hit");
    expect(next.map((h) => h.targetId)).toEqual([militia.id]);
    expect(mate.hp).toBe(100);
  });

  test("three sides of bots fight: every team kills, nobody kills its own, each team scores its kills, each keeps its sightings", () => {
    const sim = three(7);
    const teams = crews(sim, 2);
    const log = runTicks(sim, Math.round(60 / TICK_DT));
    const deaths = of(log, "death");
    expect(deaths.length).toBeGreaterThan(6);
    const byId = new Map(sim.state.soldiers.map((s) => [s.id, s]));
    for (const d of deaths) {
      const killer = byId.get(d.killerId)!;
      const victim = byId.get(d.victimId)!;
      if (killer !== victim) expect(hostile(sim.state, killer, victim)).toBe(true);
    }
    for (const [team, crew] of teams.entries()) {
      const kills = crew.reduce((n, s) => n + s.kills, 0);
      expect({ team, killed: kills > 0 }).toEqual({ team, killed: true });
      expect(sim.state.teams[team]!.score).toBe(kills);
    }
    // Every team died at the hands of both others at some point.
    const pairs = new Set(deaths.map((d) => `${byId.get(d.killerId)!.team}>${byId.get(d.victimId)!.team}`));
    for (const t of [0, 1, 2]) expect([...pairs].some((p) => p.endsWith(`>${t}`))).toBe(true);
    // Sightings are kept per team, of enemies only.
    const recorded = new Set(sim.state.sightings.map((r) => r.team));
    expect(recorded.size).toBeGreaterThan(1);
    for (const r of sim.state.sightings) expect(sim.state.soldiers.find((s) => s.id === r.id)!.team).not.toBe(r.team);
  });

  test("two teams allied against the third: they fight it, never each other", () => {
    // Raiders and task force allies; the militia hostile to both (and they to it).
    const allied = [REL.Ally, REL.Ally, REL.Enemy, REL.Ally, REL.Ally, REL.Enemy, REL.Enemy, REL.Enemy, REL.Ally] as const;
    const sim = three(11, allied);
    crews(sim, 2);
    const log = runTicks(sim, Math.round(60 / TICK_DT));
    const deaths = of(log, "death");
    expect(deaths.length).toBeGreaterThan(3);
    const teamOf = new Map(sim.state.soldiers.map((s) => [s.id, s.team]));
    for (const d of deaths) {
      const pair = [teamOf.get(d.killerId)!, teamOf.get(d.victimId)!].sort().join("");
      expect({ pair, allies: pair === "01" }).toEqual({ pair, allies: false });
    }
    expect(deaths.some((d) => teamOf.get(d.victimId) === 2)).toBe(true);
    // Allies share nothing of what they see: a team's own sightings are of the militia only.
    for (const r of sim.state.sightings) expect(r.team === 2 || teamOf.get(r.id) === 2).toBe(true);
  });

  test("deterministic: the same seed fights the same fight", () => {
    const run = () => {
      const sim = three(5);
      crews(sim, 2);
      runTicks(sim, Math.round(20 / TICK_DT));
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});
