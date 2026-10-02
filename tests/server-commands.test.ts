/**
 * A client's commands on the server (server/command-buffer.ts,
 * server/match-server.ts; docs/plan M8.3): each is for a tick, and is taken
 * as that tick is made — once, in order, on time or not at all — however the
 * link brought the messages: late, twice, out of order, or not at all.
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
import { AHEAD_MOST, CommandBuffer } from "../src/server/command-buffer";
import { MatchServer } from "../src/server/match-server";
import { idleCommand } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";

const YARD: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [0, 0], seed: 4, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } } };

/** The commands of tick `tick`, marked with it: what was taken says which tick it was sent for. */
const marked = (id: number, tick: number): TickCommands => [[id, { ...idleCommand(), aimDist: tick }]];
const markOf = (commands: TickCommands | null): number | undefined => commands?.[0]?.[1].aimDist;

describe("the buffer alone", () => {
  test("whatever the order, the copies and the gaps: a tick takes the commands stamped for it or none, and none is taken twice", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = new Rng(seed);
      const buffer = new CommandBuffer();
      /** Messages on their way: when each arrives (in ticks), and what it carries. */
      const flying: { at: number; tick: number; back: number }[] = [];
      const taken: number[] = [];
      let late = 0;
      let began = false;
      for (let now = 1; now <= 400; now++) {
        // The client sends this tick's commands a few ticks ahead, with up to three repeats; the link delays each by
        // 0..6 ticks, loses one in five and sends one in ten twice.
        const tick = now + 3;
        if (!rng.chance(0.2)) {
          const copies = rng.chance(0.1) ? 2 : 1;
          for (let c = 0; c < copies; c++) flying.push({ at: now + rng.int(0, 7), tick, back: rng.int(0, 4) });
        }
        for (let i = flying.length - 1; i >= 0; i--) {
          const m = flying[i]!;
          if (m.at > now) continue;
          flying.splice(i, 1);
          const back = Array.from({ length: m.back }, (_, k) => marked(1, m.tick - 1 - k));
          buffer.put(m.tick, marked(1, m.tick), back, now - 0.5);
          began = true;
        }
        const got = markOf(buffer.take(now));
        // Its own, or none.
        expect(got === undefined || got === now).toBe(true);
        if (got !== undefined) taken.push(got);
        else if (began) late++;
        expect(buffer.depth).toBeLessThanOrEqual(AHEAD_MOST);
      }
      // In order, each once.
      expect(taken.every((t, i) => i === 0 || t > taken[i - 1]!)).toBe(true);
      expect(new Set(taken).size).toBe(taken.length);
      // Most made it (three ticks of lead against up to six of delay and a fifth lost), and the rest were held.
      expect(taken.length).toBeGreaterThan(200);
      expect(buffer.held).toBe(late);
      expect(buffer.ack).toBe(taken.at(-1)!);
    }
  });

  test("a tick is made once and in order: asking again, or for an earlier one, is an error", () => {
    const buffer = new CommandBuffer();
    buffer.put(2, marked(1, 2), [], 0);
    expect(buffer.take(1)).toBeNull();
    expect(markOf(buffer.take(2))).toBe(2);
    expect(() => buffer.take(2)).toThrow("made once");
    expect(() => buffer.take(1)).toThrow("made once");
    // The same commands again, after their tick: a copy, not late ones, and nothing is kept of them.
    buffer.put(2, marked(1, 2), [marked(1, 1)], 2);
    expect([buffer.copies, buffer.late, buffer.depth]).toEqual([1, 1, 0]);
    expect(buffer.take(3)).toBeNull();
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
    // A watcher's ticks are not held: nothing of its ever came.
    const watcher = new CommandBuffer();
    watcher.take(1);
    expect(watcher.held).toBe(0);
    // A client's first commands of all, come after their tick: no tick was held for it yet, and it hears how late it is.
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
  // What the sim is stepped with, tick by tick: the mark of the command it took for the soldier (undefined: none).
  const stepped: [tick: number, mark: number | undefined][] = [];
  const step = server.sim.step.bind(server.sim);
  server.sim.step = (commands: CommandSet, actions) => {
    stepped.push([server.steps + 1, commands.get(me)?.aimDist]);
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

/** What every run must show: each tick stepped with the commands stamped for it or with none; no stamp twice; in order. */
function expectOnceInOrder(stepped: readonly [number, number | undefined][]): number[] {
  const marks: number[] = [];
  for (const [tick, mark] of stepped) {
    expect(mark === undefined || mark === tick).toBe(true);
    if (mark !== undefined) marks.push(mark);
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
    expect(stats).toMatchObject({ late: 0, refused: 0 });
  });

  test("jitter and loss, as datagrams: no tick takes another's commands, none is taken twice — and with the last three repeated none is lost", () => {
    const o = { up: { latency: 50, jitter: 10, loss: 0.02 }, down: { latency: 50, jitter: 10, loss: 0.02 }, lanes: "datagram", seed: 21 } as const;
    // Lead: the way there (50 ± 10 ms: 3.9 ticks at most) and two ticks for a repeat to make up for a lost message.
    const repeated = play(o, { lead: 6, repeats: 2, seconds: 30 });
    const marks = expectOnceInOrder(repeated.stepped);
    expect(repeated.link.stats.lost).toBeGreaterThan(20);
    expect(repeated.stepped.length - marks.length).toBeLessThanOrEqual(6);
    expect(repeated.stats.held).toBeLessThanOrEqual(6);
    // The same link with nothing repeated: every message lost is a tick held.
    const bare = play(o, { lead: 6, repeats: 0, seconds: 30 });
    expectOnceInOrder(bare.stepped);
    expect(bare.stats.held).toBeGreaterThan(20);
  });

  test("too little lead: commands come after their ticks, are dropped, and the client is told by how much", () => {
    const { stepped, stats, states } = play({ up: { latency: 60, jitter: 20 }, down: { latency: 10 }, lanes: "datagram", seed: 5 }, { lead: 4, repeats: 2, seconds: 10 });
    expectOnceInOrder(stepped);
    expect(stats.late).toBeGreaterThan(50);
    expect(stats.held).toBeGreaterThanOrEqual(stats.late);
    const leads = states.filter((s) => s.lead !== undefined).map((s) => s.lead!);
    // 60 ± 20 ms against 4 ticks (62 ms) of lead: from 1.4 ticks late to 1.4 early.
    expect(Math.min(...leads)).toBeLessThan(-0.8);
    expect(Math.min(...leads)).toBeGreaterThan(-1.6);
    // (The last states are still on their way.)
    expect(stats.held - states.at(-1)!.held).toBeLessThanOrEqual(2);
  });

  test("a stream that stalls: late bursts are dropped whole, in order all the same", () => {
    const { stepped, stats, link } = play({ up: { latency: 50, loss: 0.02 }, down: { latency: 50 }, seed: 9 }, { lead: 5, repeats: 2, seconds: 30 });
    expectOnceInOrder(stepped);
    expect(link.stats.resent).toBeGreaterThan(20);
    expect(stats.late).toBeGreaterThan(50);
  });
});
