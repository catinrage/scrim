/**
 * Beacon's rules (sim/beacon/): the light's clock — a lantern on every spot, the first announced and lit after the
 * gap, the next announced ten seconds before the move, out, three seconds dark, lit on another, never the same twice
 * running —; the ring — a point a second held alone, two with three or more there, nothing contested, empty or dark —;
 * and the match — won at the limit, at time, in sudden death, drawn when sudden death runs out level; the next match.
 */
import { describe, expect, test } from "bun:test";
import { BEACON_OPTIONS } from "../src/sim/content/beacon";
import { MATCH } from "../src/sim/teams/match";
import { BEACON_END, LANTERN, RING } from "../src/sim/beacon/types";
import { beaconProblems } from "../src/sim/beacon/invariants";
import { of, runTicks } from "./sim-fixtures";
import { beacon, beaconSim, kill, lanternsOf, litSpot, play, put, sides, ticks, untilLit } from "./beacon-fixtures";

describe("the light's clock", () => {
  test("a dark lantern on every spot; the first spot announced at once and lit after the gap", () => {
    const sim = beaconSim();
    const st = beacon(sim);
    expect(lanternsOf(sim).map((e) => e.spot)).toEqual([0, 1, 2, 3, 4]);
    expect(st.spot).toBe(-1);
    expect(st.next).toBeGreaterThanOrEqual(0);
    expect(st.nextAt).toBe(BEACON_OPTIONS.gap);
    expect(lanternsOf(sim).filter((e) => e.state === LANTERN.Next).map((e) => e.spot)).toEqual([st.next]);
    const next = st.next;
    const log = untilLit(sim);
    expect(sim.state.time).toBe(BEACON_OPTIONS.gap);
    expect(st.spot).toBe(next);
    expect([st.litAt, st.movesAt, st.lights]).toEqual([BEACON_OPTIONS.gap, BEACON_OPTIONS.gap + BEACON_OPTIONS.moveEvery, 1]);
    expect(of(log, "beacon").map((e) => e.what)).toEqual(["lit"]);
    expect(lanternsOf(sim).filter((e) => e.state === LANTERN.Lit).map((e) => e.spot)).toEqual([next]);
  });

  test("the move: announced ten seconds before, out on the minute, three seconds dark, lit on the one announced", () => {
    const sim = beaconSim();
    untilLit(sim);
    const st = beacon(sim);
    const first = st.spot;
    const log = play(sim, BEACON_OPTIONS.moveEvery - BEACON_OPTIONS.warn - 1);
    expect(st.next).toBe(-1);
    log.push(...play(sim, 1 + 1 / 64));
    expect(st.next).toBeGreaterThanOrEqual(0);
    expect(st.next).not.toBe(first);
    const warn = of(log, "beacon").filter((e) => e.what === "warn");
    expect(warn).toHaveLength(1);
    expect(Math.abs(warn[0]!.at / 64 - (st.movesAt - BEACON_OPTIONS.warn))).toBeLessThanOrEqual(1 / 64);
    expect(warn[0]!.next).toBe(st.next);
    const next = st.next;
    // Out on the minute: dark, nobody scores; the next lights three seconds later.
    play(sim, st.movesAt - sim.state.time);
    expect([st.spot, st.ring, st.last, st.nextAt]).toEqual([-1, RING.Dark, first, sim.state.time + BEACON_OPTIONS.gap]);
    expect(lanternsOf(sim).filter((e) => e.state === LANTERN.Lit)).toHaveLength(0);
    play(sim, BEACON_OPTIONS.gap);
    expect(st.spot).toBe(next);
    expect(st.lights).toBe(2);
  });

  test("never the same spot twice running, and every spot gets its turn", () => {
    const sim = beaconSim({ moveEvery: 2, warn: 1, gap: 0.5, timeLimit: 0, scoreLimit: 0 });
    untilLit(sim);
    const seen = new Set<number>();
    let last = beacon(sim).spot;
    for (let i = 0; i < 120; i++) {
      play(sim, 2.5);
      const st = beacon(sim);
      if (st.spot < 0) continue;
      if (st.spot !== last) expect(st.last).toBe(last);
      expect(st.spot).not.toBe(st.last);
      seen.add(st.spot);
      last = st.spot;
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("the ring", () => {
  test("held alone: a point each second from the moment it is taken, and its seconds counted", () => {
    const sim = beaconSim();
    const [[a], [b]] = sides(sim, 1);
    untilLit(sim);
    const at = litSpot(sim);
    put(a!, at.x + 1, at.y);
    const log = play(sim, 0.5);
    const st = beacon(sim);
    expect([st.ring, st.holder]).toEqual([RING.Held, 0]);
    expect(of(log, "beacon").filter((e) => e.what === "taken").map((e) => e.team)).toEqual([0]);
    play(sim, 3);
    expect(sim.state.teams.map((t) => t.score)).toEqual([3, 0]);
    expect(st.held[0]).toBeCloseTo(3.5, 5);
    expect(st.held[1]).toBe(0);
    // Out of the ring: it stops; the other team in alone: its count starts afresh.
    put(a!, at.x + 6, at.y);
    put(b!, at.x - 1, at.y);
    play(sim, 2.5);
    expect(sim.state.teams.map((t) => t.score)).toEqual([3, 2]);
  });

  test("contested: nobody scores; whoever is left alone starts its count anew", () => {
    const sim = beaconSim();
    const [[a], [b]] = sides(sim, 1);
    untilLit(sim);
    const at = litSpot(sim);
    put(a!, at.x + 1, at.y);
    put(b!, at.x - 1, at.y);
    const log = play(sim, 5);
    const st = beacon(sim);
    expect([st.ring, st.holder, st.contests]).toEqual([RING.Contested, -1, 1]);
    expect(of(log, "beacon").filter((e) => e.what === "contested")).toHaveLength(1);
    expect(sim.state.teams.map((t) => t.score)).toEqual([0, 0]);
    kill(sim, b!, a!);
    play(sim, 0.99);
    expect(sim.state.teams.map((t) => t.score)).toEqual([0, 0]);
    play(sim, 0.05);
    expect(sim.state.teams.map((t) => t.score)).toEqual([1, 0]);
    // A kill scores nothing for the team: the light alone does (the killer's own tally counts it).
    expect(a!.kills).toBe(1);
  });

  test("three or more there score two a second; the dead and the summoned are not counted", () => {
    const sim = beaconSim();
    const [a] = sides(sim, 3);
    untilLit(sim);
    const at = litSpot(sim);
    a.forEach((s, i) => put(s, at.x - 1 + i, at.y));
    play(sim, 2.01);
    expect(sim.state.teams[0]!.score).toBe(4);
    kill(sim, a[2]!);
    play(sim, 1);
    expect(sim.state.teams[0]!.score).toBe(5);
    expect(beacon(sim).inRing).toEqual([2, 0]);
  });

  test("the ring is the lantern's: a step past its radius is out of it", () => {
    const sim = beaconSim();
    const [[a]] = sides(sim, 1);
    untilLit(sim);
    const at = litSpot(sim);
    put(a!, at.x + 3.05, at.y);
    play(sim, 2);
    expect([beacon(sim).ring, sim.state.teams[0]!.score]).toEqual([RING.Empty, 0]);
    put(a!, at.x + 2.95, at.y);
    play(sim, 1.01);
    expect(sim.state.teams[0]!.score).toBe(1);
  });

  test("as the light goes out the ring goes dark: a point half earned is lost", () => {
    const sim = beaconSim({ moveEvery: 5, warn: 2, gap: 3 });
    const [[a]] = sides(sim, 1);
    untilLit(sim);
    const at = litSpot(sim);
    put(a!, at.x, at.y);
    play(sim, 4.5);
    expect(sim.state.teams[0]!.score).toBe(4);
    play(sim, 2.5);
    expect([beacon(sim).ring, sim.state.teams[0]!.score]).toEqual([RING.Dark, 4]);
  });
});

describe("the match", () => {
  test("won at the score limit: play frozen, the winner said, the score never past the limit", () => {
    const sim = beaconSim({ scoreLimit: 9 });
    const [a] = sides(sim, 3);
    untilLit(sim);
    const at = litSpot(sim);
    a.forEach((s, i) => put(s, at.x - 1 + i, at.y));
    const log = play(sim, 6);
    const st = beacon(sim);
    expect([st.phase, st.winner, st.endedBy]).toEqual([MATCH.Over, 0, BEACON_END.Score]);
    expect(sim.state.teams[0]!.score).toBe(9);
    expect(of(log, "mode").map((e) => [e.what, e.winner])).toEqual([["end", 0]]);
    expect(st.ring).toBe(RING.Dark);
  });

  test("won at time by the team ahead", () => {
    const sim = beaconSim({ timeLimit: 10 });
    const [[a]] = sides(sim, 1);
    untilLit(sim);
    put(a!, litSpot(sim).x, litSpot(sim).y);
    play(sim, 8);
    const st = beacon(sim);
    expect([st.phase, st.winner, st.endedBy]).toEqual([MATCH.Over, 0, BEACON_END.Time]);
    expect(st.endedAt).toBe(10);
  });

  test("level at time: sudden death — the next point wins", () => {
    const sim = beaconSim({ timeLimit: 10 });
    const [[a], [b]] = sides(sim, 1);
    const log = play(sim, 10.1);
    const st = beacon(sim);
    expect([st.phase, st.sudden]).toEqual([MATCH.Play, 1]);
    expect(of(log, "beacon").filter((e) => e.what === "sudden")).toHaveLength(1);
    play(sim, 5);
    expect(st.phase).toBe(MATCH.Play);
    put(b!, litSpot(sim).x, litSpot(sim).y);
    play(sim, 1.1);
    expect([st.phase, st.winner, st.endedBy]).toEqual([MATCH.Over, 1, BEACON_END.Sudden]);
    expect(sim.state.teams.map((t) => t.score)).toEqual([0, 1]);
    expect(a!.alive).toBe(true);
  });

  test("sudden death that runs out level is a draw", () => {
    const sim = beaconSim({ timeLimit: 10, overtime: 5 });
    sides(sim, 1);
    play(sim, 15.1);
    const st = beacon(sim);
    expect([st.phase, st.winner, st.endedBy]).toEqual([MATCH.Over, -1, BEACON_END.Level]);
  });

  test("the next match after the intermission: scores back to 0, the lanterns dark, a first light announced", () => {
    const sim = beaconSim({ scoreLimit: 3, intermission: 2 });
    const [[a]] = sides(sim, 1);
    untilLit(sim);
    put(a!, litSpot(sim).x, litSpot(sim).y);
    play(sim, 3.1);
    expect(beacon(sim).phase).toBe(MATCH.Over);
    const log = play(sim, 2.1);
    const st = beacon(sim);
    expect([st.phase, st.match, st.spot, st.lights, st.held]).toEqual([MATCH.Play, 2, -1, 0, [0, 0]]);
    expect(st.next).toBeGreaterThanOrEqual(0);
    expect(sim.state.teams.map((t) => t.score)).toEqual([0, 0]);
    expect(lanternsOf(sim)).toHaveLength(5);
    expect(lanternsOf(sim).filter((e) => e.state !== LANTERN.Dark).map((e) => e.state)).toEqual([LANTERN.Next]);
    expect(of(log, "mode").map((e) => e.what)).toEqual(["start"]);
    expect(beaconProblems(sim.state, sim.map.data)).toEqual([]);
  });

  test("the dead come back in five seconds", () => {
    const sim = beaconSim();
    const [[a]] = sides(sim, 1);
    kill(sim, a!);
    runTicks(sim, ticks(4.9));
    expect(a!.alive).toBe(false);
    runTicks(sim, ticks(0.2));
    expect(a!.alive).toBe(true);
  });
});
