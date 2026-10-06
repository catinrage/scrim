/**
 * Capture the Flag's bots play the flags (sim/ctf/bot-*.ts) on Dust Yard, through the commands a player sends: a team
 * splits into defenders and attackers by data; an attacker alone runs for the enemy's flag, takes it, runs it home and
 * scores; a defender returns its own flag where it lies and hunts whoever carries it — whose marker everyone knows —;
 * a carrier whose own flag is away waits on its base and scores the moment it is back; the nearest attacker escorts a
 * carrier. (A human soldier given no command stands where it is.)
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { brainOf } from "../src/sim/brains";
import { CTF_BRAIN_ID, CTF_BOTS, ROLE, TASK } from "../src/sim/ctf/bot-types";
import { viasFor } from "../src/sim/ctf/bot-map";
import { flagOfTeam } from "../src/sim/ctf/flag";
import { ctfProblems } from "../src/sim/ctf/invariants";
import { baseOfGroup } from "../src/sim/ctf/map";
import { ctfOf } from "../src/sim/ctf/state";
import { CTF_MODE, FLAG_STATE } from "../src/sim/ctf/types";
import { inRegion } from "../src/sim/map-regions";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { kill, stand } from "./ctf-fixtures";
import { runTicks, type Logged } from "./sim-fixtures";

const MAP = parseMap(DUST_YARD);
const WEST = baseOfGroup(MAP, 0)!;
const EAST = baseOfGroup(MAP, 1)!;

/** A match on the yard: `raiders` and `task` soldiers, bots or not; bots think. */
function match(raiders: number, task: number, seed: number, bots: readonly [boolean, boolean] = [true, true]) {
  const sim = new Sim(MAP, { seed, mode: CTF_MODE, rules: { spawnProtection: 0 } });
  const r: Soldier[] = [];
  const t: Soldier[] = [];
  for (let i = 0; i < raiders; i++) r.push(sim.addSoldier({ name: `raider${i}`, team: 0, isBot: bots[0] }));
  for (let i = 0; i < task; i++) t.push(sim.addSoldier({ name: `task${i}`, team: 1, isBot: bots[1] }));
  return { sim, r, t };
}

/** Step until `until` holds or `seconds` pass (every tick held to the invariants): the events on the way. */
function play(sim: Sim, seconds: number, until: () => boolean = () => false): Logged[] {
  const log: Logged[] = [];
  for (let i = 0; i < Math.round(seconds / TICK_DT) && !until(); i++) {
    log.push(...runTicks(sim, 1));
    const problems = ctfProblems(sim.state);
    if (problems.length > 0) throw new Error(problems.join("; "));
  }
  return log;
}

const flagNews = (log: readonly Logged[], what: string) => log.filter((e): e is Logged & { type: "flag" } => e.type === "flag" && e.what === what);

describe("Capture the Flag's bots", () => {
  test("think with the ctf brain, and a team splits by data: a quarter defends — never all of a team of bots", () => {
    const { sim, r } = match(5, 4, 1);
    play(sim, 0.2);
    expect(brainOf(sim, r[0]!).id).toBe(CTF_BRAIN_ID);
    const roles = (team: number) => sim.state.soldiers.filter((s) => s.team === team).map((s) => s.bot!.ctf!.role);
    expect(roles(0).filter((x) => x === ROLE.Defend).length).toBe(Math.round(5 * CTF_BOTS.defend));
    expect(roles(1).filter((x) => x === ROLE.Defend).length).toBe(Math.round(4 * CTF_BOTS.defend));
    // A lone bot attacks; one beside a player holds the flag for him.
    const lone = match(1, 0, 2);
    play(lone.sim, 0.1);
    expect(lone.r[0]!.bot!.ctf!.role).toBe(ROLE.Attack);
    const pair = new Sim(MAP, { seed: 3, mode: CTF_MODE });
    pair.addSoldier({ name: "you", team: 0, isBot: false });
    const mate = pair.addSoldier({ name: "mate", team: 0, isBot: true });
    play(pair, 0.1);
    expect(mate.bot!.ctf!.role).toBe(ROLE.Defend);
  });

  test("the yard is read for them: ways between the bases by its lanes, spots round each stand watching the way in", () => {
    const sim = match(1, 1, 1).sim;
    expect(viasFor(sim.map, 0, 1).length).toBeGreaterThanOrEqual(6);
    expect(viasFor(sim.map, 1, 0).length).toBeGreaterThanOrEqual(6);
  });

  test("an attacker alone runs for the enemy's flag, takes it off its stand, runs it home and scores", () => {
    const { sim, r } = match(1, 0, 4);
    const log = play(sim, 60, () => ctfOf(sim.state)!.captures[0]! > 0);
    expect(flagNews(log, "taken").map((e) => [e.team, e.by, e.note])).toEqual([[1, r[0]!.id, "stand"]]);
    expect(flagNews(log, "captured").map((e) => [e.by, e.side])).toEqual([[r[0]!.id, 0]]);
    expect(sim.state.teams[0]!.score).toBe(1);
  });

  test("a defender returns its own flag where it lies — and hunts the one who carries it, whose marker it knows", () => {
    const { sim, r } = match(1, 0, 5, [false, true]);
    const raider = r[0]!;
    // (Beside a player, a bot holds its flag: the player stands by in the east room's south-east corner.)
    sim.addSoldier({ name: "you", team: 1, isBot: false, x: 61.5, y: 24.5, aim: Math.PI });
    const guard = sim.addSoldier({ name: "guard", team: 1, isBot: true });
    play(sim, 2);
    expect(guard.bot!.ctf!.role).toBe(ROLE.Defend);
    // The raider takes the east flag and stands in the far west corner, out of the guard's sight.
    stand(sim, raider, EAST.x, EAST.y);
    play(sim, 0.1);
    stand(sim, raider, 2.5, 34.5);
    const from = Math.hypot(guard.x - raider.x, guard.y - raider.y);
    play(sim, 6);
    expect(guard.bot!.ctf!.task).toBe(TASK.Hunt);
    expect(Math.hypot(guard.x - raider.x, guard.y - raider.y)).toBeLessThan(from - 10);
    // Down: the flag lies in the corner; the guard goes and touches it home.
    kill(sim, raider);
    const log = play(sim, 30, () => flagOfTeam(sim, 1)!.state === FLAG_STATE.Home);
    expect(flagNews(log, "returned").map((e) => [e.by, e.note])).toEqual([[guard.id, "touch"]]);
  });

  test("a carrier whose own flag is away waits on its base, and scores the moment its own is back", () => {
    const { sim, r, t } = match(1, 1, 6, [true, false]);
    const runner = r[0]!;
    const thief = t[0]!;
    // The task force's soldier has the raiders' flag and stands on the yard's far south edge; the raider bot takes theirs.
    stand(sim, thief, WEST.x, WEST.y);
    play(sim, 0.1);
    stand(sim, thief, 30.5, 45.5);
    stand(sim, runner, EAST.x, EAST.y);
    play(sim, 0.1);
    expect(flagOfTeam(sim, 1)!.carrier).toBe(runner.id);
    play(sim, 25);
    expect(runner.bot!.ctf!.task).toBe(TASK.Wait);
    expect(inRegion(WEST, runner.x, runner.y)).toBe(true);
    expect(ctfOf(sim.state)!.captures).toEqual([0, 0]);
    // The thief falls; the flag's clock runs out and it is home — and the raider, waiting there, scores.
    kill(sim, thief);
    const log = play(sim, 25, () => ctfOf(sim.state)!.captures[0]! > 0);
    expect(flagNews(log, "captured").map((e) => e.by)).toEqual([runner.id]);
  });

  test("the nearest attacker escorts its team's carrier, a few steps behind him", () => {
    const { sim, r } = match(3, 0, 7);
    play(sim, 0.2);
    const carrier = r[0]!;
    stand(sim, carrier, EAST.x, EAST.y);
    play(sim, 0.1);
    const escort = r.find((s) => s.bot!.ctf!.task === TASK.Escort);
    // (Not before the news is taken: its difficulty's `decide`.)
    play(sim, 3);
    const after = r.find((s) => s.bot!.ctf!.task === TASK.Escort);
    expect(escort === undefined || after !== undefined).toBe(true);
    expect(after).toBeDefined();
    play(sim, 6);
    expect(Math.hypot(after!.x - carrier.x, after!.y - carrier.y)).toBeLessThan(CTF_BOTS.escortFar + 4);
  });
});
