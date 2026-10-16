/**
 * A match of Strike as `bun run server --mode=strike --map=dust-strike --bots=5v5` plays it, through the server: ten
 * seats on Dust Strike, the bots thinking and fighting, two players on real sockets taking two of the seats — one a
 * side, each running about and firing as someone restless would. Rounds of it are played — the bots carry, plant and
 * defuse the bomb — and at every tick: the match is sound (sim/strike/invariants.ts), each replica is its seat's share,
 * nothing of a bot's mind or another's purse is in it.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { wander } from "../tools/net-client";
import { endAll, heard, joined, same, strikeIn, strikeServer, ticks, type Players } from "./net-strike-fixtures";

afterEach(endAll);

describe("a match of Strike on Dust Strike, through the server", () => {
  test("the bots play the bomb round after round, the half and a whole match, while two players run about: sound at every tick, every replica its seat's share, no secret in it", async () => {
    // (Seed re-chosen when the suppressed guns came bare, 2026-10-16: a whole match must be won in the four minutes.)
    const s = strikeServer({ map: "dust-strike", bots: "5v5", maxPlayers: 10, rules: {}, seed: 24, modeOptions: { freezeTime: 2, roundTime: 50, overTime: 1, buyTime: 10, scoreLimit: 3 } });
    const sim = s.dedicated.match.sim;
    const ada = await joined(s, "Ada", 0);
    const bo = await joined(s, "Bo", 1);
    const players: Players = [
      [ada, wander(1)],
      [bo, wander(2)],
    ];
    const bombs = heard<{ what: string }>(bo, "bomb");
    const news = heard<{ what: string }>(ada, "strike");
    const problems: string[] = [];
    let checked = 0;
    await ticks(s, players, Math.round(240 * 64), () => {
      for (const p of strikeProblems(sim.state)) problems.push(`tick ${sim.state.tick}: ${p}`);
      if (sim.state.tick % 16 !== 0) return;
      checked++;
      for (const c of [ada, bo]) {
        if (!same(s, c)) problems.push(`tick ${sim.state.tick}: ${c.name}'s replica is not its share`);
        const st = c.sim.state;
        if (st.soldiers.some((o) => o.bot !== null)) problems.push(`tick ${st.tick}: a bot's mind in ${c.name}'s replica`);
        if (st.soldiers.some((o) => o.id !== c.you && o.money !== 0)) problems.push(`tick ${st.tick}: another's purse in ${c.name}'s replica`);
      }
    });
    expect(problems.slice(0, 5)).toEqual([]);
    expect(checked).toBeGreaterThan(500);
    // Rounds were played, the bomb with them, the sides swapped at the half, and a match was won and begun again.
    const said = news.map((n) => n.e.what);
    expect([said.includes("swap"), said.includes("match"), said.filter((w) => w === "won").length >= 3]).toEqual([true, true, true]);
    expect(bombs.some((b) => b.e.what === "planted")).toBe(true);
    expect(strikeIn(bo.sim).history).toEqual(strikeIn(sim).history);
    expect(s.log.some((l) => l.includes("starts over"))).toBe(true);
    expect(Object.values(STRIKE_PHASE) as string[]).toContain(strikeIn(sim).phase);
  }, 300_000);
});
