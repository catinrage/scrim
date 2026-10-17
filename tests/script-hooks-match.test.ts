/**
 * The hook points of the match's course, the shop, what is heard and where soldiers stand (M10 SC2; sim/hooks/
 * match.ts, economy.ts, sound.ts, zones.ts, step.ts), and a script ending and starting Strike's rounds
 * (sim/strike/round-control.ts).
 */
import { describe, expect, test } from "bun:test";
import { BUY_REFUSED } from "../src/sim/hooks/economy";
import { makeNoise } from "../src/sim/noise";
import { Sim } from "../src/sim/sim";
import { buy } from "../src/sim/strike/buy";
import { finishRound, nextRound, startRound } from "../src/sim/strike/round-control";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { matchOf } from "../src/sim/teams/match";
import { applyDamage } from "../src/sim/damage/damage";
import { blow } from "./damage-fixtures";
import { addAt, cmd, of, RANGE, rangeSim, runTicks } from "./sim-fixtures";
import { goLive, sides, SPOT, strike, strikeSim, ticks, until, winRound } from "./strike-fixtures";

describe("Strike's rounds", () => {
  test("a hook holds the freeze, then lets it go; gives a round to the side that lost it", () => {
    const sim = strikeSim();
    sides(sim);
    let hold = true;
    const seen: string[] = [];
    sim.hooks.roundPhase.add((_c, p) => (seen.push(`${p.from}>${p.to}`), p.to === STRIKE_PHASE.Live && hold ? null : p.to === STRIKE_PHASE.Over ? { winner: 1 - p.winner, reason: "scripted" } : undefined));
    runTicks(sim, ticks(3));
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Freeze);
    hold = false;
    goLive(sim);
    winRound(sim, 0);
    expect([strike(sim).winner, strike(sim).reason, sim.state.teams.map((t) => t.score)]).toEqual([1, "scripted", [0, 1]]);
    expect(seen.filter((s, i) => seen.indexOf(s) === i)).toEqual(["freeze>live", "live>over"]);
  });

  test("a script starts a round, ends it for a side, and moves on to the next — the hooks hear it all", () => {
    const sim = strikeSim();
    sides(sim);
    const seen: string[] = [];
    sim.hooks.roundPhase.add((_c, p) => void seen.push(`${p.from}>${p.to}`));
    expect([startRound(sim), strike(sim).phase]).toEqual([true, STRIKE_PHASE.Live]);
    expect(startRound(sim)).toBe(false);
    expect([finishRound(sim, 1, "vip escaped"), strike(sim).reason]).toEqual([true, "vip escaped"]);
    expect([nextRound(sim), strike(sim).phase, strike(sim).round]).toEqual([true, STRIKE_PHASE.Freeze, 2]);
    expect(seen).toEqual(["freeze>live", "live>over", "over>freeze"]);
    // Not Strike's match: nothing to move on.
    expect(startRound(rangeSim())).toBe(false);
  });

  test("the match's end cancelled: play goes on with another round; then its winner changed", () => {
    const sim = strikeSim({ freezeTime: 1, roundTime: 10, overTime: 1, buyTime: 2, scoreLimit: 1, rounds: 2 });
    sides(sim);
    let ends = 0;
    sim.hooks.matchEnd.add(() => (++ends === 1 ? null : { winner: 1 }));
    goLive(sim);
    winRound(sim, 0);
    until(sim, STRIKE_PHASE.Freeze);
    expect([strike(sim).round, ends]).toEqual([2, 1]);
    goLive(sim);
    winRound(sim, 0);
    until(sim, STRIKE_PHASE.End);
    expect([strike(sim).champion, ends]).toEqual([1, 2]);
  });

  test("a deathmatch's end at its score limit: cancelled each tick it is asked, then let be", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1 }, rules: { botsAi: false } });
    const a = addAt(sim, 5.5, 4.5, { team: 0 });
    const b = addAt(sim, 9.5, 4.5, { team: 1 });
    let asked = 0;
    sim.hooks.matchEnd.add(() => (++asked < 5 ? null : undefined));
    applyDamage(sim, b.id, blow({ damage: 500, attackerId: a.id }));
    runTicks(sim, 10);
    expect([asked, matchOf(sim.state)!.winner]).toEqual([5, 0]);
  });
});

describe("the shop", () => {
  test("a hook makes a gun free, refuses another in its own words, cancels a third", () => {
    const sim = strikeSim();
    const [[a]] = sides(sim);
    a!.money = 800;
    sim.hooks.buy.add((_c, p) => (p.buy === "awp" ? { price: 0 } : p.buy === "deagle" ? { refusal: "pistols only" } : p.buy === "he" ? null : undefined));
    const st = strike(sim);
    expect([buy(sim, st, a!, "awp"), a!.money]).toEqual(["", 800]);
    expect(buy(sim, st, a!, "deagle")).toBe("pistols only");
    expect(buy(sim, st, a!, "he")).toBe(BUY_REFUSED);
    expect([buy(sim, st, a!, "flash"), a!.money]).toEqual(["", 600]);
  });
});

describe("what is heard", () => {
  test("footsteps made silent (no step at all), or quiet; a noise carried further, or not made", () => {
    const sim = rangeSim();
    const a = addAt(sim, 5.5, 4.5, { team: 0 });
    const run = (): number => of(runTicks(sim, 64, () => new Map([[a.id, cmd({ moveX: sim.state.tick % 128 < 64 ? 1 : -1 })]])), "step").length;
    expect(run()).toBeGreaterThan(0);
    const off = sim.hooks.footstep.add(() => null);
    expect(run()).toBe(0);
    off();
    sim.hooks.footstep.add(() => ({ loud: false }));
    expect(of(runTicks(sim, 64, () => new Map([[a.id, cmd({ moveX: 1 })]])), "step").every((e) => e.loud === false)).toBe(true);
    sim.hooks.noise.add((_c, p) => (p.source === "quiet" ? null : { reach: p.reach * 2, loud: 5 }));
    sim.log.length = 0;
    makeNoise(sim, { x: 1, y: 1, reach: 3, by: -1, source: "bell" });
    makeNoise(sim, { x: 1, y: 1, reach: 3, by: -1, source: "quiet" });
    expect(sim.log.map((e) => [e.type, (e as { reach: number }).reach, (e as { loud?: number }).loud])).toEqual([["noise", 6, 1]]);
  });
});

describe("zones and the step's ends", () => {
  test("entering and leaving the map's regions and a script's zone, told as the tick ends; pre and post step each tick", () => {
    const sim = strikeSim();
    const [[a]] = sides(sim);
    sim.state.scripts = { bags: {}, events: [], inside: {}, zones: [{ id: "pit", x: 24.5, y: 5.5, r: 1, w: 0, h: 0, angle: 0 }] };
    const told: string[] = [];
    sim.hooks.zoneEnter.add((_c, p) => void (p.soldierId === a!.id && told.push(`+${p.zone}`)));
    sim.hooks.zoneLeave.add((_c, p) => void (p.soldierId === a!.id && told.push(`-${p.zone}`)));
    let pre = 0;
    let post = 0;
    sim.hooks.preStep.add((c, p) => void (pre++, expect(p.tick).toBe(c.state.tick)));
    sim.hooks.postStep.add(() => void post++);
    runTicks(sim, 1);
    expect(told).toEqual(["+buy-zone:0"]);
    sim.dispatch({ type: "teleport", id: a!.id, x: SPOT.site.x, y: SPOT.site.y });
    runTicks(sim, 1);
    expect(told).toEqual(["+buy-zone:0", "-buy-zone:0", "+site:A", "+script:pit"]);
    expect(sim.state.scripts.inside[String(a!.id)]).toEqual(["site:A", "script:pit"]);
    sim.dispatch({ type: "removeSoldier", id: a!.id });
    runTicks(sim, 1);
    expect(told.slice(4)).toEqual(["-site:A", "-script:pit"]);
    expect([pre, post]).toEqual([3, 3]);
  });
});
