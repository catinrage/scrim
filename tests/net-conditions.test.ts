/**
 * A link that takes time (net/conditions.ts, net/loopback.ts; docs/plan
 * M8.9): latency, jitter and loss, each way its own, on the loopback's own
 * clock — and the two things a transport makes of a loss: a stream stalls,
 * datagrams lose.
 */
import { describe, expect, test } from "bun:test";
import { loopback, type LoopbackOptions } from "../src/net/loopback";

interface Note {
  readonly n: number;
}

/** A link with every arrival logged at the link's own time. */
function timed(options: LoopbackOptions) {
  const link = loopback<Note, Note>(options);
  const up: [n: number, at: number][] = [];
  const down: [n: number, at: number][] = [];
  link.server.receive((m) => void up.push([m.n, link.now]));
  link.client.receive((m) => void down.push([m.n, link.now]));
  /** `ms` pass, a millisecond at a time. */
  const pass = (ms: number): void => {
    for (let i = 0; i < ms; i++) link.advance(1);
  };
  return { link, up, down, pass };
}

describe("a loopback that takes time", () => {
  test("a message arrives after its way's latency, not inside `send`; each way has its own", () => {
    const { link, up, down, pass } = timed({ up: { latency: 30 }, down: { latency: 80 } });
    link.client.send({ n: 1 });
    link.server.send({ n: 2 });
    expect([up, down]).toEqual([[], []]);
    expect(link.waiting).toBe(2);
    pass(29);
    expect(up).toEqual([]);
    pass(1);
    expect(up).toEqual([[1, 30]]);
    pass(49);
    expect(down).toEqual([]);
    pass(1);
    expect(down).toEqual([[2, 80]]);
    expect([link.now, link.waiting]).toEqual([80, 0]);
  });

  test("with one way given, the other takes no time — and still waits for the clock", () => {
    const { link, up, pass } = timed({ down: { latency: 50 } });
    link.client.send({ n: 1 });
    expect(up).toEqual([]);
    pass(1);
    expect(up).toEqual([[1, 1]]);
  });

  test("jitter: each message takes its latency give or take, and on a stream none overtakes another", () => {
    const { link, up, pass } = timed({ up: { latency: 50, jitter: 20 }, seed: 7 });
    for (let n = 0; n < 200; n++) {
      link.client.send({ n }, n % 2 === 0 ? "unreliable" : "reliable");
      pass(4);
    }
    pass(200);
    expect(up.map(([n]) => n)).toEqual(Array.from({ length: 200 }, (_, n) => n));
    const took = up.map(([n, at]) => at - n * 4);
    expect(Math.min(...took)).toBeGreaterThanOrEqual(30);
    // (Held up behind a slower one before it, a message may take a little longer than its own draw.)
    expect(Math.max(...took)).toBeLessThanOrEqual(71);
    expect(Math.max(...took) - Math.min(...took)).toBeGreaterThan(25);
  });

  test("a stream loses nothing: a lost message is sent again, comes late, and holds up what follows", () => {
    const { link, up, pass } = timed({ up: { latency: 40, loss: 0.1 }, down: { latency: 40 }, seed: 3 });
    for (let n = 0; n < 400; n++) {
      link.client.send({ n }, "unreliable");
      pass(16);
    }
    pass(500);
    expect(up.map(([n]) => n)).toEqual(Array.from({ length: 400 }, (_, n) => n));
    expect(link.stats.lost).toBe(0);
    expect(link.stats.resent).toBeGreaterThan(20);
    const took = up.map(([n, at]) => at - n * 16);
    // Sent again after a round trip and RESEND_AFTER: 40 + (80 + 50) ms.
    expect(Math.max(...took)).toBe(170);
    // What was sent behind a lost one waited for it: more arrive late than were lost.
    expect(took.filter((t) => t > 41).length).toBeGreaterThan(link.stats.resent * 3);
  });

  test("datagrams: a lost command is gone and one may overtake another; the reliable lane is a stream beside them", () => {
    const { link, up, pass } = timed({ up: { latency: 40, jitter: 30, loss: 0.2 }, lanes: "datagram", seed: 11 });
    const lane = (n: number): "reliable" | "unreliable" => (n % 4 === 0 ? "reliable" : "unreliable");
    for (let n = 0; n < 400; n++) {
      link.client.send({ n }, lane(n));
      pass(5);
    }
    pass(1000);
    const got = up.map(([n]) => n);
    const reliable = got.filter((n) => lane(n) === "reliable");
    const loose = got.filter((n) => lane(n) === "unreliable");
    expect(reliable).toEqual(Array.from({ length: 100 }, (_, i) => i * 4));
    expect(loose.length).toBeLessThan(270);
    expect(loose.length).toBe(300 - link.stats.lost);
    expect(new Set(loose).size).toBe(loose.length);
    expect(loose.some((n, i) => i > 0 && n < loose[i - 1]!)).toBe(true);
  });

  test("the same seed gives the same link; `flush` hands over all that is on its way at once (a hello)", () => {
    const run = (seed: number): number[] => {
      const { link, up, pass } = timed({ up: { latency: 20, jitter: 15, loss: 0.3 }, lanes: "datagram", seed });
      for (let n = 0; n < 50; n++) {
        link.client.send({ n }, "unreliable");
        pass(3);
      }
      pass(100);
      return up.map(([n, at]) => n * 1000 + at);
    };
    expect(run(5)).toEqual(run(5));
    expect(run(5)).not.toEqual(run(6));
    const { link, down } = timed({ down: { latency: 500 } });
    link.server.send({ n: 1 });
    link.server.send({ n: 2 });
    expect(link.flush()).toBe(2);
    expect(down.map(([n]) => n)).toEqual([1, 2]);
  });

  test("closing drops what is on its way; a link that takes no time is as it was", () => {
    const { link, up, pass } = timed({ up: { latency: 10 } });
    link.client.send({ n: 1 });
    link.server.close();
    pass(20);
    expect(up).toEqual([]);
    const plain = loopback<Note, Note>();
    expect(plain.advance(100)).toBe(0);
    expect(plain.now).toBe(0);
  });
});
