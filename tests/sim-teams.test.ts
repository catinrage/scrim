/**
 * Teams as data (foundation F6, P6a.1; sim/teams/teams.ts): the teams in
 * play and the relation matrix every friend-or-foe rule asks — rounds and
 * blades (friendly fire), blasts, bots' sight, hearing and blows, scoring,
 * team sight. The sandbox's two teams keep today's rules (the golden master
 * holds them byte for byte); the same rules make a free-for-all (a team
 * hostile to itself), allies across teams and neutral sides.
 */
import { describe, expect, test } from "bun:test";
import { TEAMS } from "../src/sim/content";
import { SANDBOX_TEAMS } from "../src/sim/content/teams";
import { placementTeam } from "../src/sim/map-placements";
import { Sim } from "../src/sim/sim";
import { createState } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import {
  checkRelations,
  freeForAll,
  friendly,
  hostile,
  REL,
  relation,
  sharesSight,
  spawnGroupOf,
  teamDef,
  teamOfGroup,
  teamRelation,
  versus,
} from "../src/sim/teams/teams";
import { NO_TEAM, TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, RANGE, runTicks } from "./sim-fixtures";
import { BUTTON } from "../src/sim/command";
import { addGrenade } from "./world-fixtures";
import { ARENA, PHYS } from "./sim-yards";

const side = (id: number, team: number) => ({ id, team });

/** One press of Fire every 20 ticks, `n` times, along `aimAngle`. */
const taps = (sim: Sim, id: number, n: number, aimAngle = 0) =>
  runTicks(sim, n * 20, (i) => new Map([[id, cmd({ aimAngle, buttons: i % 20 === 0 ? BUTTON.Fire : 0 })]]));

describe("relations", () => {
  test("the sandbox's two teams: each allied with itself, hostile to the other", () => {
    const st = createState(1);
    expect(st.teams).toEqual([
      { def: "raiders", spawns: 0, score: 0 },
      { def: "taskforce", spawns: 1, score: 0 },
    ]);
    expect(st.relations).toEqual([REL.Ally, REL.Enemy, REL.Enemy, REL.Ally]);
    expect(relation(st, side(1, 0), side(1, 0))).toBe(REL.Self);
    expect(relation(st, side(1, 0), side(2, 0))).toBe(REL.Ally);
    expect(relation(st, side(1, 0), side(3, 1))).toBe(REL.Enemy);
    expect([friendly(st, side(1, 0), side(1, 0)), friendly(st, side(1, 0), side(2, 0)), friendly(st, side(1, 0), side(3, 1))]).toEqual([true, true, false]);
    expect([hostile(st, side(1, 0), side(1, 0)), hostile(st, side(1, 0), side(2, 0)), hostile(st, side(1, 0), side(3, 1))]).toEqual([false, false, true]);
    expect([sharesSight(st, 0), sharesSight(st, 1)]).toEqual([true, true]);
  });

  test("no team, or a team not in play, is neutral; nobody (id −1) is never itself", () => {
    const st = createState(1);
    expect(teamRelation(st, 0, NO_TEAM)).toBe(REL.Neutral);
    expect(teamRelation(st, 5, 0)).toBe(REL.Neutral);
    expect(relation(st, side(-1, 0), side(-1, 0))).toBe(REL.Ally);
    expect(relation(st, side(4, 0), side(9, NO_TEAM))).toBe(REL.Neutral);
    expect(friendly(st, side(4, 0), side(9, NO_TEAM))).toBe(false);
    expect(hostile(st, side(4, 0), side(9, NO_TEAM))).toBe(false);
  });

  test("a free-for-all: a team hostile to itself — everyone an enemy but oneself, no shared sight", () => {
    expect(freeForAll(2)).toEqual([REL.Enemy, REL.Enemy, REL.Enemy, REL.Enemy]);
    const st = createState(1, undefined, { teams: [{ def: "raiders", spawns: 0, score: 0 }], relations: freeForAll(1) });
    expect(relation(st, side(1, 0), side(2, 0))).toBe(REL.Enemy);
    expect(relation(st, side(1, 0), side(1, 0))).toBe(REL.Self);
    expect(friendly(st, side(1, 0), side(1, 0))).toBe(true);
    expect(sharesSight(st, 0)).toBe(false);
  });

  test("versus(n) and the checks on a relation matrix", () => {
    expect(versus(3)).toEqual([0, 1, 1, 1, 0, 1, 1, 1, 0]);
    expect(() => checkRelations(2, [0, 1, 1])).toThrow("4 numbers");
    expect(() => checkRelations(1, [REL.Self])).toThrow("not Ally");
    expect(() => checkRelations(1, [7])).toThrow("not Ally");
    expect(checkRelations(2, [0, 2, 2, 0])).toEqual([0, 2, 2, 0]);
  });
});

describe("setting the teams up", () => {
  test("a sim plays the sandbox's teams by default, others when asked; a reset keeps them and zeroes the scores", () => {
    const sim = new Sim(RANGE, { seed: 1 });
    expect(sim.state.teams.map((t) => t.def)).toEqual([...SANDBOX_TEAMS]);
    expect(teamDef(sim.state, 1)).toBe(TEAMS.get("taskforce"));
    const mine = new Sim(RANGE, { seed: 1, teams: ["taskforce", "raiders"], relations: [REL.Ally, REL.Neutral, REL.Neutral, REL.Ally] });
    expect(mine.state.teams.map((t) => [t.def, t.spawns])).toEqual([
      ["taskforce", 1],
      ["raiders", 0],
    ]);
    mine.state.teams[0]!.score = 3;
    mine.reset();
    expect(mine.state.teams.map((t) => [t.def, t.spawns, t.score])).toEqual([
      ["taskforce", 1, 0],
      ["raiders", 0, 0],
    ]);
    expect(mine.state.relations).toEqual([REL.Ally, REL.Neutral, REL.Neutral, REL.Ally]);
  });

  test("an unknown team, a bad matrix, a soldier on a team not in play: clear errors", () => {
    expect(() => new Sim(RANGE, { teams: ["pirates"] })).toThrow('Unknown team "pirates"');
    expect(() => new Sim(RANGE, { teams: [] })).toThrow("at least one team");
    expect(() => new Sim(RANGE, { teams: ["raiders"], relations: [REL.Ally, REL.Enemy] })).toThrow("1 numbers");
    const sim = new Sim(RANGE, { teams: ["raiders"] });
    expect(() => sim.addSoldier({ name: "x", team: 1 })).toThrow("No team 1 in play");
  });

  test("a team spawns at its spawn group's markers: the task force playing first still spawns at B", () => {
    const sim = new Sim(RANGE, { seed: 1, teams: ["taskforce", "raiders"] });
    const a = sim.addSoldier({ name: "a", team: 0 });
    const b = sim.addSoldier({ name: "b", team: 1 });
    const at = (group: number) => RANGE.spawns.find((p) => p.team === group)!;
    expect([a.x, a.y]).toEqual([at(1).x, at(1).y]);
    expect([b.x, b.y]).toEqual([at(0).x, at(0).y]);
    expect([spawnGroupOf(sim.state, 0), spawnGroupOf(sim.state, 1), spawnGroupOf(sim.state, 7)]).toEqual([1, 0, NO_TEAM]);
    expect([teamOfGroup(sim.state, 0), teamOfGroup(sim.state, 1), teamOfGroup(sim.state, 2)]).toEqual([1, 0, NO_TEAM]);
  });

  test("a placement's team is any spawn group", () => {
    const p = (team: unknown) => ({ kind: "tank", x: 0, y: 0, angle: 0, params: { team } as Record<string, number> });
    expect([0, 1, 2, 7].map((t) => placementTeam(p(t)))).toEqual([0, 1, 2, 7]);
    for (const bad of [-1, 1.5, "1", true]) expect(placementTeam(p(bad))).toBeNull();
  });
});

describe("every friend-or-foe rule asks the relations", () => {
  test("allies across teams: rounds pass them, bots leave them be, a kill of one scores nothing", () => {
    // Two teams allied with each other: nobody is an enemy.
    const allies = { teams: ["raiders", "taskforce"], relations: [REL.Ally, REL.Ally, REL.Ally, REL.Ally] };
    const sim = new Sim(RANGE, { seed: 2, rules: { infiniteAmmo: true }, ...allies });
    const a = addAt(sim, 5.5, 4.5);
    const ally = addAt(sim, 10.5, 4.5, { team: 1, isBot: true, aim: Math.PI });
    const log = taps(sim, a.id, 3);
    expect(of(log, "hit")).toHaveLength(0);
    expect(ally.hp).toBe(100);
    // The bot has the other on screen, eye to eye, and holds fire.
    expect(ally.bot!.mode).not.toBe("engage");
    expect(of(log, "shot").filter((e) => e.soldierId === ally.id)).toHaveLength(0);
    // With friendly fire on, rounds hurt the ally (back in the line of fire, standing still); its death scores for nobody.
    sim.dispatch({ type: "setRules", rules: { friendlyFire: true, botsAi: false } });
    Object.assign(ally, { x: 10.5, y: 4.5, vx: 0, vy: 0, hp: 1 });
    const kill = taps(sim, a.id, 1);
    expect(of(kill, "death")).toEqual([expect.objectContaining({ victimId: ally.id, killerId: a.id })]);
    expect([a.kills, sim.state.teams[0]!.score, sim.state.teams[1]!.score]).toEqual([0, 0, 0]);
  });

  test("neutral: rounds strike a neutral side, bots ignore it, its death scores nothing", () => {
    const neutral = { teams: ["raiders", "taskforce"], relations: [REL.Ally, REL.Neutral, REL.Neutral, REL.Ally] };
    const sim = new Sim(RANGE, { seed: 2, rules: { infiniteAmmo: true }, ...neutral });
    const a = addAt(sim, 5.5, 4.5);
    const other = addAt(sim, 10.5, 4.5, { team: 1, isBot: true, aim: Math.PI });
    other.hp = 1;
    const log = taps(sim, a.id, 1);
    expect(of(log, "death")).toEqual([expect.objectContaining({ victimId: other.id, killerId: a.id })]);
    expect([a.kills, sim.state.teams[0]!.score]).toEqual([0, 0]);
    // A neutral bot neither fights nor spots the soldier in front of it.
    const calm = new Sim(RANGE, { seed: 2, ...neutral });
    const me = addAt(calm, 5.5, 4.5);
    const bot = addAt(calm, 10.5, 4.5, { team: 1, isBot: true, aim: Math.PI });
    const heard = runTicks(calm, 64, (i) => new Map([[me.id, cmd({ buttons: i % 20 === 0 ? BUTTON.Fire : 0, aimAngle: -Math.PI / 2 })]]));
    expect(of(heard, "shot").filter((e) => e.soldierId === bot.id)).toHaveLength(0);
    expect(bot.bot!.mode).toBe("patrol");
    expect(teamSees(calm.state, 1, me.id)).toBe(false);
  });

  test("a free-for-all: one team hostile to itself — rounds hit its members without friendly fire, kills score, bots fight each other", () => {
    const ffa = { teams: ["raiders"], relations: freeForAll(1) };
    const sim = new Sim(RANGE, { seed: 4, rules: { infiniteAmmo: true }, ...ffa });
    const a = addAt(sim, 5.5, 4.5);
    const b = addAt(sim, 10.5, 4.5, { aim: Math.PI });
    b.hp = 1;
    const log = taps(sim, a.id, 1);
    expect(of(log, "death")).toEqual([expect.objectContaining({ victimId: b.id, killerId: a.id })]);
    expect([a.kills, b.deaths, sim.state.teams[0]!.score]).toEqual([1, 1, 1]);
    // Nobody shares sight: no team record, whoever sees whom.
    expect(sim.state.sightings).toEqual([]);

    // Four bots on the one team fight it out.
    const arena = new Sim(ARENA, { seed: 9, ...ffa });
    const bots = [0, 1, 2, 3].map((i) => arena.addSoldier({ name: `b${i}`, team: 0, isBot: true }));
    const fight = runTicks(arena, Math.round(40 / TICK_DT));
    const deaths = of(fight, "death");
    expect(deaths.length).toBeGreaterThan(3);
    expect(deaths.every((d) => d.killerId !== d.victimId)).toBe(true);
    expect(bots.reduce((n, s) => n + s.kills, 0)).toBe(deaths.length);
    expect(arena.state.teams[0]!.score).toBe(deaths.length);
    expect(arena.state.sightings).toEqual([]);
  });

  test("an HE spares the thrower's allies (not the thrower) unless friendly fire is on — in a free-for-all it spares nobody", () => {
    for (const [setup, spared] of [
      [{}, true],
      [{ teams: ["raiders"], relations: freeForAll(1) }, false],
    ] as const) {
      const sim = new Sim(PHYS, { seed: 5, rules: { infiniteAmmo: true }, ...setup });
      const owner = addAt(sim, 12.5, 2.5);
      const mate = addAt(sim, 12.5, 1.5);
      addGrenade(sim, "he", 13.5, 2.5, { owner: owner.id, team: owner.team });
      const hits = of(runTicks(sim, 8), "hit");
      expect(hits.some((h) => h.targetId === owner.id)).toBe(true);
      expect(hits.some((h) => h.targetId === mate.id)).toBe(!spared);
    }
  });

  test("scoring: a kill of an enemy counts for the killer and its team; a teamkill and a suicide count for nobody", () => {
    const sim = new Sim(RANGE, { seed: 3, rules: { infiniteAmmo: true, friendlyFire: true } });
    const a = addAt(sim, 5.5, 4.5);
    const foe = addAt(sim, 10.5, 4.5, { team: 1 });
    foe.hp = 1;
    taps(sim, a.id, 1);
    expect([a.kills, sim.state.teams[0]!.score, sim.state.teams[1]!.score]).toEqual([1, 1, 0]);
    const mate = addAt(sim, 10.5, 6.5);
    mate.hp = 1;
    taps(sim, a.id, 1, Math.atan2(2, 5));
    expect(mate.alive).toBe(false);
    expect([a.kills, sim.state.teams[0]!.score]).toEqual([1, 1]);
  });
});
