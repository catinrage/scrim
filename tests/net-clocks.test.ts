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
import { BRIDGE, BRIDGE_LEAST, BURST, LEAD_SPARE, LEAD_START, PLAY_BEHIND, PLAY_FASTER, PLAY_JUMP, PLAY_KEEP, STALL } from "../src/client/net/tuning";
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

  test("a link that turns slower for good, by more than a stall: a quarter of a second on, the clock is the new link's", () => {
    const clock = new ServerClock(0, 0);
    for (let s = 1; s <= 100; s++) clock.arrive(s, s * TICK + 30);
    // 100 ms more, from here on: six and a half ticks.
    for (let s = 101; s <= 114; s++) clock.arrive(s, s * TICK + 130);
    expect(clock.time(114 * TICK + 130)).toBeCloseTo(114 + 100 / TICK, 6);
    for (let s = 115; s <= 118; s++) clock.arrive(s, s * TICK + 130);
    expect(clock.time(118 * TICK + 130)).toBeCloseTo(118, 6);
    expect(clock.late).toBeCloseTo(0, 6);
    // And quicker again: at once (the quickest state is the clock).
    clock.arrive(119, 119 * TICK + 30);
    expect(clock.time(119 * TICK + 30)).toBeCloseTo(119, 6);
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

describe("the play-out, with nobody showing it", () => {
  test("states that arrive while no frame runs do not pile up: past two seconds' worth, the oldest are handed out as they come", () => {
    const playout = new Playout<{ step: number }>(0);
    const spilled: number[] = [];
    for (let s = 1; s <= 1000; s++) {
      playout.push({ step: s });
      for (let m = playout.spill(); m; m = playout.spill()) spilled.push(m.step);
      expect(playout.waiting).toBeLessThanOrEqual(PLAY_KEEP);
    }
    expect(spilled).toEqual(Array.from({ length: 1000 - PLAY_KEEP }, (_, i) => i + 1));
    // A frame comes at last: it is far behind, jumps, and the rest are shown in order.
    playout.advance(1, 1000 - PLAY_BEHIND);
    const shown: number[] = [];
    for (let m = playout.next(); m; m = playout.next()) shown.push(m.step);
    expect(shown).toEqual(Array.from({ length: PLAY_KEEP - 1 }, (_, i) => 1000 - PLAY_KEEP + 1 + i));
    expect(playout.waiting).toBe(1);
  });
});

describe("the command clock, ahead of the server's", () => {
  test("it hands out each tick once, in order, whatever the frames and the server's word do", () => {
    const rng = new Rng(11);
    const clock = new CommandClock(0, 500);
    const ticks: number[] = [];
    let local = 0;
    for (let f = 0; f < 4000; f++) {
      // Frames of any length; a server that says, now and then, that a command came far too late or far too early.
      const d = rng.chance(0.02) ? rng.range(2, 30) : rng.range(0.05, 1.5);
      local += d;
      if (rng.chance(0.2)) clock.heard(clock.last, rng.range(-6, 6));
      clock.advance(d, local);
      let n = 0;
      for (let t = clock.next(local); t !== null; t = clock.next(local)) {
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

  /** A frame, in ticks (not a round share of one: a command waits any part of a frame for the next one to send it). */
  const FRAME = 0.37;

  /** A server whose clock is `ahead` of the client's count, on a link that needs `need(tick)` ticks: it tells of each command a few ticks after it was sent. */
  function served(clock: CommandClock, ahead: number, need: (tick: number) => number) {
    let local = 0;
    const sent: [tick: number, at: number][] = [];
    return {
      get local() {
        return local;
      },
      frames(n: number, d = FRAME): number[] {
        const ticks: number[] = [];
        for (let f = 0; f < n; f++) {
          local += d;
          clock.advance(d, local);
          for (let t = clock.next(local); t !== null; t = clock.next(local)) {
            sent.push([t, local]);
            ticks.push(t);
          }
          // (It came when the server's clock was where the client's count was as it was sent, and what the link needed further.)
          const told = sent[sent.length - 8];
          if (told) clock.heard(told[0], told[0] - (told[1] + ahead + need(told[0])));
        }
        return ticks;
      },
    };
  }

  test("it aims ahead by the most the link needed of late and a little over; what a stall needed is not aimed for", () => {
    const clock = new CommandClock(0, 1000);
    expect(clock.aim).toBe(1000 + LEAD_START);
    // A link that needs 5 to 6.2 ticks of lead, and a server 1000 ticks into its match.
    const link = served(clock, 1000, (tick) => 5 + (tick % 7) * 0.2);
    link.frames(900);
    // (What the link needed, and up to a frame that a command sat before it was sent.)
    expect(clock.least - 1000).toBeGreaterThanOrEqual(5);
    expect(clock.least - 1000).toBeLessThan(5.4);
    expect(clock.most - 1000).toBeGreaterThan(6.2);
    expect(clock.most - 1000).toBeLessThanOrEqual(6.2 + FRAME + 1e-9);
    expect(clock.aim).toBe(clock.most + LEAD_SPARE);
    expect(clock.time - link.local).toBeCloseTo(clock.aim, 1);
    // One command stuck behind a lost one needed ten ticks more: a stall, not aimed for.
    const aim = clock.aim;
    clock.heard(clock.last, -10);
    expect(clock.aim).toBe(aim);
  });

  test("a link that turns slower for good is followed at once, however much slower; one that turns quicker, as fast as it forgets", () => {
    const clock = new CommandClock(0, 0);
    let slow = false;
    const link = served(clock, 0, () => (slow ? 14 : 5));
    const about = (need: number): void => {
      expect(clock.aim).toBeGreaterThan(need + LEAD_SPARE);
      expect(clock.aim).toBeLessThanOrEqual(need + FRAME + LEAD_SPARE + 1e-9);
    };
    link.frames(600);
    about(5);
    // Nine ticks slower (140 ms): well past a stall's length. A few commands on, the clock is there.
    slow = true;
    link.frames(60);
    about(14);
    expect(clock.time - link.local).toBeGreaterThan(14);
    slow = false;
    link.frames(60);
    about(5);
  });

  test("short of its aim by more than a tick it jumps and passes the late ticks over; ahead of it, it only slows", () => {
    const clock = new CommandClock(0, 0);
    clock.advance(1, 1);
    expect(clock.next(1)).toBe(LEAD_START + 1);
    // The server says that one came four ticks late. (It has said little yet: the clock aims a tick further still.)
    clock.heard(LEAD_START + 1, -4);
    expect(clock.aim).toBeCloseTo(LEAD_START + 4 + LEAD_SPARE + 1, 9);
    clock.advance(1, 2);
    expect(clock.time).toBeCloseTo(2 + clock.aim, 9);
    expect(clock.next(2)).toBe(Math.floor(2 + clock.aim));
    expect(clock.next(2)).toBeNull();
    // Told it has six ticks to spare, it comes back slowly: it never stands, and no tick comes twice.
    const from = clock.last;
    clock.heard(from, 6 + LEAD_SPARE);
    let local = 2;
    const ticks: number[] = [];
    for (let f = 0; f < 400; f++) {
      local += 0.25;
      clock.advance(0.25, local);
      for (let t = clock.next(local); t !== null; t = clock.next(local)) ticks.push(t);
    }
    expect(ticks).toEqual(Array.from({ length: ticks.length }, (_, i) => from + 1 + i));
    expect(clock.time - local).toBeCloseTo(clock.aim, 1);
    expect(clock.aim).toBeLessThan(LEAD_START + 2);
  });

  test("far ahead of its aim (the server's clock fell behind: its host froze) it stands until the aim has caught up — in about as long as the server lost, not ten times that", () => {
    const clock = new CommandClock(0, 0);
    // The server's clock, as the commands meet it: the client's count, until it falls sixty ticks behind for good —
    // from then on every command comes sixty ticks earlier for its tick than it did.
    let behind = 0;
    const link = served(clock, 0, () => 5 - behind);
    link.frames(600);
    const before = clock.last;
    behind = 60;
    // (A second and a half of frames: the server's word of it comes a few commands on.)
    const stood = link.frames(260);
    // It stood for about the sixty ticks the server lost, and handed out none meanwhile; then on, each tick once.
    expect(stood.length).toBeGreaterThan(0.37 * 260 - 60 - 12);
    expect(stood.length).toBeLessThan(0.37 * 260 - 60 + 12);
    expect(stood).toEqual(Array.from({ length: stood.length }, (_, i) => before + 1 + i));
    expect(clock.time - link.local).toBeLessThan(clock.aim + STALL + 1e-9);
    link.frames(300);
    expect(clock.time - link.local).toBeCloseTo(clock.aim, 1);
    expect(clock.aim).toBeLessThanOrEqual(5 - 60 + FRAME + LEAD_SPARE + 1e-9);
  });

  test("as it joins it settles at once: short of its aim by a quarter of a tick it jumps, until the server has told of a second's commands", () => {
    const clock = new CommandClock(0, 0);
    const link = served(clock, 0, () => 13);
    link.frames(40);
    // (Three ticks past where it started: the first words of the server's were enough.)
    expect(clock.aim).toBeGreaterThan(13 + LEAD_SPARE + 1);
    expect(clock.time - link.local).toBeGreaterThan(clock.aim - 0.25 - 1e-9);
    // Settled, it aims no further than the link needs and a little over.
    link.frames(400);
    expect(clock.aim).toBeLessThanOrEqual(13 + FRAME + LEAD_SPARE + 1e-9);
  });
});
