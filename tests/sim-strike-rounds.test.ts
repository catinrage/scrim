/**
 * Strike's round machine (sim/strike/round.ts; docs/plan M6.1): the match as it begins, the freeze, every way a
 * round ends without the bomb — a side dead, the clock —, the round's end, the next round, the half's swap, the
 * match's end and the draw; and the objective's hooks, as the bomb will call them (sim/strike/objective.ts).
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { STRIKE_OPTIONS, STRIKE_PRACTICE_OPTIONS, STRIKE_SHORT } from "../src/sim/content/strike";
import { statusAmount } from "../src/sim/damage/status";
import { PICKUP, RACK } from "../src/sim/drops";
import type { SimEventMap } from "../src/sim/events";
import { held } from "../src/sim/items/inventory";
import { Sim } from "../src/sim/sim";
import { STRIKE_SIDE } from "../src/sim/strike/map";
import { objectiveBonus, objectiveEnds, objectiveLive, objectiveOff } from "../src/sim/strike/objective";
import { STANDBY } from "../src/sim/strike/reset";
import { headcount, phaseLeft, sideOf, strikeOf, teamOn } from "../src/sim/strike/state";
import { STRIKE_END, STRIKE_MODE, STRIKE_PHASE, STRIKE_PRACTICE_MODE, STRIKE_REASON } from "../src/sim/strike/types";
import { matchOf } from "../src/sim/teams/match";
import { isFrozen, modeById, modeHasTools, modeLinks } from "../src/sim/teams/modes";
import { addAt, cmd, of, RANGE, runTicks } from "./sim-fixtures";
import { goLive, kill, playRounds, QUICK, sides, strike, STRIKE_YARD, strikeSim, ticks, until, winRound } from "./strike-fixtures";
import { onAim } from "./grid-fixtures";

const scores = (sim: Sim): number[] => sim.state.teams.map((t) => t.score);

describe("a match of Strike as it begins", () => {
  test("its knobs are the mode's, with the options over them; a match is first to 13 of 24, the short one first to 7 of 12", () => {
    const st = strike(new Sim(STRIKE_YARD, { mode: STRIKE_MODE }));
    expect(st).toMatchObject({ phase: STRIKE_PHASE.Freeze, round: 1, half: 1, phaseAt: 0, phaseEnds: 5, buyUntil: 25, scoreLimit: 13, rounds: 24, freezeTime: 5, roundTime: 115, overTime: 5, buyTime: 20 });
    expect(st).toMatchObject({ startMoney: 800, maxMoney: 16000, freeMoney: 0, buyAnywhere: 0, winner: -1, reason: "", champion: -1, endedBy: "", history: [], funds: [0, 0] });
    expect(st.objective).toEqual({ side: -1, what: "", by: -1, since: -1, until: -1 });
    expect(Object.keys(STRIKE_OPTIONS).every((k) => typeof (st as Record<string, unknown>)[k] === "number")).toBe(true);
    const short = strike(new Sim(STRIKE_YARD, { mode: STRIKE_MODE, modeOptions: STRIKE_SHORT }));
    expect([short.scoreLimit, short.rounds]).toEqual([7, 12]);
    // The rounds may be named too (overtime, later: more of them).
    expect(strike(new Sim(STRIKE_YARD, { mode: STRIKE_MODE, modeOptions: { scoreLimit: 4, rounds: 10 } })).rounds).toBe(10);
  });

  test("the mode: two sides, no sandbox tools, the dead watch their side; practice is the same game with the tools, free money and no clock", () => {
    const [game, practice] = [modeById(STRIKE_MODE), modeById(STRIKE_PRACTICE_MODE)];
    expect([game.teams, game.rules?.spectate, game.rules?.freeCamera, game.fixedWatch, practice.fixedWatch, game.tools, modeHasTools(STRIKE_MODE), modeHasTools(STRIKE_PRACTICE_MODE)]).toEqual([["raiders", "taskforce"], 1, false, true, undefined, false, false, true]);
    expect([game.rules?.infiniteAmmo, game.rules?.spawnProtection, game.bots, modeLinks(STRIKE_MODE), modeLinks(STRIKE_PRACTICE_MODE)]).toEqual([false, 0, [4, 5], true, true]);
    expect(practice.options).toEqual(STRIKE_PRACTICE_OPTIONS);
    const st = strike(new Sim(STRIKE_YARD, { mode: STRIKE_PRACTICE_MODE }));
    expect([st.freeMoney, st.buyAnywhere, st.roundTime, st.buyTime, st.buyUntil, st.freezeTime]).toEqual([1, 1, 0, 0, -1, 3]);
    // Neither is a deathmatch's match (a server that hosts one asks: it does not begin again by itself).
    expect([matchOf(new Sim(STRIKE_YARD, { mode: STRIKE_MODE }).state), strikeOf(new Sim(RANGE, { mode: "tdm" }).state)]).toEqual([null, null]);
  });

  test("the attackers are the Raiders at the map's group 0, the defenders the Task Force at group 1; the racks hand out nothing", () => {
    const sim = strikeSim();
    expect([sideOf(sim.state, 0), sideOf(sim.state, 1)]).toEqual([STRIKE_SIDE.Attackers, STRIKE_SIDE.Defenders]);
    expect([teamOn(sim.state, STRIKE_SIDE.Attackers), teamOn(sim.state, STRIKE_SIDE.Defenders)]).toEqual([0, 1]);
    expect([sim.world.all(RACK).length, sim.world.all(PICKUP).length]).toEqual([0, 0]);
    // Whoever joins gets its side's pistol and a knife, and starts with the start money.
    const a = sim.addSoldier({ name: "a", team: 0 });
    const b = sim.addSoldier({ name: "b", team: 1 });
    // (And the flashlight on everyone's shoulder, F as in every mode.)
    expect([a.items.map((i) => i.def), b.items.map((i) => i.def)]).toEqual([
      ["glock-18", "knife", "flashlight"],
      ["usp-s", "knife", "flashlight"],
    ]);
    expect([a.money, b.money, a.armour, a.helmet, a.bought]).toEqual([800, 800, 0, false, []]);
    expect([a.x, a.y, b.x]).toEqual([2.5, 2.5, 31.5]);
  });
});

describe("the freeze", () => {
  test("nobody moves or fires, hands switch and reload; it lasts its time to the tick, then the round is live and everyone is let go", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 2 });
    const [[a], [b]] = sides(sim);
    expect([statusAmount(a!, STANDBY), statusAmount(b!, STANDBY)]).toEqual([1, 1]);
    const at = a!.x;
    const pressing = () => new Map([[a!.id, cmd({ moveX: 1, buttons: BUTTON.Fire })]]);
    const frozen = runTicks(sim, ticks(2) - 1, pressing);
    expect([a!.x, a!.vx, of(frozen, "shot").length, strike(sim).phase]).toEqual([at, 0, 0, STRIKE_PHASE.Freeze]);
    const live = runTicks(sim, 1, pressing);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Live, phaseAt: 2, phaseEnds: 12 });
    expect(of(live, "strike")).toEqual([expect.objectContaining({ what: "live", round: 1, value: 10 })]);
    expect([statusAmount(a!, STANDBY), a!.x]).toEqual([0, at]);
    // The very next tick it moves; and a fresh press fires its pistol (a press held through the freeze is no press).
    const held = runTicks(sim, 3, pressing);
    expect(a!.x).toBeGreaterThan(at);
    expect(of(held, "shot").length).toBe(0);
    const pressed = runTicks(sim, 3, (i) => new Map([[a!.id, cmd({ buttons: i === 0 ? 0 : BUTTON.Fire })]]));
    expect(of(pressed, "shot").length).toBe(1);
  });

  test("standing by, a soldier still switches what it holds; the bots stand and do not think", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 2 }, { rules: { botsAi: true } });
    const me = addAt(sim, 3.5, 3.5, { team: 0 });
    // (An aim on the grid the sim holds one to — sim/command.ts —: standing still keeps it to the bit.)
    const bot = addAt(sim, 30.5, 3.5, { team: 1, isBot: true, aim: onAim(Math.PI) });
    const at = { x: bot.x, y: bot.y, aim: bot.aim };
    runTicks(sim, ticks(1.5), (i) => new Map([[me.id, cmd({ slot: i === 0 ? 2 : -1 })]]));
    expect(held(me)?.def).toBe("knife");
    expect({ x: bot.x, y: bot.y, aim: bot.aim }).toEqual(at);
  });
});

describe("how a round ends", () => {
  test("a side with nobody left alive loses it: the attackers dead, the defenders win; the defenders dead, the attackers", () => {
    for (const [winner, side] of [
      [1, STRIKE_SIDE.Defenders],
      [0, STRIKE_SIDE.Attackers],
    ] as const) {
      const sim = strikeSim();
      sides(sim, 2);
      goLive(sim);
      const log = winRound(sim, winner);
      expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner, reason: STRIKE_REASON.Eliminated, phaseEnds: sim.state.time + 1 });
      expect(scores(sim)).toEqual(winner === 0 ? [1, 0] : [0, 1]);
      expect(strike(sim).history).toEqual([{ team: winner, side, reason: STRIKE_REASON.Eliminated }]);
      expect(of(log, "strike")).toEqual([expect.objectContaining({ what: "won", round: 1, team: winner, side, note: STRIKE_REASON.Eliminated, value: 1 })]);
    }
  });

  test("one death does not end it; both sides dead at once is the defenders'; a side nobody plays is never beaten that way", () => {
    const sim = strikeSim();
    const [[a0, a1], [b0, b1]] = sides(sim, 2);
    goLive(sim);
    kill(sim, a0!, b0!);
    runTicks(sim, 5);
    expect([strike(sim).phase, headcount(sim.state.soldiers, 0)]).toEqual([STRIKE_PHASE.Live, { all: 2, alive: 1 }]);
    // Nobody comes back inside a round.
    runTicks(sim, ticks(4), () => new Map([[a0!.id, cmd({ buttons: BUTTON.Respawn })]]));
    expect(a0!.alive).toBe(false);
    for (const s of [a1!, b0!, b1!]) kill(sim, s);
    runTicks(sim, 1);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: STRIKE_REASON.Eliminated });
    // Alone on the map: the round runs to its clock, which is the defenders'.
    const alone = strikeSim();
    const me = addAt(alone, 3.5, 3.5, { team: 0 });
    goLive(alone);
    runTicks(alone, ticks(5));
    expect([strike(alone).phase, me.alive]).toEqual([STRIKE_PHASE.Live, true]);
  });

  test("the clock run out, the defenders have it — to the tick", () => {
    const sim = strikeSim({ ...QUICK, roundTime: 3 });
    sides(sim);
    goLive(sim);
    expect(phaseLeft(sim.state.time, strike(sim))).toBe(3);
    runTicks(sim, ticks(3) - 1);
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Live);
    const log = runTicks(sim, 1);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: STRIKE_REASON.Time });
    expect(of(log, "strike")).toEqual([expect.objectContaining({ what: "won", team: 1, side: STRIKE_SIDE.Defenders, note: STRIKE_REASON.Time })]);
    expect(scores(sim)).toEqual([0, 1]);
  });

  test("a round without a clock (practice) ends only by kills", () => {
    const sim = strikeSim({}, { mode: STRIKE_PRACTICE_MODE });
    sides(sim);
    goLive(sim);
    expect([strike(sim).phaseEnds, phaseLeft(sim.state.time, strike(sim))]).toEqual([-1, Number.POSITIVE_INFINITY]);
    runTicks(sim, ticks(20));
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Live);
    winRound(sim, 0);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0 });
  });
});

describe("the round's end, and the next round", () => {
  test("once it is won play goes on and nothing scores; then everyone is back at its side's spawns, alive, standing by", () => {
    const sim = strikeSim();
    const [[a0, a1], [b0, b1]] = sides(sim, 2);
    goLive(sim);
    kill(sim, b0!, a0!);
    kill(sim, b1!, a0!);
    runTicks(sim, 1);
    expect([strike(sim).phase, a0!.kills, scores(sim)]).toEqual([STRIKE_PHASE.Over, 2, [1, 0]]);
    // Play goes on: a1 walks, and a kill now counts for nobody and pays nothing.
    const money = a1!.money;
    const x = a1!.x;
    kill(sim, a0!, a1!);
    runTicks(sim, 10, () => new Map([[a1!.id, cmd({ moveX: 1 })]]));
    expect(a1!.x).toBeGreaterThan(x);
    expect([a1!.kills, a1!.money, scores(sim), a0!.alive]).toEqual([0, money, [1, 0], false]);
    const log = until(sim, STRIKE_PHASE.Freeze);
    expect(strike(sim)).toMatchObject({ round: 2, winner: -1, reason: "", phaseAt: sim.state.time });
    expect(sim.state.soldiers.map((s) => s.alive)).toEqual([true, true, true, true]);
    expect(of(log, "spawn").map((e) => e.soldierId)).toEqual([a0!.id, b0!.id, a1!.id, b1!.id]);
    expect(of(log, "strike")).toEqual([expect.objectContaining({ what: "freeze", round: 2, value: 1 })]);
    // Each at a spawn of its side (the yard's: x 2.5 west, 31.5 east), standing by.
    expect(sim.state.soldiers.map((s) => s.x)).toEqual([2.5, 31.5, 2.5, 31.5]);
    expect(new Set(sim.state.soldiers.map((s) => `${s.x},${s.y}`)).size).toBe(4);
    expect(sim.state.soldiers.map((s) => statusAmount(s, STANDBY))).toEqual([1, 1, 1, 1]);
  });
});

describe("the half, and the match's end", () => {
  test("after the half's last round the sides swap: the teams keep their people and their rounds, and change what they are", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 3 });
    const [[a], [b]] = sides(sim);
    expect(strike(sim).rounds).toBe(4);
    playRounds(sim, 1, () => 0);
    expect([strike(sim).half, sim.state.teams.map((t) => t.def)]).toEqual([1, ["raiders", "taskforce"]]);
    playRounds(sim, 1, () => 1);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Freeze, round: 3, half: 2 });
    expect(sim.state.teams.map((t) => [t.def, t.spawns, t.score])).toEqual([
      ["taskforce", 1, 1],
      ["raiders", 0, 1],
    ]);
    expect([a!.team, b!.team, sideOf(sim.state, a!.team), sideOf(sim.state, b!.team)]).toEqual([0, 1, STRIKE_SIDE.Defenders, STRIKE_SIDE.Attackers]);
    // Each starts the half at its new side's spawns, with its new side's pistol — and the attacker, alone on his side, the bomb.
    expect([a!.x, b!.x, a!.items.map((i) => i.def), b!.items.map((i) => i.def)]).toEqual([31.5, 2.5, ["usp-s", "knife", "flashlight"], ["glock-18", "knife", "flashlight", "c4"]]);
    // The clock is the defenders': the team that defends now takes a round the clock ends.
    goLive(sim);
    until(sim, STRIKE_PHASE.Over);
    expect(strike(sim)).toMatchObject({ winner: 0, reason: STRIKE_REASON.Time });
    expect(strike(sim).history.map((h) => [h.team, h.side])).toEqual([
      [0, 0],
      [1, 1],
      [0, 1],
    ]);
  });

  test("the swap is told, between the round's end and the next freeze", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 2 });
    sides(sim);
    goLive(sim);
    winRound(sim, 0);
    const log = until(sim, STRIKE_PHASE.Freeze);
    expect(of(log, "strike").map((e) => [e.what, e.round, e.value])).toEqual([
      ["swap", 2, 2],
      ["freeze", 2, 1],
    ]);
  });

  test("first to the rounds that win: the match is over, play is held, and it does not begin again by itself", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 3 });
    const [[a]] = sides(sim);
    playRounds(sim, 2, () => 0);
    expect([scores(sim), strike(sim).phase]).toEqual([[2, 0], STRIKE_PHASE.Freeze]);
    goLive(sim);
    winRound(sim, 0);
    expect([strike(sim).phase, isFrozen(sim)]).toEqual([STRIKE_PHASE.Over, false]);
    const log = until(sim, STRIKE_PHASE.End);
    expect(strike(sim)).toMatchObject({ champion: 0, endedBy: STRIKE_END.Score, phaseEnds: -1 });
    expect(of(log, "strike")).toEqual([expect.objectContaining({ what: "match", team: 0, note: STRIKE_END.Score, value: 3 })]);
    expect(of(log, "mode")).toEqual([expect.objectContaining({ mode: STRIKE_MODE, what: "end", winner: 0 })]);
    expect(isFrozen(sim)).toBe(true);
    const at = a!.x;
    runTicks(sim, ticks(30), () => new Map([[a!.id, cmd({ moveX: 1 })]]));
    expect([a!.x, strike(sim).phase, strike(sim).round, scores(sim)]).toEqual([at, STRIKE_PHASE.End, 3, [3, 0]]);
  });

  test("every round played and level: a draw", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 3 });
    sides(sim);
    // Round by round: 0, 1, then (swapped) 0, 1 — two each of four.
    playRounds(sim, 4, (round) => (round % 2 === 1 ? 0 : 1));
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.End, champion: -1, endedBy: STRIKE_END.Rounds, round: 4 });
    expect(scores(sim)).toEqual([2, 2]);
    // Every round played with one side ahead: that side has it.
    const other = strikeSim({ ...QUICK, scoreLimit: 3, rounds: 3 });
    sides(other);
    playRounds(other, 3, (round) => (round === 2 ? 1 : 0));
    expect(strike(other)).toMatchObject({ phase: STRIKE_PHASE.End, champion: 0, endedBy: STRIKE_END.Rounds });
  });

  test("a restart in the second half begins the match again with the Raiders attacking", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 2 });
    sides(sim);
    playRounds(sim, 1, () => 0);
    expect(sim.state.teams.map((t) => t.def)).toEqual(["taskforce", "raiders"]);
    sim.reset();
    expect(sim.state.teams.map((t) => [t.def, t.spawns, t.score])).toEqual([
      ["raiders", 0, 0],
      ["taskforce", 1, 0],
    ]);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Freeze, round: 1, half: 1, history: [] });
    expect(sim.state.soldiers.map((s) => [s.team, s.money, s.items[0]!.def])).toEqual([
      [0, 800, "glock-18"],
      [1, 800, "usp-s"],
    ]);
  });
});

describe("the objective's word", () => {
  test("live for a side: the clock no longer ends the round, nor do that side's deaths; the other side dead, it is won", () => {
    const sim = strikeSim({ ...QUICK, roundTime: 2 });
    const [[a], [b]] = sides(sim);
    // Outside a live round it says nothing.
    expect(objectiveLive(sim, STRIKE_SIDE.Attackers, "planted", a!.id, 40)).toBe(false);
    goLive(sim);
    expect(objectiveLive(sim, STRIKE_SIDE.Attackers, "planted", a!.id, 40)).toBe(true);
    expect(strike(sim).objective).toEqual({ side: STRIKE_SIDE.Attackers, what: "planted", by: a!.id, since: sim.state.time, until: sim.state.time + 40 });
    runTicks(sim, ticks(4));
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Live);
    // The attackers all dead: the round goes on (the objective fights on for them).
    kill(sim, a!, b!);
    runTicks(sim, ticks(1));
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Live);
    kill(sim, b!);
    runTicks(sim, 1);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0, reason: STRIKE_REASON.Eliminated });
  });

  test("it ends the round for a side with its own reason, and the round's pay is the objective's; off again, the clock is back", () => {
    const sim = strikeSim({ ...QUICK, roundTime: 2 });
    const [[a], [b]] = sides(sim);
    goLive(sim);
    // (Said between two ticks here: heard at once.)
    const told: SimEventMap["strike"][] = [];
    sim.events.on("strike", (e) => void told.push(e));
    objectiveLive(sim, STRIKE_SIDE.Attackers, "planted", a!.id);
    expect(told).toEqual([expect.objectContaining({ what: "objective", team: 0, side: STRIKE_SIDE.Attackers, by: a!.id, note: "planted" })]);
    expect(objectiveEnds(sim, STRIKE_SIDE.Defenders, "defused", b!.id)).toBe(true);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: "defused" });
    expect(told[1]).toMatchObject({ what: "won", team: 1, side: STRIKE_SIDE.Defenders, by: b!.id, note: "defused" });
    // 800 to start; the winners an objective's 3,500, the losers the ladder's second rung.
    expect([a!.money, b!.money]).toEqual([800 + 1900, 800 + 3500]);
    // Once the round is won an objective has no more to say; a bonus nobody named pays nothing.
    expect([objectiveEnds(sim, STRIKE_SIDE.Attackers, "exploded"), objectiveLive(sim, 0, "planted"), objectiveBonus(sim, a!.id, "test-no-such")]).toEqual([false, false, 0]);
    // The next round's slate is clean; live and then off again, the round ends by its clock.
    until(sim, STRIKE_PHASE.Freeze);
    expect(strike(sim).objective.side).toBe(-1);
    goLive(sim);
    objectiveLive(sim, STRIKE_SIDE.Attackers, "planted");
    runTicks(sim, ticks(3));
    expect([strike(sim).phase, objectiveOff(sim)]).toEqual([STRIKE_PHASE.Live, true]);
    runTicks(sim, 1);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: STRIKE_REASON.Time });
  });
});

describe("people come and go", () => {
  test("the mode's data: a bot keeps the place of one who is away and has it for good; a late comer watches with its side until a freeze", () => {
    for (const id of [STRIKE_MODE, STRIKE_PRACTICE_MODE]) {
      const mode = modeById(id);
      // Competitive Strike restricts watchers to their side (FoW protection); Practice allows unrestricted spectating.
      expect([id, mode.away, mode.gone, mode.late, mode.watchers]).toEqual([id, "bot", "bot", "watches", id === STRIKE_MODE ? "side" : "all"]);
    }
    const sim = strikeSim();
    sides(sim);
    const joinable = (): boolean => modeById(STRIKE_MODE).joinable!(sim, strike(sim));
    expect([strike(sim).phase, joinable()]).toEqual([STRIKE_PHASE.Freeze, true]);
    goLive(sim);
    expect(joinable()).toBe(false);
    winRound(sim, 0);
    expect([strike(sim).phase, joinable()]).toEqual([STRIKE_PHASE.Over, false]);
    until(sim, STRIKE_PHASE.Freeze);
    expect(joinable()).toBe(true);
  });

  test("a player away in a freeze: the bot that has its body buys with the bots, and hands it back with what it bought", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 3 }, { rules: { botsAi: true } });
    const [[a], [b]] = sides(sim);
    a!.money = 5000;
    expect(sim.dispatch({ type: "away", id: a!.id })).toBe(true);
    expect([a!.isBot, a!.away]).toEqual([true, true]);
    runTicks(sim, ticks(2));
    // Full-buy rule with $5,000: kevlar + helmet ($1,000), AK-47 ($2,700), and utility (smoke, flash, HE = $800). (The bomb is his: the one attacker.)
    expect([a!.items.map((it) => it.def), a!.armour, a!.helmet, a!.money]).toEqual([["ak47", "glock-18", "knife", "smoke", "flash", "he", "flashlight", "c4"], 100, true, 500]);
    // It stood through the freeze, as every bot does; the one who never left bought nothing.
    expect([a!.x, a!.y, b!.bought]).toEqual([3.5, 2.5, []]);
    expect(sim.dispatch({ type: "back", id: a!.id })).toBe(true);
    expect([a!.isBot, a!.away, a!.money, a!.bought.map((p) => p.buy)]).toEqual([false, undefined, 500, ["kevlar-helmet", "ak47", "smoke", "flash", "he"]]);
    // Its own again: it may give the rifle back while buying lasts.
    expect(sim.dispatch({ type: "refund", id: a!.id, item: "ak47" })).toBe("");
    expect(a!.money).toBe(3200);
  });

  test("gone for good in a round: its body is a bot's, and the round is still judged by who lives", () => {
    const sim = strikeSim(QUICK, { rules: { botsAi: true, botsFire: false } });
    const [[a], [b]] = sides(sim);
    goLive(sim);
    expect(sim.dispatch({ type: "quit", id: a!.id, as: "Hawk" })).toBe(true);
    expect([a!.isBot, a!.name, headcount(sim.state.soldiers, 0)]).toEqual([true, "Hawk", { all: 1, alive: 1 }]);
    kill(sim, a!, b!);
    runTicks(sim, 1);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: STRIKE_REASON.Eliminated });
  });
});
