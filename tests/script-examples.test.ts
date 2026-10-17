/**
 * The two example scripts (examples/scripts/), end to end on a match's server (M10 SC3): each loaded as the server
 * loads it (its TypeScript compiled), attached as the match is made, and a whole bot match played to its winner —
 * then the server's own record of the match replayed, the scripts made again from what it carries, to every hash.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { ScriptHost } from "../src/script/host/host";
import { MatchServer } from "../src/server/match-server";
import type { SimEventMap } from "../src/sim/events";
import { playReplay, type ReplayRecipe } from "../src/sim/replay";
import { matchOf } from "../src/sim/teams/match";
import { example } from "./script-host-fixtures";

/** Play `file` on a server's match of `recipe` until the match is over (at most `seconds`): what it said, and the server. */
async function play(file: string, recipe: ReplayRecipe, seconds: number) {
  const server = new MatchServer({ ...recipe, map: mapById(recipe.map) }, { record: recipe });
  const reports: string[] = [];
  const host = new ScriptHost([example(file)], { report: (r) => reports.push(`${r.level}: ${r.text}`) });
  await host.attachTo(server);
  const said: SimEventMap["scriptSay"][] = [];
  server.sim.events.on("scriptSay", (e) => said.push(e));
  let ticks = 0;
  while (ticks < 64 * seconds && matchOf(server.sim.state)?.phase !== "over") {
    server.step();
    ticks++;
  }
  host.close();
  return { server, said, ticks, reports, bag: server.sim.state.scripts!.bags[file.replace(/\.ts$/, "")]! };
}

describe("the examples play a whole bot match to a winner", () => {
  test("gun game: up the ladder, kill by kill, until one makes a kill with the knife", async () => {
    const recipe: ReplayRecipe = { mode: "dm", map: "dust-yard", bots: [8], seed: 0x6a3 };
    const { server, said, ticks, reports, bag } = await play("gun-game.ts", recipe, 60 * 10);
    expect(reports.filter((r) => r.startsWith("error"))).toEqual([]);
    expect(matchOf(server.sim.state)).toMatchObject({ phase: "over", endedBy: "script" });
    const winner = bag.data.winner as number;
    const champ = server.sim.soldier(winner)!;
    expect(said.some((e) => e.text === `${champ.name} wins the gun game!`)).toBe(true);
    // Everyone climbed; the winner from the top rung.
    const levels = Object.values(bag.soldiers).map((v) => v.level as number);
    expect(bag.soldiers[String(winner)]!.level).toBe(12);
    expect(levels.filter((l) => l > 0).length).toBeGreaterThan(4);
    expect(said.filter((e) => e.kind === "center" && e.text.startsWith("Level ")).length).toBeGreaterThan(40);
    expect(ticks).toBeLessThan(64 * 60 * 10);
    // The server's record of the match replays to every hash, the script made again from what it carries.
    const replay = server.replay()!;
    const resolve = await ScriptHost.resolver(replay.scripts!);
    expect(playReplay(replay, mapById, undefined, resolve)).toMatchObject({ ok: true, final: replay.final });
  }, 120_000);

  test("one in the chamber: three lives each, one round a kill — the last one standing wins", async () => {
    const recipe: ReplayRecipe = { mode: "dm", map: "dust-yard", bots: [6], seed: 0x0c1 };
    const { server, said, reports, bag } = await play("one-in-the-chamber.ts", recipe, 60 * 10);
    expect(reports.filter((r) => r.startsWith("error"))).toEqual([]);
    expect(matchOf(server.sim.state)).toMatchObject({ phase: "over", endedBy: "script" });
    const lives = Object.fromEntries(Object.entries(bag.soldiers).map(([id, v]) => [id, v.lives as number]));
    const standing = Object.entries(lives).filter(([, n]) => n > 0);
    expect(standing.map(([id]) => Number(id))).toEqual([bag.data.winner as number]);
    expect(Object.values(lives).every((n) => n >= 0)).toBe(true);
    expect(said.filter((e) => e.text.endsWith(" is out.")).length).toBe(5);
    // The rules it set: every round counts.
    expect([server.sim.rules.infiniteAmmo, server.sim.rules.noReloads]).toEqual([false, false]);
    const replay = server.replay()!;
    expect(playReplay(replay, mapById, undefined, await ScriptHost.resolver(replay.scripts!))).toMatchObject({ ok: true });
  }, 120_000);
});
