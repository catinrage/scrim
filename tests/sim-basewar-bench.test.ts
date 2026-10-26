/**
 * Base war's commanders have no body (sim/basewar/bench.ts): a player is on the bench from the moment it joins — down,
 * never back on its own, off the field — and again each new match; a side with no player gets a bot commander by
 * itself, so a match against one needs no bots set (the recipe adds none: the mode's roster is its own).
 */
import { describe, expect, test } from "bun:test";
import { OLD_TOWN } from "../src/maps/old-town";
import { BUILDING } from "../src/sim/build/building";
import { createMatch } from "../src/sim/recipe";
import { MATCH } from "../src/sim/teams/match";
import { baseWarSim, play, player, strike, war } from "./basewar-fixtures";
import { runTicks } from "./sim-fixtures";

describe("the commanders' bench", () => {
  test("a match made for one player: it, and a bot commander on the other side — whatever bots were asked for", () => {
    const { sim, players } = createMatch({ mode: "basewar", map: OLD_TOWN, bots: [3, 3], options: { players: [{ name: "Ada", team: 0 }] } });
    runTicks(sim, 1);
    const roster = sim.state.soldiers.map((s) => [s.team, s.isBot]);
    expect(roster).toEqual([[0, false], [1, true]]);
    expect(players).toEqual([sim.state.soldiers[0]!.id]);
    // Nobody stands on the field: both are commanders, with nothing to respawn.
    expect(sim.state.soldiers.map((s) => [s.alive, s.offField, s.respawnTimer])).toEqual([[false, true, -1], [false, true, -1]]);
    runTicks(sim, 600);
    expect(sim.state.soldiers.every((s) => !s.alive)).toBe(true);
  });

  test("a side with a player gets no bot; the bot commander plays its side: it builds", () => {
    const sim = baseWarSim();
    player(sim, 0);
    player(sim, 1);
    play(sim, 1);
    expect(sim.state.soldiers).toHaveLength(2);
    const lone = baseWarSim();
    player(lone, 0);
    play(lone, 20);
    const bot = lone.state.soldiers.find((s) => s.team === 1)!;
    expect(bot.isBot).toBe(true);
    expect(lone.world.all(BUILDING).some((e) => e.team === 1 && e.def !== "basewar-hq")).toBe(true);
  });

  test("a new match benches everyone again", () => {
    const sim = baseWarSim({ shieldLosses: 0, intermission: 2 });
    const a = player(sim, 0);
    play(sim, 0.1);
    strike(sim, war(sim).sides[1]!.hq, 1e9, a.id);
    play(sim, 2.3);
    expect(war(sim).phase).toBe(MATCH.Play);
    expect(sim.state.soldiers.map((s) => [s.alive, s.offField])).toEqual([[false, true], [false, true]]);
  });
});
