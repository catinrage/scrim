/**
 * A client's hold on states that come as datagrams (net/chain.ts), the frames such states and their
 * acknowledgements travel in (net/wire/), and what the conditioner does to a datagram lane (net/conditions.ts):
 * the small parts of M8b's lane, each by itself.
 */
import { describe, expect, test } from "bun:test";
import { Chain, EARLY_MOST, STUCK_AFTER } from "../src/net/chain";
import { Way } from "../src/net/conditions";
import { loopback } from "../src/net/loopback";
import type { CommandsMessage, StateMessage, WireEvent } from "../src/net/protocol";
import { newSession, pack, unpack } from "../src/net/wire";
import { spareFor, SPARE_MOST } from "../src/server/sending";
import { hashValue } from "../src/sim/hash";

const event = (seq: number): WireEvent => ({ type: "footstep", tick: 1, seq, payload: { soldierId: seq } }) as unknown as WireEvent;
/** State `count` against state `from`, carrying the events numbered `said` and on. */
const state = (count: number, from: number, said = 0, events = 0): StateMessage => ({ t: "state", n: 0, tick: count, step: count, ack: 0, held: 0, patch: null, events: Array.from({ length: events }, (_, i) => event(said + i)), count, said, from });

/** A chain, and what it has handed out so far: each state's number, and the events' numbers. */
function chain() {
  const c = new Chain();
  const taken: number[] = [];
  const heard: number[] = [];
  const take = (m: StateMessage): void =>
    c.take(m, (s) => {
      taken.push(s.count!);
      for (const e of s.events) heard.push(e.seq);
    });
  return { c, taken, heard, take };
}

describe("a client's hold on its states", () => {
  test("a state is taken when the client holds its base or any state since; one no newer than it holds is dropped", () => {
    // Arrange
    const { c, taken, take } = chain();

    // Act: 1 and 2 in order; 3 is lost; 4 and 5 are against 2; then 3 comes late, and 5 again.
    for (const m of [state(1, 0), state(2, 1), state(4, 2), state(5, 2), state(3, 2), state(5, 2)]) take(m);

    // Assert
    expect(taken).toEqual([1, 2, 4, 5]);
    expect([c.have, c.skipped, c.stale, c.waiting]).toEqual([5, 1, 2, 0]);
  });

  test("one whose base is not here yet waits for it, and is taken as it comes — the oldest that fits first", () => {
    const { c, taken, take } = chain();
    take(state(1, 0));
    // 2 goes by the reliable lane and is late; 3 and 4 stand to it, and overtake it.
    take(state(4, 2));
    take(state(3, 2));
    expect(taken).toEqual([1]);
    expect(c.waiting).toBe(2);
    take(state(2, 1));
    expect(taken).toEqual([1, 2, 3, 4]);
    expect([c.have, c.waiting, c.skipped]).toEqual([4, 0, 0]);
  });

  test("a state that has waited while others arrived waits for one that was lost: the client says so, until one it can take sets it going", () => {
    const { c, taken, take } = chain();
    take(state(1, 0));
    // 2 is lost; 3, 4 … stand to 2, each to the one before.
    take(state(3, 2));
    expect(c.stuck).toBe(false);
    for (let k = 4; k < 4 + STUCK_AFTER; k++) take(state(k, k - 1));
    expect(c.stuck).toBe(true);
    // No more wait than are kept, the newest ones.
    for (let k = 6; k < 30; k++) take(state(k, k - 1));
    expect(c.waiting).toBe(EARLY_MOST);
    // The server hears, and makes one against what the client holds: it is taken, and what waited is behind it.
    take(state(30, 1));
    expect(taken).toEqual([1, 30]);
    expect([c.stuck, c.waiting, c.skipped]).toEqual([false, 0, 28]);
  });

  test("a whole state stands to nothing; a state that says no number is the one after the last, against it", () => {
    const { c, taken, take } = chain();
    take({ t: "state", n: 2, tick: 9, step: 9, ack: 0, held: 0, snapshot: {} as never, events: [], count: 7, said: 0 });
    expect(c.have).toBe(7);
    const { count: _count, from: _from, said: _said, ...plain } = state(0, 0);
    c.take(plain, (s) => void taken.push(s.count ?? -1));
    expect(c.have).toBe(8);
    expect(taken).toEqual([7, -1]);
  });

  test("events are heard once and in order: what a state brings again is left out, and what comes after a gap waits to be sent again", () => {
    const { c, heard, take } = chain();
    // 1 brings events 0–2; 2 brings 1–4 (two of them again); 3 is lost with events 5–6; 4 brings 7–8 only.
    take(state(1, 0, 0, 3));
    take(state(2, 1, 1, 4));
    take(state(4, 2, 7, 2));
    expect(heard).toEqual([0, 1, 2, 3, 4]);
    expect([c.heard, c.gaps]).toEqual([5, 1]);
    // The server hears that 5 is still waited for, and sends from there.
    take(state(5, 4, 5, 5));
    expect(heard).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(c.heard).toBe(10);
    // A state that brings nothing new of them brings none.
    take(state(6, 5, 8, 2));
    expect(heard.length).toBe(10);
  });
});

describe("the frames of states as datagrams", () => {
  test("a numbered state comes back as it was sent, key for key — and is a few bytes more than the next one of a stream", () => {
    // Arrange
    const loose: StateMessage = { t: "state", n: 0, tick: 70_000, step: 70_000, ack: 70_001, held: 3, of: 70_002, lead: 2.5, patch: { o: { tick: 70_000 } }, events: [], count: 69_000, said: 41_000, from: 68_995 };
    const sure: StateMessage = { t: "state", n: 12, tick: 9, step: 9, ack: 9, held: 0, patch: null, events: [], answers: [{ seq: 1 }], you: 4, count: 8, said: 2, from: 3 };

    // Act
    const bytes = pack(loose);
    const back = unpack<StateMessage>(bytes);
    const session = newSession();
    const reading = newSession();
    const next = unpack<StateMessage>(pack(sure, session), undefined, reading);

    // Assert
    expect(back.message).toEqual(loose);
    expect(Object.keys(back.message!)).toEqual(Object.keys(loose));
    expect(hashValue(back.message)).toBe(hashValue(loose));
    expect(next.message).toEqual(sure);
    expect(hashValue(next.message)).toBe(hashValue(sure));
    // (A reliable one leaves the next of its lane to stand to; a datagram none.)
    expect([session.n, reading.n, session.step]).toEqual([12, 12, 9]);
    const { count: _c, said: _s, from: _f, ...plain } = loose;
    expect(bytes.length - pack({ ...plain, n: 70_000 }).length).toBeLessThan(8);
    expect(bytes.length).toBeLessThan(30);
  });

  test("a state whose counts are none — a base after itself, a number that is no count — still travels, as the value it is", () => {
    for (const odd of [{ count: 3, from: 4 }, { from: 2 }, { count: -1 }, { said: 1.5 }, { count: "7" }]) {
      const m = { t: "state", n: 0, tick: 1, step: 1, ack: 1, held: 0, patch: null, events: [], ...odd };
      expect(unpack(pack(m)).message).toEqual(m);
    }
  });

  test("commands that say what the client holds come back as they were sent, and cost four bytes or so", () => {
    const plain: CommandsMessage = { t: "cmd", tick: 5000, commands: [[3, { moveX: 1, moveY: 0, aimAngle: 0.5, aimDist: 4, buttons: 1, slot: 0 }]], seen: 4996.5 };
    for (const holds of [{ have: 4990, heard: 812, lost: 14 }, { have: 4990, heard: 812, lost: 0, waits: true as const }, { have: 0, heard: 0, lost: 0 }]) {
      const m: CommandsMessage = { ...plain, ...holds };
      const bytes = pack(m);
      expect(unpack<CommandsMessage>(bytes).message).toEqual(m);
      expect(Object.keys(unpack<CommandsMessage>(bytes).message!)).toEqual(Object.keys(m));
      expect(bytes.length - pack(plain).length).toBeLessThanOrEqual(5);
    }
    // One that says only a part of it, or what is no count, travels as the value it is.
    for (const odd of [{ have: 3 }, { have: 3, heard: 1, lost: -1 }, { have: 3, heard: 1, lost: 0, waits: false }]) expect(unpack(pack({ ...plain, ...odd })).message).toEqual({ ...plain, ...odd });
  });
});

describe("a way that carries datagrams", () => {
  test("loses the share it is told to, and may lose nothing of the stream beside it", () => {
    // Arrange
    const counts = { lost: 0, resent: 0 };
    const way = new Way({ latency: 20, loss: 0.1, streamLoss: 0 }, "datagram", 100, 7, counts);

    // Act: two thousand of each lane.
    let gone = 0;
    let late = 0;
    for (let t = 0; t < 2000; t++) {
      if (way.schedule(t, "unreliable") === null) gone++;
      if (way.schedule(t, "reliable")! > t + 20) late++;
    }

    // Assert
    expect(gone / 2000).toBeGreaterThan(0.07);
    expect(gone / 2000).toBeLessThan(0.13);
    expect([late, counts.resent, counts.lost]).toEqual([0, 0, gone]);
  });

  test("delivers some datagrams twice, on a loopback that is told to: the second a moment after the first", () => {
    const link = loopback<string, string>({ up: { latency: 10, jitter: 4, duplicate: 0.25 }, lanes: "datagram", datagrams: true, seed: 3 });
    const got: string[] = [];
    link.server.receive((m) => void got.push(m));
    for (let i = 0; i < 400; i++) {
      link.client.send(`m${i}`, "unreliable");
      link.advance(1);
    }
    link.advance(100);
    const twice = got.length - new Set(got).size;
    expect(new Set(got).size).toBe(400);
    expect(twice).toBeGreaterThan(60);
    expect(twice).toBeLessThan(140);
    // Its ends say their unreliable lane is one of its own; a loopback that was not told says nothing.
    expect([link.client.datagrams, link.server.datagrams, loopback().server.datagrams]).toEqual([true, true, false]);
  });
});

describe("the states a server makes its patches further back by, for a link that loses", () => {
  test("none for a link that loses nothing; as many as make a longer run of losses rare; never more than the most", () => {
    expect([0, 0.0001, 0.001, 0.005, 0.02, 0.03, 0.05, 0.2, 0.9].map(spareFor)).toEqual([0, 0, 1, 1, 2, 2, 3, SPARE_MOST, SPARE_MOST]);
  });
});
