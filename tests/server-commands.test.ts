/**
 * A client's commands on the server (server/command-buffer.ts,
 * server/match-server.ts; docs/plan M8.3): each is for a tick, and is run once,
 * in order — on its tick, or, come late, as soon as it comes (a few a tick,
 * its soldier waiting meanwhile, as CS runs a player's usercmds), or as one
 * that brought none when it never will — however the link brought the
 * messages: late, twice, out of order, or not at all.
 *
 * The proof is in two parts: the buffer alone under every kind of arrival a
 * seeded dice can make, and a real server behind a link that jitters, loses
 * and reorders, with the commands the sim was actually stepped with read off
 * the sim's own `step`.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { loopback, type LoopbackOptions } from "../src/net/loopback";
import type { ClientMessage, ServerMessage, StateMessage, TickCommands } from "../src/net/protocol";
import { AHEAD_MOST, CATCH_UP_MOST, CommandBuffer, LATE_MOST, type Slot } from "../src/server/command-buffer";
import { MatchServer } from "../src/server/match-server";
import { idleCommand } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";

const YARD: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [0, 0], seed: 4, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } } };

/** The commands of tick `tick`, marked with it: what was taken says which tick it was sent for. */
const marked = (id: number, tick: number): TickCommands => [[id, { ...idleCommand(), aimDist: tick }]];
const markOf = (commands: TickCommands | null): number | undefined => commands?.[0]?.[1].aimDist;
/** What a tick ran: the mark of each of the client's ticks it ran (undefined: one that brought none). */
const marksOf = (ran: readonly Slot[]): (number | undefined)[] => ran.map((slot) => markOf(slot.commands));

/** The marks of what the sim took for soldier `id` on a tick: one command, the steps it carries (undefined: one that brought none; none: it waited). */
function stepMarks(commands: CommandSet, id: number): (number | undefined)[] {
  const c = commands.get(id);
  if (!c) return [undefined];
  return c.steps ? c.steps.map((step) => step?.aimDist) : [c.aimDist];
}

describe("the buffer alone", () => {
  test("whatever the order, the copies and the gaps: every tick of the client's runs once, in order, on its tick or after it — a few at a time, never waited for long", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = new Rng(seed);
      const buffer = new CommandBuffer();
      /** Messages on their way: when each arrives (in ticks), and what it carries. */
      const flying: { at: number; tick: number; back: number }[] = [];
      /** The client's ticks run once it had begun, with their commands (a mark) or none, and the tick that ran each. */
      const ran: { mark: number | undefined; tick: number; at: number }[] = [];
      let began = false;
      for (let now = 1; now <= 400; now++) {
        // The client sends this tick's commands a few ticks ahead, with up to three repeats; the link delays each by
        // 0..6 ticks — now and then by 20, a stream held up —, loses one in five and sends one in ten twice.
        const tick = now + 3;
        if (!rng.chance(0.2)) {
          const copies = rng.chance(0.1) ? 2 : 1;
          for (let c = 0; c < copies; c++) flying.push({ at: now + (rng.chance(0.03) ? 20 : rng.int(0, 7)), tick, back: rng.int(0, 4) });
        }
        for (let i = flying.length - 1; i >= 0; i--) {
          const m = flying[i]!;
          if (m.at > now) continue;
          flying.splice(i, 1);
          const back = Array.from({ length: m.back }, (_, k) => marked(1, m.tick - 1 - k));
          buffer.put(m.tick, marked(1, m.tick), back, now - 0.5);
          began = true;
        }
        const was = began;
        const slots = buffer.take(now);
        expect(slots.length).toBeLessThanOrEqual(CATCH_UP_MOST);
        for (const slot of slots) {
          const mark = markOf(slot.commands);
          // Its own commands, or none; never before its tick, never later than it is waited for and caught up with.
          expect(mark === undefined || mark === slot.tick).toBe(true);
          expect(slot.tick).toBeLessThanOrEqual(now);
          expect(now - slot.tick).toBeLessThanOrEqual(LATE_MOST + 16);
          if (was) ran.push({ mark, tick: slot.tick, at: now });
        }
        expect(buffer.depth).toBeLessThanOrEqual(AHEAD_MOST + LATE_MOST);
      }
      // Every tick in order, each once: the ticks run follow one another.
      expect(ran.every((r, i) => i === 0 || r.tick === ran[i - 1]!.tick + 1)).toBe(true);
      // Most ran with their own commands — some late, run all the same — and those that never came were given up.
      const own = ran.filter((r) => r.mark !== undefined);
      expect(own.length).toBeGreaterThan(300);
      expect(own.some((r) => r.at > r.tick)).toBe(true);
      expect(buffer.held).toBe(ran.length - own.length);
      expect(buffer.ack).toBe(own.at(-1)!.tick);
    }
  });

  test("a tick is made once and in order: asking again, or for an earlier one, is an error", () => {
    const buffer = new CommandBuffer();
    buffer.put(2, marked(1, 2), [], 0);
    // (Tick 1's never came, and 2's has: it is given up.)
    expect(marksOf(buffer.take(1))).toStrictEqual([undefined]);
    expect(marksOf(buffer.take(2))).toStrictEqual([2]);
    expect(() => buffer.take(2)).toThrow("made once");
    expect(() => buffer.take(1)).toThrow("made once");
    // The same commands again, after they ran: a copy; tick 1's, after it was given up: dropped. Nothing is kept of them.
    buffer.put(2, marked(1, 2), [marked(1, 1)], 2);
    expect([buffer.copies, buffer.dropped, buffer.held, buffer.depth]).toEqual([1, 1, 1, 0]);
  });

  test("late, not lost: the soldier waits for commands on their way, then runs them as they come — a few a tick — until it has caught up", () => {
    const buffer = new CommandBuffer();
    buffer.put(1, marked(1, 1), [], 0);
    expect(marksOf(buffer.take(1))).toStrictEqual([1]);
    // Ticks 2..9: nothing comes (a stream held up). The soldier waits: nothing runs, nothing is held.
    for (let tick = 2; tick <= 9; tick++) expect(buffer.take(tick)).toStrictEqual([]);
    expect([buffer.waited, buffer.held, buffer.pending]).toEqual([8, 0, 8]);
    // Then they all come at once, with tick 10's and 11's: four a tick until it has caught up.
    for (let t = 2; t <= 11; t++) buffer.put(t, marked(1, t), [], 9.5);
    expect(buffer.late).toBe(8);
    expect(marksOf(buffer.take(10))).toStrictEqual([2, 3, 4, 5]);
    expect(buffer.pending).toBe(5);
    expect(marksOf(buffer.take(11))).toStrictEqual([6, 7, 8, 9]);
    expect(marksOf(buffer.take(12))).toStrictEqual([10, 11]);
    expect(buffer.pending).toBe(1);
    buffer.put(12, marked(1, 12), [], 12.25);
    buffer.put(13, marked(1, 13), [], 12.25);
    expect(marksOf(buffer.take(13))).toStrictEqual([12, 13]);
    expect([buffer.pending, buffer.held, buffer.dropped]).toEqual([0, 0, 0]);
  });

  test("a client that stops sending is waited for half a second, then its ticks are given up one a tick (the sim holds its last, then idles it)", () => {
    const buffer = new CommandBuffer();
    buffer.put(1, marked(1, 1), [], 0);
    buffer.take(1);
    for (let tick = 2; tick <= 1 + LATE_MOST; tick++) expect(buffer.take(tick)).toStrictEqual([]);
    expect(marksOf(buffer.take(2 + LATE_MOST))).toStrictEqual([undefined]);
    expect(marksOf(buffer.take(3 + LATE_MOST))).toStrictEqual([undefined]);
    expect([buffer.waited, buffer.held, buffer.pending]).toEqual([LATE_MOST, 2, LATE_MOST]);
    // What comes for a tick given up is dropped; what comes for one still waited for runs.
    buffer.put(5, marked(1, 5), [marked(1, 4), marked(1, 3), marked(1, 2)], 3 + LATE_MOST);
    expect(buffer.dropped).toBe(2);
    expect(marksOf(buffer.take(4 + LATE_MOST))).toStrictEqual([4, 5]);
  });

  test("ticks it was not asked about (its seat held for a dropped link) are passed over, not run: back, it is waited for no longer than ever", () => {
    const buffer = new CommandBuffer();
    buffer.put(1, marked(1, 1), [], 0);
    buffer.take(1);
    // Ten seconds of ticks nobody asked it about; then its commands again, on time.
    buffer.put(642, marked(1, 642), [], 640.5);
    expect(marksOf(buffer.take(641))).toStrictEqual([undefined, undefined, undefined, undefined]);
    expect(buffer.pending).toBe(LATE_MOST - CATCH_UP_MOST + 1);
    for (let tick = 642; tick < 652; tick++) {
      buffer.put(tick + 1, marked(1, tick + 1), [], tick - 0.5);
      buffer.take(tick);
    }
    expect([buffer.pending, buffer.ack, buffer.refused]).toEqual([0, 651, 0]);
  });

  test("the client is told how its commands came: the tightest of those newly learnt, once", () => {
    const buffer = new CommandBuffer();
    expect(buffer.report()).toBeNull();
    // Tick 5's commands, with 4's and 3's again, half a tick into tick 3's making: tick 3's came 0.5 before its time.
    buffer.put(5, marked(1, 5), [marked(1, 4), marked(1, 3)], 2.5);
    expect(buffer.report()).toEqual({ of: 3, lead: 0.5 });
    expect(buffer.report()).toBeNull();
    // Nothing new in a message of copies: nothing to tell.
    buffer.put(5, marked(1, 5), [marked(1, 4)], 2.75);
    expect(buffer.report()).toBeNull();
    // A watcher's ticks are neither held nor waited for: nothing of its ever came.
    const watcher = new CommandBuffer();
    expect(marksOf(watcher.take(1))).toStrictEqual([undefined]);
    expect([watcher.held, watcher.waited]).toEqual([0, 0]);
    // A client's first commands of all, come after their tick: nothing was waited for yet, and it hears how late it is.
    const joiner = new CommandBuffer();
    for (let tick = 1; tick <= 10; tick++) joiner.take(tick);
    joiner.put(8, marked(1, 8), [marked(1, 7)], 10.25);
    expect(joiner.report()).toEqual({ of: 8, lead: -2.25 });
    expect([joiner.held, joiner.depth]).toEqual([0, 0]);
  });
});

/** A server on its own clock behind a link that takes time, and a client that knows the server's clock: it sends each tick's commands `lead` ticks ahead, with `repeats` before it. */
function play(link: LoopbackOptions, o: { lead: number; repeats: number; seconds: number }) {
  const server = new MatchServer(YARD);
  const me = server.players[0]!;
  const wire = loopback<ClientMessage, ServerMessage>(link);
  const states: StateMessage[] = [];
  wire.client.receive((m) => {
    if (m.t === "state") states.push(m);
  });
  const seat = server.connect(wire.server, { soldier: me, operator: false });
  // What the sim is stepped with, tick by tick: the marks of the client's ticks it ran for the soldier (undefined: one that brought none).
  const stepped: [tick: number, marks: (number | undefined)[]][] = [];
  const step = server.sim.step.bind(server.sim);
  server.sim.step = (commands: CommandSet, actions) => {
    stepped.push([server.steps + 1, stepMarks(commands, me)]);
    step(commands, actions);
  };
  let sent = 0;
  for (let ms = 0; ms < o.seconds * 1000; ms++) {
    // The client, at the server's own beat: the commands for the tick `lead` ahead of the one being made.
    const due = Math.floor(server.time + o.lead);
    while (sent < due) {
      sent++;
      const back = Array.from({ length: Math.min(o.repeats, sent - 1) }, (_, k) => marked(me, sent - 1 - k));
      wire.client.send({ t: "cmd", tick: sent, commands: marked(me, sent), back }, "unreliable");
    }
    wire.advance(1);
    server.advance(0.001);
  }
  return { server, seat, stepped, states, sent, stats: server.commandsOf(seat)!, link: wire };
}


/** What every run must show: each of the client's commands run on its tick or after it, a few a tick at most; no stamp twice; in order. */
function expectOnceInOrder(stepped: readonly [number, (number | undefined)[]][]): number[] {
  const marks: number[] = [];
  for (const [tick, ran] of stepped) {
    expect(ran.length).toBeLessThanOrEqual(CATCH_UP_MOST);
    for (const mark of ran) {
      expect(mark === undefined || (mark <= tick && tick - mark <= LATE_MOST + 16)).toBe(true);
      if (mark !== undefined) marks.push(mark);
    }
  }
  expect(marks.every((m, i) => i === 0 || m > marks[i - 1]!)).toBe(true);
  expect(new Set(marks).size).toBe(marks.length);
  expect(stepped.map(([tick]) => tick)).toEqual(stepped.map((_, i) => i + 1));
  return marks;
}

describe("when a command arrived, as the server tells it", () => {
  /** A server that wakes once a tick, as a dedicated one does, and a command for its next tick that arrives 6 ms into the 15.6 between two wakes. */
  function midway(clock: { now: number } | null) {
    const server = new MatchServer(YARD, clock ? { now: () => clock.now } : {});
    const me = server.players[0]!;
    const wire = loopback<ClientMessage, ServerMessage>();
    const states: StateMessage[] = [];
    wire.client.receive((m) => {
      if (m.t === "state") states.push(m);
    });
    server.connect(wire.server, { soldier: me, operator: false });
    const wake = (): void => {
      if (clock) clock.now += 15.625;
      server.advance(1 / 64);
    };
    for (let i = 0; i < 4; i++) wake();
    if (clock) clock.now += 6;
    wire.client.send({ t: "cmd", tick: server.steps + 1, commands: marked(me, server.steps + 1) }, "unreliable");
    wake();
    return states.at(-1)!;
  }

  test("a host with a clock: to the moment — 6 ms into a tick, the command for the next came 0.6 of a tick early", () => {
    const state = midway({ now: 1000 });
    expect([state.ack, state.of]).toEqual([5, 5]);
    expect(state.lead).toBeCloseTo(1 - 6 / 15.625, 6);
  });

  test("a host without one, woken once a tick: the latest it may have come — no time to spare — so its client errs toward more lead, never less", () => {
    const state = midway(null);
    expect([state.ack, state.of, state.lead]).toEqual([5, 5, 0]);
  });
});

describe("a server behind a link that jitters, loses and reorders", () => {
  test("on a clean link every tick takes its own commands", () => {
    const { stepped, stats } = play({ up: { latency: 30 }, down: { latency: 30 } }, { lead: 3, repeats: 0, seconds: 5 });
    const marks = expectOnceInOrder(stepped);
    // (All but the first ticks, made while the first commands were on their way.)
    expect(stepped.length - marks.length).toBeLessThanOrEqual(3);
    expect(stepped.every(([tick, ran]) => ran.length === 1 && (ran[0] === undefined || ran[0] === tick))).toBe(true);
    expect(stats).toMatchObject({ late: 0, refused: 0, waited: 0, held: 0 });
  });

  test("jitter and loss, as datagrams: no tick takes another's commands, none is taken twice — and with the last three repeated none is lost", () => {
    const o = { up: { latency: 50, jitter: 10, loss: 0.02 }, down: { latency: 50, jitter: 10, loss: 0.02 }, lanes: "datagram", seed: 21 } as const;
    // Lead: the way there (50 ± 10 ms: 3.9 ticks at most) and two ticks for a repeat to make up for a lost message.
    const repeated = play(o, { lead: 6, repeats: 2, seconds: 30 });
    const marks = expectOnceInOrder(repeated.stepped);
    expect(repeated.link.stats.lost).toBeGreaterThan(20);
    expect(repeated.stepped.length - marks.length).toBeLessThanOrEqual(6);
    expect(repeated.stats.held).toBeLessThanOrEqual(6);
    // The same link with nothing repeated: every message lost is a tick given up (the sim holds the last).
    const bare = play(o, { lead: 6, repeats: 0, seconds: 30 });
    expectOnceInOrder(bare.stepped);
    expect(bare.stats.held).toBeGreaterThan(20);
  });

  test("too little lead: commands come after their ticks, are run all the same — the soldier waits a tick for them — and the client is told by how much", () => {
    const { stepped, stats, states, sent } = play({ up: { latency: 60, jitter: 20 }, down: { latency: 10 }, lanes: "datagram", seed: 5 }, { lead: 4, repeats: 2, seconds: 10 });
    const marks = expectOnceInOrder(stepped);
    expect(stats.late).toBeGreaterThan(50);
    expect([stats.held, stats.dropped]).toEqual([0, 0]);
    expect(stats.waited).toBeGreaterThan(20);
    // Every command sent ran but the last few, still on their way.
    expect(sent - marks.length).toBeLessThanOrEqual(8);
    const leads = states.filter((s) => s.lead !== undefined).map((s) => s.lead!);
    // 60 ± 20 ms against 4 ticks (62 ms) of lead: from 1.4 ticks late to 1.4 early.
    expect(Math.min(...leads)).toBeLessThan(-0.8);
    expect(Math.min(...leads)).toBeGreaterThan(-1.6);
    // The states said how far behind the soldier was while it waited.
    expect(states.some((s) => (s.pending ?? 0) > 0)).toBe(true);
  });

  test("a stream that stalls: late bursts are run, in order, caught up a few a tick — nothing is held or dropped", () => {
    const { stepped, stats, link, sent } = play({ up: { latency: 50, loss: 0.02 }, down: { latency: 50 }, seed: 9 }, { lead: 5, repeats: 2, seconds: 30 });
    const marks = expectOnceInOrder(stepped);
    expect(link.stats.resent).toBeGreaterThan(20);
    expect(stats.late).toBeGreaterThan(50);
    expect([stats.held, stats.dropped]).toEqual([0, 0]);
    expect(stats.waited).toBeGreaterThan(50);
    expect(stepped.some(([, ran]) => ran.length === CATCH_UP_MOST)).toBe(true);
    expect(sent - marks.length).toBeLessThanOrEqual(20);
  });
});
