/**
 * The caps of a big match (sim/recipe.ts): a match holds MAX_PLAYERS (64) soldiers — one person and MAX_BOTS (63)
 * bots fill it — and a side takes every one of its bots. Each way in holds to them: the recipe (and so the page's
 * address and the setup's plan), the server's console (`bot.quota`, `bot.add`, `sv.max_players`), and the panel's and
 * console's roster (ui/roster.ts).
 */
import { describe, expect, test } from "bun:test";
import "../server/admin";
import { optionsFromQuery } from "../src/client/url-options";
import { mapById } from "../src/maps";
import { capRoster, createMatch, MAX_BOTS, MAX_BOTS_PER_TEAM, MAX_PLAYERS, roomLeft } from "../src/sim/recipe";
import { players } from "../src/sim/summons/bond";
import { addBot, isFull } from "../src/ui/roster";
import { consoleServer } from "./server-console-fixtures";

const YARD = mapById("dust-yard");

describe("the caps", () => {
  test("64 soldiers, 63 bots: a side may have them all", () => {
    expect([MAX_PLAYERS, MAX_BOTS, MAX_BOTS_PER_TEAM]).toEqual([64, 63, 63]);
  });

  test("a roster is held to 63 bots in all, the later sides giving way; whole and none below 0", () => {
    expect(capRoster([32, 31])).toEqual([32, 31]);
    expect(capRoster([63])).toEqual([63]);
    expect(capRoster([64])).toEqual([63]);
    expect(capRoster([40, 40])).toEqual([40, 23]);
    expect(capRoster([2.7, -3, Number.NaN, 99])).toEqual([2, 0, 0, 61]);
    expect(capRoster([32, 32], 64)).toEqual([32, 32]);
  });

  test("a match is made with up to 64 soldiers: the people first, then as many bots as are left room", () => {
    const full = createMatch({ mode: "tdm", map: YARD, bots: [32, 32] });
    expect([full.sim.state.soldiers.length, roomLeft(full.sim.state)]).toEqual([64, 0]);
    const over = createMatch({ mode: "tdm", map: YARD, bots: [63, 63], options: { players: [{ name: "P", team: 0 }] } });
    expect(over.sim.state.soldiers.length).toBe(64);
    expect(over.sim.state.soldiers.filter((s) => s.isBot).length).toBe(63);
    const dm = createMatch({ mode: "dm", map: YARD, bots: [63], options: { players: [{ name: "P", team: 0 }] } });
    expect(dm.sim.state.soldiers.length).toBe(64);
  });

  test("the page's address takes 63 bots in all", () => {
    const bots = (q: string): readonly number[] | undefined => optionsFromQuery(new URLSearchParams(q)).bots;
    expect(bots("bots=32v31")).toEqual([32, 31]);
    expect(bots("bots=63")).toEqual([63]);
    expect(bots("bots=99")).toEqual([63]);
    expect(bots("bots=50v50")).toEqual([50, 13]);
  });

  test("the roster's bot more is refused once the match holds 64", () => {
    const { sim } = createMatch({ mode: "tdm", map: YARD, bots: [32, 31], options: { players: [{ name: "P", team: 0 }] } });
    expect(isFull(sim)).toBe(true);
    expect(addBot(sim, 0)).toBe(-1);
    expect(sim.state.soldiers.length).toBe(64);
    const roomy = createMatch({ mode: "tdm", map: YARD, bots: [32, 30] }).sim;
    expect(addBot(roomy, 1)).toBeGreaterThanOrEqual(0);
    expect([roomy.state.soldiers.length, isFull(roomy)]).toEqual([63, false]);
  });

  test("a server's console: bot.quota and sv.max_players up to 64, refused above; bot.add stops at a full match", () => {
    const s = consoleServer({ idle: "run" });
    const count = (): number => players(s.dedicated.match.sim.state).length;
    s.run("bot_quota 64");
    expect([count(), s.dedicated.seats]).toEqual([64, [32, 32]]);
    expect(s.run("bot_add 0")[0]).toBe("error: The match holds 64 soldiers: no more.");
    expect(count()).toBe(64);
    expect(s.run("bot_quota 65")[0]).toContain("bot.quota takes 0 to 64");
    s.run("maxplayers 64");
    expect(s.dedicated.status().maxPlayers).toBe(64);
    expect(s.run("maxplayers 65")[0]).toContain("sv.max_players takes 1 to 64");
  });
});
