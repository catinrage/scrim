/**
 * The client's clocks on a link that takes time (client/net/): the server's
 * clock as it is seen from when the states arrive (server-clock.ts), the
 * play-out that runs behind it (playout.ts) and the command clock that runs
 * ahead of it (command-clock.ts). Each alone here, on made-up arrivals; the
 * three together behind a real server are tests/net-timing.test.ts.
 */
import { describe, expect, test } from "bun:test";
import { CommandClock } from "../src/client/net/command-clock";
import { playBehind, Playout } from "../src/client/net/playout";
import { ServerClock } from "../src/client/net/server-clock";
import { BRIDGE, BRIDGE_LEAST, BURST, LEAD_SPARE, LEAD_START, PLAY_BEHIND, PLAY_FASTER, PLAY_JUMP, STALL } from "../src/client/net/tuning";
import { Rng } from "../src/core/rng";

/** A tick in ms. */
const TICK = 1000 / 64;

describe("the server's clock, from when its states arrive", () => {
  test("states that come evenly: the clock is the tick that would be arriving now, and none came late", () => {
    const clock = new ServerClock(100, 0);
    for (let s = 101; s <= 200; s++) clock.arrive(s, (s - 100) * TICK);
    expect(clock.time(100 * TICK)).toBeCloseTo(200, 9);
    expect(clock.time(100 * TICK + 8)).toBeCloseTo(200 + 8 / TICK, 9);
    expect(clock.late).toBeCloseTo(0, 9);
  });

  test("jitter: the clock follows the quickest state, and `late` is how far the slowest fell behind it", () => {
    const rng = new Rng(3);
    const clock = new ServerClock(0, 0);
    // Each state takes 50 ms give or take 10: the quickest 40, the slowest 60.
    for (let s = 1; s <= 400; s++) clock.arrive(s, s * TICK + 50 + rng.range(-10, 10));
    const now = 400 * TICK + 50;
    // (As seen from here: the server's own clock less the quickest way down.)
    expect(clock.time(now)).toBeGreaterThan(400 + 10 / TICK - 0.05);
    expect(clock.time(now)).toBeLessThan(400 + 10 / TICK + 0.01);
    expect(clock.late).toBeGreaterThan(20 / TICK - 0.1);
    expect(clock.late).toBeLessThanOrEqual(20 / TICK + 1e-9);
    expect(playBehind(clock.late)).toBeCloseTo(1 + clock.late + 0.5, 9);
  });

  test("a stall is not jitter: states held up far longer than the rest move neither the clock nor what the buffer holds", () => {
    const clock = new ServerClock(0, 0);
    for (let s = 1; s <= 100; s++) clock.arrive(s, s * TICK + 30);
    const before = clock.time(101 * TICK + 30);
    // Ten states stuck behind a lost one: they all come at once, 150 ms after the first was due.
    for (let s = 101; s <= 110; s++) clock.arrive(s, 101 * TICK + 30 + 150);
    // (The last of them was hardly late — 0.6 of a tick — but it came on the heels of the others: no measure of the link.)
    expect(clock.lastLate).toBeCloseTo((150 - 9 * TICK) / TICK, 6);
    expect(clock.late).toBeCloseTo(0, 9);
    expect(clock.time(101 * TICK + 30)).toBeCloseTo(before, 9);
    // A state late by itself, and by less than a stall, is the link's jitter.
    clock.arrive(111, 111 * TICK + 30 + 40);
    expect(clock.late).toBeCloseTo(40 / TICK, 6);
    expect(clock.late).toBeLessThanOrEqual(STALL);
  });

  test("a state of a tick already told of says nothing; the count follows the match's pace", () => {
    const clock = new ServerClock(10, 0);
    clock.arrive(11, TICK);
    const at = clock.time(TICK);
    // Sent between two ticks (an action): the same tick again, whenever.
    clock.arrive(11, TICK + 9);
    expect(clock.time(TICK)).toBe(at);
    clock.pace(0.5, 2 * TICK);
    expect(clock.time(4 * TICK)).toBeCloseTo(at + 1 + 1, 9);
    clock.pace(0, 4 * TICK);
    expect(clock.time(400 * TICK)).toBeCloseTo(at + 2, 9);
  });
});

/** A play-out fed states that arrive `delay(step)` ticks after they are made, stepped a quarter of a tick at a time. */
function playing(ticks: number, delay: (step: number) => number, behind = PLAY_BEHIND) {
  const playout = new Playout<{ step: number }>(0);
  const shown: number[] = [];
  const rates: number[] = [];
  let ahead = 0;
  let stood = 0;
  let sent = 0;
  for (let q = 1; q <= ticks * 4; q++) {
    const now = q / 4;
    while (sent + 1 + delay(sent + 1) <= now) playout.push({ step: ++sent });
    playout.advance(0.25, now - behind);
    for (let m = playout.next(); m; m = playout.next()) shown.push(m.step);
    rates.push(playout.rate);
    if (playout.time > playout.newest + 1e-9) ahead++;
    if (playout.alpha === 1 && playout.room === 0 && now > 4) stood++;
    expect(playout.alpha).toBeGreaterThanOrEqual(0);
    expect(playout.alpha).toBeLessThanOrEqual(1);
  }
  return { playout, shown, rates, ahead, stood };
}

describe("the play-out, behind the server's clock", () => {
  test("states that come evenly are shown once each, in order, two ticks behind, and the picture never stands", () => {
    const { playout, shown, rates, stood } = playing(200, () => 0);
    expect(shown).toEqual(Array.from({ length: shown.length }, (_, i) => i + 1));
    expect(playout.time).toBeCloseTo(200 - PLAY_BEHIND, 6);
    // The state after the one being drawn is there: shown one ahead.
    expect(playout.shown).toBe(199);
    expect(playout.room).toBeCloseTo(PLAY_BEHIND, 6);
    expect(stood).toBe(0);
    expect(Math.max(...rates.slice(40))).toBeCloseTo(1, 6);
  });

  test("a state a little late is bridged: the play-out slows and does not stop, and it never draws past the newest state", () => {
    // Every twentieth state comes a tick and a quarter late (the one spare state covers a tick).
    const { shown, rates, ahead, stood } = playing(400, (s) => (s % 20 === 0 ? 1.25 : 0));
    expect(shown).toEqual(Array.from({ length: shown.length }, (_, i) => i + 1));
    expect(ahead).toBe(0);
    expect(stood).toBe(0);
    expect(Math.min(...rates.slice(40))).toBeLessThan(0.5);
    expect(Math.min(...rates.slice(40))).toBeGreaterThanOrEqual(BRIDGE_LEAST);
  });

  test("a stall: it slows, then stands at the last state; when the states come again it runs fast, skipping none", () => {
    // Ten states stuck behind one that is lost (they all arrive when it does, ten ticks late).
    const stuck = (s: number): number => (s > 100 && s <= 110 ? 111 - s : 0);
    const { shown, rates, ahead, stood, playout } = playing(300, stuck);
    expect(shown).toEqual(Array.from({ length: shown.length }, (_, i) => i + 1));
    expect(ahead).toBe(0);
    // It stood for most of the stall (about eight of its ten ticks, at a quarter of a tick a look) …
    expect(stood).toBeGreaterThan(20);
    expect(stood).toBeLessThan(40);
    // … eased into it, and caught up no faster than half as fast again.
    expect(Math.min(...rates.filter((r) => r > 0))).toBeLessThan(BRIDGE);
    expect(Math.max(...rates)).toBeCloseTo(1 + PLAY_FASTER, 6);
    expect(playout.time).toBeCloseTo(300 - PLAY_BEHIND, 3);
  });

  test("far behind, it jumps; a state sent between two ticks is shown after its tick's; standing still, everything is shown", () => {
    const playout = new Playout<{ step: number; n?: number }>(0);
    for (let s = 1; s <= 60; s++) playout.push({ step: s });
    playout.advance(1, 60 - PLAY_BEHIND);
    expect(60 - PLAY_BEHIND).toBeGreaterThan(PLAY_JUMP);
    const shown: number[] = [];
    for (let m = playout.next(); m; m = playout.next()) shown.push(m.step);
    expect(shown.length).toBe(59);
    expect(playout.alpha).toBe(0);
    // An action's state (tick 60 again) waits behind tick 60's own, and for the picture to have reached that tick.
    playout.push({ step: 60, n: 1 });
    playout.advance(1.25, 59.75);
    expect(playout.next()).toEqual({ step: 60 });
    expect(playout.next()).toBeNull();
    expect(playout.waiting).toBe(1);
    // The match stands still (a pause): nothing to run behind.
    playout.drain();
    expect(playout.next()).toEqual({ step: 60, n: 1 });
    expect([playout.alpha, playout.room]).toEqual([1, 0]);
  });
});

describe("the command clock, ahead of the server's", () => {
  test("it hands out each tick once, in order, whatever the frames and the server's clock do", () => {
    const rng = new Rng(11);
    const clock = new CommandClock(500);
    const ticks: number[] = [];
    let server = 500;
    for (let f = 0; f < 4000; f++) {
      // Frames of any length; a server clock that drifts and, now and then, leaps either way.
      const d = rng.chance(0.02) ? rng.range(2, 30) : rng.range(0.05, 1.5);
      server += d + (rng.chance(0.01) ? rng.range(-6, 6) : 0);
      if (rng.chance(0.2)) clock.heard(clock.last, rng.range(-3, 3));
      clock.advance(d, server);
      let n = 0;
      for (let t = clock.next(server); t !== null; t = clock.next(server)) {
        ticks.push(t);
        n++;
      }
      expect(n).toBeLessThanOrEqual(BURST);
      expect(clock.alpha).toBeGreaterThanOrEqual(0);
      expect(clock.alpha).toBeLessThanOrEqual(1);
    }
    expect(ticks.length).toBeGreaterThan(2000);
    expect(ticks.every((t, i) => i === 0 || t > ticks[i - 1]!)).toBe(true);
  });

  test("it aims ahead by the most the link needed of late and a little over; what a stall needed is not aimed for", () => {
    const clock = new CommandClock(0);
    expect(clock.aim).toBe(LEAD_START);
    let server = 0;
    const sent: number[] = [];
    // A link that needs 5 to 6.2 ticks of lead: the server tells of each command as it comes.
    const need = (tick: number): number => 5 + (tick % 7) * 0.2;
    for (let f = 0; f < 600; f++) {
      server += 0.5;
      clock.advance(0.5, server);
      for (let t = clock.next(server); t !== null; t = clock.next(server)) sent.push(t);
      const of = sent[sent.length - 8];
      // (How early it came: how far ahead the clock ran when it sent it, less what the link needed.)
      if (of !== undefined) clock.heard(of, clock.time - server - need(of));
    }
    expect(clock.least).toBeCloseTo(5, 1);
    expect(clock.most).toBeCloseTo(6.2, 1);
    expect(clock.aim).toBeCloseTo(6.2 + LEAD_SPARE, 1);
    expect(clock.time - server).toBeCloseTo(clock.aim, 1);
    // One command stuck behind a lost one needed ten ticks more: a stall.
    clock.heard(sent.at(-1)!, clock.time - server - 16);
    expect(clock.aim).toBeCloseTo(6.2 + LEAD_SPARE, 1);
  });

  test("short of its aim by more than a tick it jumps and passes the late ticks over; ahead of it, it only slows", () => {
    const clock = new CommandClock(0);
    clock.advance(1, 1);
    expect(clock.next(1)).toBe(LEAD_START + 1);
    // The server says that one came four ticks late.
    clock.heard(LEAD_START + 1, -4);
    expect(clock.aim).toBeCloseTo(LEAD_START + 4 + LEAD_SPARE, 9);
    clock.advance(1, 2);
    expect(clock.time).toBeCloseTo(2 + clock.aim, 9);
    expect(clock.next(2)).toBe(Math.floor(2 + clock.aim));
    expect(clock.next(2)).toBeNull();
    // Told it has four ticks to spare, it comes back slowly: it never stands, and no tick comes twice.
    const from = clock.last;
    clock.heard(from, 4.5 + LEAD_SPARE);
    let server = 2;
    const ticks: number[] = [];
    for (let f = 0; f < 400; f++) {
      server += 0.25;
      clock.advance(0.25, server);
      for (let t = clock.next(server); t !== null; t = clock.next(server)) ticks.push(t);
    }
    expect(ticks).toEqual(Array.from({ length: ticks.length }, (_, i) => from + 1 + i));
    expect(clock.time - server).toBeCloseTo(clock.aim, 1);
    expect(clock.aim).toBeLessThan(LEAD_START + 1);
  });
});
