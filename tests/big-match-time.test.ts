/**
 * No time limit for Team Deathmatch and Deathmatch (sim/teams/match.ts: a limit of 0 is none): the match then ends by
 * its score limit alone — or never, with that off too. Said as 0 or as none ("none", "off", "inf", "∞") everywhere a
 * limit is set — the setup's and Host's Rules rows, the server's --minutes/--limit, the console's mp.timelimit
 * (as CS2's mp_timelimit 0), the page's ?minutes= — and shown as ∞ where the clock stands.
 */
import { describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import "../server/admin";
import { dmHud, tdmHud } from "../src/client/looks/mode-hud-match";
import { optionsFromQuery } from "../src/client/url-options";
import { mapById } from "../src/maps";
import { formatRule, parseRule, ruleById, stepRule } from "../src/sim/match-rules";
import { createMatch } from "../src/sim/recipe";
import { matchOf, timeLeft } from "../src/sim/teams/match";
import { TICK_RATE } from "../src/sim/types";
import { barHtml } from "../src/ui/mode-hud";
import { consoleServer } from "./server-console-fixtures";

const YARD = mapById("dust-yard");

describe("no time limit", () => {
  for (const mode of ["tdm", "dm"] as const) {
    test(`${mode}: no clock and no score limit — past the mode's own ten minutes, with kills scored, the match never ends`, () => {
      // (Bots standing still, kills written as the match counts them: the clock is what is under test, cheaply.)
      const { sim } = createMatch({ mode, map: YARD, bots: mode === "dm" ? [2] : [1, 1], seed: 9, options: { modeOptions: { timeLimit: 0, scoreLimit: 0 }, rules: { botsAi: false } } });
      let ended = 0;
      sim.events.on("mode", (e) => void (e.what === "end" && ended++));
      const none = new Map();
      for (let t = 0; t < 11 * 60 * TICK_RATE; t++) {
        if (t % (30 * TICK_RATE) === 0) {
          sim.state.soldiers[0]!.kills += 5;
          sim.state.teams[0]!.score += 5;
        }
        sim.step(none);
      }
      const st = matchOf(sim.state)!;
      expect([ended, st.phase, st.endedBy, timeLeft(sim.state.time, st)]).toEqual([0, "play", "", Number.POSITIVE_INFINITY]);
      expect(sim.state.soldiers[0]!.kills).toBeGreaterThan(100);
    }, 60_000);
  }

  test("with a score limit and no clock, the score still ends it", () => {
    const { sim } = createMatch({ mode: "dm", map: YARD, bots: [6], seed: 9, options: { modeOptions: { timeLimit: 0, scoreLimit: 2 } } });
    const none = new Map();
    for (let t = 0; t < 10 * 60 * TICK_RATE && matchOf(sim.state)!.phase === "play"; t++) sim.step(none);
    expect([matchOf(sim.state)!.phase, matchOf(sim.state)!.endedBy]).toEqual(["over", "score"]);
  });

  test("the HUD's clock is ∞, never a countdown; the goal says there is none", () => {
    for (const [mode, hud] of [["tdm", tdmHud], ["dm", dmHud]] as const) {
      const { sim, players } = createMatch({ mode, map: YARD, bots: mode === "dm" ? [2] : [1, 1], options: { modeOptions: { timeLimit: 0, scoreLimit: 0 }, players: [{ name: "P", team: 0 }] } });
      const m = hud(sim.state, players[0]!)!;
      expect([m.clock, m.goal]).toEqual([{ seconds: Number.POSITIVE_INFINITY, urgent: false }, "No limit"]);
      const html = barHtml(m);
      expect(html).toContain('<span class="mode-clock mode-clock--endless" title="No time limit" aria-label="No time limit">∞</span>');
      expect(html).not.toContain("NaN");
    }
  });

  test("a rule's none: 0, or the word for it — the Rules rows step down to it and print it", () => {
    const time = ruleById("timeLimit")!;
    const score = ruleById("scoreLimit")!;
    for (const word of ["0", "none", "off", "inf", "∞", "No limit", " NONE "]) expect(parseRule(time, word)).toBe(0);
    for (const word of ["0", "none", "off"]) expect(parseRule(score, word)).toBe(0);
    expect(parseRule(time, "never")).toBeUndefined();
    expect([formatRule(time, 0), formatRule(score, 0)]).toEqual(["No limit", "None"]);
    expect(stepRule(time, 1, -1)).toBe(0);
  });

  test("the server's --minutes and --limit take none; the page's ?minutes= and ?limit= too", () => {
    const made = configOf({ mode: "tdm", minutes: "none", limit: "off" });
    expect([made.errors, made.config.modeOptions]).toEqual([[], { scoreLimit: 0, timeLimit: 0 }]);
    expect(configOf({ mode: "dm", minutes: 0 }).config.modeOptions).toEqual({ timeLimit: 0 });
    expect(configOf({ mode: "dm", minutes: "soon" }).errors).toEqual(['minutes: "soon" is not a number of minutes (0: no time limit)']);
    expect(optionsFromQuery(new URLSearchParams("mode=tdm&minutes=none&limit=0")).modeOptions).toEqual({ scoreLimit: 0, timeLimit: 0 });
  });

  test("the console: mp.timelimit 0 (CS2's mp_timelimit 0) or none takes the clock away at once", () => {
    const s = consoleServer();
    const sim = s.dedicated.match.sim;
    expect(s.run("mp_timelimit 0")[0]).toContain("No limit");
    expect([sim.modeOptions.timeLimit, matchOf(sim.state)!.timeLimit]).toEqual([0, 0]);
    s.run("mp_timelimit 3");
    expect(sim.modeOptions.timeLimit).toBe(180);
    s.run("mp.time_limit none");
    expect(matchOf(sim.state)!.timeLimit).toBe(0);
    s.run("mp_fraglimit none");
    expect(matchOf(sim.state)!.scoreLimit).toBe(0);
  });
});
