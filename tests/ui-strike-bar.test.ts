/**
 * What the mode's bar says of a match of Strike (client/looks/mode-hud-strike.ts, the generic model of
 * client/looks/mode-huds.ts): the round and its phase in the caption, a tile a team — its rounds, the side it plays,
 * who of it lives —, the phase's clock, an objective's own word and clock, the sides after the swap, and the banner
 * at the match's end.
 */
import { describe, expect, test } from "bun:test";
import { phaseLine, reasonWords, ROUND_URGENT, sideWord, strikeHud } from "../src/client/looks/mode-hud-strike";
import { MODE_HUDS, modeHudOf } from "../src/client/looks/mode-huds";
import { teamCss } from "../src/client/looks/team-looks";
import { Sim } from "../src/sim/sim";
import { objectiveEnds, objectiveLive } from "../src/sim/strike/objective";
import { STRIKE_MODE, STRIKE_PHASE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { barHtml } from "../src/ui/mode-hud";
import { runTicks } from "./sim-fixtures";
import { goLive, kill, QUICK, sides, strike, STRIKE_YARD, strikeSim, ticks, until, winRound } from "./strike-fixtures";

describe("Strike's bar", () => {
  test("both modes of the game have it; the caption names the practice", () => {
    expect([MODE_HUDS[STRIKE_MODE]!.model, MODE_HUDS[STRIKE_PRACTICE_MODE]!.model]).toEqual([strikeHud, strikeHud]);
    expect([modeHudOf(STRIKE_MODE).map, modeHudOf(STRIKE_MODE).bots]).toEqual(["dust-strike", [4, 5]]);
    const sim = strikeSim();
    const [[a]] = sides(sim);
    expect(strikeHud(sim.state, a!.id)!.title).toBe("Strike");
    const practice = new Sim(STRIKE_YARD, { seed: 5, mode: STRIKE_PRACTICE_MODE, rules: { botsAi: false } });
    const [[p]] = sides(practice);
    expect(strikeHud(practice.state, p!.id)!.title).toBe("Strike · Practice");
    // Another mode's match: nothing.
    expect(strikeHud(new Sim(STRIKE_YARD, { mode: "tdm" }).state, 0)).toBeNull();
    expect([sideWord(0), sideWord(1), sideWord(-1)]).toEqual(["Attack", "Defend", ""]);
    expect([reasonWords("eliminated"), reasonWords("time"), reasonWords("the bomb went off")]).toEqual(["the other side is down", "time ran out", "the bomb went off"]);
    // The bomb's own words (sim/strike/bomb.ts) are put in the HUD's.
    expect([reasonWords("exploded"), reasonWords("defused")]).toEqual(["the bomb went off", "the bomb was defused"]);
  });

  test("a tile a team — rounds won, its side, who of it is alive — with the phase's clock between them and the round in the caption", () => {
    const sim = strikeSim({ ...QUICK, roundTime: 30 });
    const [[a0, a1], [b0, b1]] = sides(sim, 2);
    let m = strikeHud(sim.state, a0!.id)!;
    expect([m.goal, m.clock, m.banner, m.board]).toEqual(["Round 1 · Buy", { seconds: 1, urgent: false }, null, []]);
    expect(m.scores).toEqual([
      { label: "Raiders", value: 0, color: teamCss(sim.state, 0), mine: true, lead: false, rank: 1, note: "Attack · 2 of 2" },
      { label: "Task Force", value: 0, color: teamCss(sim.state, 1), mine: false, lead: false, rank: 1, note: "Defend · 2 of 2" },
    ]);
    goLive(sim);
    kill(sim, b1!, a0!);
    runTicks(sim, ticks(1));
    m = strikeHud(sim.state, b0!.id)!;
    expect([m.goal, m.scores.map((s) => [s.note, s.mine])]).toEqual(["Round 1 · First to 13", [["Attack · 2 of 2", false], ["Defend · 1 of 2", true]]]);
    expect(m.clock!.urgent).toBe(false);
    expect(Math.ceil(m.clock!.seconds)).toBe(29);
    // The last seconds are urgent.
    runTicks(sim, ticks(29 - ROUND_URGENT + 0.5));
    expect(strikeHud(sim.state, a0!.id)!.clock).toMatchObject({ urgent: true });
    // Won: the winner and why, the clock of the round's end; the tile leads.
    winRound(sim, 0);
    m = strikeHud(sim.state, a1!.id)!;
    expect(m.goal).toBe("Round 1 · Raiders take it · the other side is down");
    expect(m.scores.map((s) => [s.value, s.lead, s.rank, s.note])).toEqual([[1, true, 1, "Attack · 2 of 2"], [0, false, 2, "Defend · 0 of 2"]]);
    expect(m.clock).toEqual({ seconds: 1, urgent: false });
    // The bar prints it: the side and the count beside the team's name.
    expect(barHtml(m)).toContain('<span class="mode-tile-note">Attack · 2 of 2</span>');
    until(sim, STRIKE_PHASE.Freeze);
    expect(strikeHud(sim.state, a0!.id)!.goal).toBe("Round 2 · Buy");
  });

  test("the round by the clock, an objective's own word and clock, and the half's first round saying the sides swapped", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 2, roundTime: 2 });
    const [[a], [b]] = sides(sim);
    goLive(sim);
    // An objective is live for the attackers (the bomb's word, as it will give it), with its own clock.
    objectiveLive(sim, 0, "Bomb planted", a!.id, 40);
    let m = strikeHud(sim.state, a!.id)!;
    expect([m.goal, m.clock]).toEqual(["Round 1 · Bomb planted", { seconds: 40, urgent: true }]);
    expect(phaseLine(sim.state, strike(sim))).toBe("Round 1 · Bomb planted");
    // It ends the round in its own words.
    objectiveEnds(sim, 0, "the bomb went off", a!.id);
    m = strikeHud(sim.state, b!.id)!;
    expect(m.goal).toBe("Round 1 · Raiders take it · the bomb went off");
    // The last round of the half (first to 2: two rounds), then the swap: the next freeze says so. A side is its name
    // and its colours — whoever attacks is the Raiders —, so the player's team is the Task Force now, its round with it.
    until(sim, STRIKE_PHASE.Freeze);
    expect(strike(sim).half).toBe(2);
    m = strikeHud(sim.state, a!.id)!;
    expect(m.goal).toBe("Round 2 · Sides swapped · Buy");
    expect(m.scores.map((s) => [s.label, s.value, s.note, s.mine])).toEqual([["Task Force", 1, "Defend · 1 of 1", true], ["Raiders", 0, "Attack · 1 of 1", false]]);
    // The clock beats the attackers: the round is the defenders', and the match.
    goLive(sim);
    until(sim, STRIKE_PHASE.Over);
    expect(strikeHud(sim.state, a!.id)!.goal).toBe("Round 2 · Task Force take it · time ran out");
  });

  test("the match's end: the winner in its colour, the score and how it ended, the podium by kills; a draw says so", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 2 });
    const [[a0, a1], [b0]] = sides(sim, 2);
    b0!.name = "Viper";
    for (let round = 0; round < 2 && strike(sim).phase !== STRIKE_PHASE.End; round++) {
      goLive(sim);
      winRound(sim, 0);
      until(sim, round === 0 ? STRIKE_PHASE.Freeze : STRIKE_PHASE.End);
    }
    const m = strikeHud(sim.state, a1!.id)!;
    expect([m.goal, m.clock]).toEqual(["First to 2", null]);
    // (The winners began as the Raiders; since the half they defend, and are named for it.)
    expect(m.banner).toMatchObject({ eyebrow: "Match over", title: "Task Force win", color: teamCss(sim.state, 0), outcome: "win", detail: "2 – 0 · first to 2", next: null, look: "kit" });
    // a0 took both rounds alone (two kills each); then whoever died least.
    expect(a0!.kills).toBe(4);
    expect(m.banner!.podium!.map((p) => [p.label, p.value, p.rank, p.mine])).toEqual([["a0", 4, 1, false], ["You", 0, 2, true], ["Viper", 0, 2, false]]);
    expect(strikeHud(sim.state, b0!.id)!.banner).toMatchObject({ outcome: "loss", title: "Task Force win" });
    // All the rounds played, level: a draw.
    const level = strikeSim({ ...QUICK, scoreLimit: 2, roundTime: 0.5, freezeTime: 0.25, overTime: 0.25 });
    const [[x]] = sides(level);
    until(level, STRIKE_PHASE.End, 30);
    expect(strikeHud(level.state, x!.id)!.banner).toMatchObject({ title: "Draw", color: null, outcome: "draw", detail: "1 – 1 · all 2 rounds played" });
  });
});
