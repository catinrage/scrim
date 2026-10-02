/**
 * A link with a lane of its own for what may be lost (net/lane.ts), its two real ends in one process
 * (net/lane-loopback.ts): how the lane comes up and falls back, what it counts, what it does with a datagram that is
 * too large, a client that roams — and what it does with a stranger's datagrams: nothing.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { DATAGRAM_MOST, LANE, PROBE_SIZE, readDatagram, TOKEN_MOST, writeDatagram } from "../src/net/lane";
import { laneLoopback, type LaneLoopback, type LaneLoopbackOptions } from "../src/net/lane-loopback";
import type { Lane } from "../src/net/link";

type Msg = { t: string; i?: number; pad?: string };

/** A lane's link with both ends listening: what each end was handed, with the lane it came on. */
function linked(options: LaneLoopbackOptions = {}) {
  const link = laneLoopback<Msg, Msg>(options);
  const atClient: [Msg, Lane][] = [];
  const atServer: [Msg, Lane][] = [];
  link.client.receive((m, lane) => void atClient.push([m, lane]));
  link.server.receive((m, lane) => void atServer.push([m, lane]));
  // The server's hello goes through: the client may ask for the lane.
  link.server.send({ t: "hello" });
  link.flush();
  return { link, atClient, atServer };
}

/** `ms` pass, a millisecond at a time. */
function run(link: LaneLoopback<Msg, Msg>, ms: number, each?: (t: number) => void): void {
  for (let t = 0; t < ms; t++) {
    each?.(t);
    link.advance(1);
  }
}

const numbers = (got: readonly [Msg, Lane][], lane: Lane): number[] => got.filter(([m, on]) => m.t === "m" && on === lane).map(([m]) => m.i!);

describe("a link with a lane of its own", () => {
  test("comes up once a probe is answered: the client speaks first, and from then on the unreliable lane travels as datagrams, the reliable one on the stream", () => {
    // Arrange
    const { link, atClient, atServer } = linked({ up: { latency: 20 }, down: { latency: 20 } });
    expect([link.client.datagrams, link.server.datagrams]).toEqual([false, false]);

    // Act: what is sent before the lane is up goes by the stream; then the lane comes up; then both lanes are used.
    link.client.send({ t: "m", i: 0 }, "unreliable");
    run(link, 200);
    expect([link.client.datagrams, link.server.datagrams]).toEqual([true, true]);
    const before = { ...link.stats };
    for (let i = 1; i <= 5; i++) {
      link.client.send({ t: "m", i }, "unreliable");
      link.server.send({ t: "m", i }, "unreliable");
      link.server.send({ t: "r", i });
      link.advance(16);
    }
    run(link, 100);

    // Assert: everything arrived on the lane it was sent on, the hello first; five datagrams each way carried the five.
    expect(numbers(atServer, "unreliable")).toEqual([0, 1, 2, 3, 4, 5]);
    expect(numbers(atClient, "unreliable")).toEqual([1, 2, 3, 4, 5]);
    expect(atClient.filter(([, lane]) => lane === "reliable").map(([m]) => m.t)).toEqual(["hello", "r", "r", "r", "r", "r"]);
    expect([link.stats.up - before.up, link.stats.down - before.down]).toEqual([5, 5]);
    // Nothing of the lane's own talk is handed on.
    expect([...atClient, ...atServer].some(([m]) => m.t === "lane")).toBe(false);
    // The server sends to where the client's datagrams came from, and nowhere else.
    expect(link.server.address).toEqual({ address: "10.0.0.2", port: 50000 });
    expect(link.strays.size).toBe(0);
  });

  test("a network that lets no datagram through: the client's probes go unanswered, it stays on the stream and is told; nothing is lost", () => {
    const { link, atClient, atServer } = linked({ blocked: true, up: { latency: 30 }, down: { latency: 30 } });
    run(link, 4000, (t) => {
      if (t % 16 !== 0) return;
      link.client.send({ t: "m", i: t / 16 }, "unreliable");
      link.server.send({ t: "m", i: t / 16 }, "unreliable");
    });
    run(link, 100);
    // Every message arrived, in order (a stream loses nothing), and both ends say what they are on.
    expect(numbers(atServer, "unreliable")).toEqual(Array.from({ length: 250 }, (_, i) => i));
    expect(numbers(atClient, "unreliable")).toEqual(Array.from({ length: 250 }, (_, i) => i));
    expect([link.client.datagrams, link.server.datagrams, link.client.lane().datagrams]).toEqual([false, false, false]);
    expect(Number.isNaN(link.client.lane().lossIn)).toBe(true);
    // It probed — every quarter of a second for three seconds, then slowly — and nothing ever came back.
    expect(link.stats.up).toBeGreaterThanOrEqual(12);
    expect(link.stats.up).toBeLessThan(16);
    expect([link.stats.reachedServer, link.stats.down]).toEqual([0, 0]);
    // The way opens: the next probe is answered, and the lane is up.
    link.block(false);
    run(link, LANE.PROBE_SLOWLY + 200);
    expect([link.client.datagrams, link.server.datagrams]).toEqual([true, true]);
  });

  test("a lane that goes silent falls back to the stream on both ends, and comes back when the way does", () => {
    const { link, atClient, atServer } = linked({ up: { latency: 10 }, down: { latency: 10 } });
    run(link, 300);
    expect(link.server.datagrams).toBe(true);
    // The datagrams stop getting through, while both ends keep talking.
    link.block(true);
    let i = 0;
    const talk = (t: number): void => {
      if (t % 16 !== 0) return;
      link.client.send({ t: "m", i }, "unreliable");
      link.server.send({ t: "m", i }, "unreliable");
      i++;
    };
    run(link, LANE.SILENT + 500, talk);
    expect([link.client.datagrams, link.server.datagrams]).toEqual([false, false]);
    // What was sent as datagrams meanwhile is lost; what was sent after the fall arrives, by the stream.
    const lost = i - numbers(atServer, "unreliable").length;
    expect(lost).toBeGreaterThan(100);
    expect(lost).toBeLessThan(200);
    const then = i;
    run(link, 500, talk);
    run(link, 30);
    expect(numbers(atServer, "unreliable").slice(-(i - then))).toEqual(Array.from({ length: i - then }, (_, k) => then + k));
    expect(numbers(atClient, "unreliable").slice(-(i - then))).toEqual(Array.from({ length: i - then }, (_, k) => then + k));
    // The way comes back: a probe is answered within a few seconds, and the lane is up again.
    link.block(false);
    run(link, LANE.PROBE_FOR + LANE.PROBE_SLOWLY, talk);
    expect([link.client.datagrams, link.server.datagrams]).toEqual([true, true]);
  });

  test("a server with no lane says so: the client asks once, sends no datagram, and plays on the stream", () => {
    const { link, atServer } = linked({ none: true });
    run(link, 3000, (t) => void (t % 100 === 0 && link.client.send({ t: "m", i: t / 100 }, "unreliable")));
    expect(numbers(atServer, "unreliable").length).toBe(30);
    expect([link.client.datagrams, link.stats.up]).toEqual([false, 0]);
  });

  test("each end knows what share of the other's datagrams never came, and of its own", () => {
    // Arrange: a tenth lost on the way up, a fifth on the way down; the stream loses nothing.
    const { link } = linked({ up: { latency: 20 }, down: { latency: 20 }, datagramsUp: { latency: 20, jitter: 5, loss: 0.1 }, datagramsDown: { latency: 20, jitter: 5, loss: 0.2 } });
    run(link, 1000);
    expect(link.server.datagrams).toBe(true);

    // Act: both ends talk 64 times a second for twenty seconds.
    const seen = { in: [] as number[], out: [] as number[], serverIn: [] as number[], serverOut: [] as number[] };
    run(link, 20_000, (t) => {
      if (t % 16 === 0) {
        link.client.send({ t: "m", i: t }, "unreliable");
        link.server.send({ t: "m", i: t }, "unreliable");
      }
      if (t % 1000 !== 999 || t < 3000) return;
      seen.in.push(link.client.lane().lossIn);
      seen.out.push(link.client.lane().lossOut);
      seen.serverIn.push(link.server.lane().lossIn);
      seen.serverOut.push(link.server.lane().lossOut);
    });

    // Assert: the means are the link's own shares, each seen from both ends.
    const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean(seen.in)).toBeGreaterThan(0.15);
    expect(mean(seen.in)).toBeLessThan(0.25);
    expect(mean(seen.out)).toBeGreaterThan(0.06);
    expect(mean(seen.out)).toBeLessThan(0.14);
    expect(mean(seen.serverIn)).toBeGreaterThan(0.06);
    expect(mean(seen.serverIn)).toBeLessThan(0.14);
    expect(mean(seen.serverOut)).toBeGreaterThan(0.15);
    expect(mean(seen.serverOut)).toBeLessThan(0.25);
    expect(link.client.datagrams).toBe(true);
  });

  test("a message that does not fit a datagram goes by the stream, as one more of the unreliable lane", () => {
    const { link, atClient } = linked();
    run(link, 300);
    const before = link.stats.down;
    link.server.send({ t: "m", i: 1, pad: "x".repeat(DATAGRAM_MOST - 40) }, "unreliable");
    link.server.send({ t: "m", i: 2, pad: "x".repeat(DATAGRAM_MOST) }, "unreliable");
    link.server.send({ t: "m", i: 3 }, "unreliable");
    run(link, 10);
    expect(numbers(atClient, "unreliable").sort()).toEqual([1, 2, 3]);
    expect(link.stats.down - before).toBe(2);
    expect(link.server.lane().large).toBe(1);
    expect(link.stats.downBytes).toBeLessThan(DATAGRAM_MOST + 400);
  });

  test("a client whose address changes is followed: the server sends to where the newest valid datagram came from", () => {
    const { link, atClient, atServer } = linked({ up: { latency: 15 }, down: { latency: 15 } });
    run(link, 300);
    let i = 0;
    const talk = (t: number): void => {
      if (t % 16 !== 0) return;
      link.client.send({ t: "m", i }, "unreliable");
      link.server.send({ t: "m", i }, "unreliable");
      i++;
    };
    run(link, 1000, talk);
    // It roams: another address, another port.
    link.roam({ address: "192.0.2.77", port: 61000 });
    run(link, 2000, talk);

    // Assert: nothing the client sent was lost; of what the server sent, only what was on its way to the old address.
    expect(numbers(atServer, "unreliable")).toEqual(Array.from({ length: i }, (_, k) => k));
    const got = numbers(atClient, "unreliable");
    expect(i - got.length).toBeLessThan(4);
    expect(got.at(-1)).toBe(i - 1);
    expect(link.server.address).toEqual({ address: "192.0.2.77", port: 61000 });
    expect(link.server.moved).toBe(1);
    expect([link.client.datagrams, link.server.datagrams]).toEqual([true, true]);
  });
});

describe("a stranger's datagrams", () => {
  /** A lane that is up, with both ends talking; `quiet()` lets what flies land. */
  function live(seed: number) {
    const made = linked({ seed });
    const { link, atClient, atServer } = made;
    run(link, 300);
    for (let i = 0; i < 20; i++) {
      link.client.send({ t: "m", i }, "unreliable");
      link.server.send({ t: "m", i }, "unreliable");
      link.advance(16);
    }
    return { ...made, snapshot: () => JSON.stringify([atClient.length, atServer.length, link.server.address, link.server.moved, link.client.datagrams, link.server.datagrams, link.stats.down, [...link.strays.keys()]]) };
  }
  const stranger = (rng: Rng) => ({ address: `198.51.100.${rng.int(1, 255)}`, port: rng.int(1024, 65535) });

  test("bytes that are anything at all — any length, any first byte, any token — change nothing, are answered by nothing, and throw nothing", () => {
    const rng = new Rng(0xbad);
    const { link, snapshot } = live(1);
    const before = snapshot();
    const strangers = link.hub.counts.strangers;
    let sent = 0;
    for (let round = 0; round < 4000; round++) {
      const size = rng.chance(0.2) ? rng.int(0, 24) : rng.chance(0.1) ? rng.int(DATAGRAM_MOST - 4, DATAGRAM_MOST + 400) : rng.int(0, 200);
      const bytes = new Uint8Array(size);
      for (let k = 0; k < size; k++) bytes[k] = rng.int(0, 256);
      // (Half of them say they are a lane's, of some kind going some way: only the token is a guess.)
      if (size > 0 && rng.chance(0.5)) bytes[0] = 0xa0 | rng.int(0, 16);
      link.inject(bytes, stranger(rng));
      link.injectDown(bytes.slice());
      sent++;
    }
    link.advance(50);
    expect(snapshot()).toBe(before);
    expect(link.hub.counts.strangers - strangers).toBe(sent);
    expect(link.client.lane().bad).toBe(sent);
    expect(link.strays.size).toBe(0);
  });

  test("a probe with a token nobody has is not answered: nothing is ever sent to an address that has not shown the token", () => {
    const rng = new Rng(7);
    const { link, snapshot } = live(2);
    const before = snapshot();
    for (let k = 0; k < 2000; k++) {
      const token = 1 + Math.floor(rng.next() * (TOKEN_MOST - 1));
      link.inject(writeDatagram(1, false, token, 1 + k, null, null, PROBE_SIZE)!, stranger(rng));
    }
    expect(snapshot()).toBe(before);
    expect(link.strays.size).toBe(0);
  });

  test("a datagram heard on the way and sent again — as it was, cut short, or from elsewhere — is dropped: its number was seen", () => {
    const rng = new Rng(11);
    // Arrange: every datagram the client's socket sends is kept, as one who listens on the way would.
    const made = linked({ seed: 3 });
    const { link, atServer } = made;
    run(link, 300);
    const heard: Uint8Array[] = [];
    const hub = link.hub as unknown as { datagram(bytes: Uint8Array, from: unknown): void };
    const real = hub.datagram.bind(link.hub);
    hub.datagram = (bytes, from) => {
      heard.push(bytes.slice());
      real(bytes, from);
    };
    for (let i = 0; i < 40; i++) {
      link.client.send({ t: "m", i }, "unreliable");
      link.advance(16);
    }
    hub.datagram = real;
    expect(heard.length).toBeGreaterThanOrEqual(40);
    const before = JSON.stringify([atServer.length, link.server.address, link.server.moved, link.stats.down]);
    const again = link.server.lane().again;

    // Act: each of them again from another address, then every prefix of one, then one with its payload turned.
    for (const bytes of heard) link.inject(bytes, stranger(rng));
    const one = heard.at(-1)!;
    for (let cut = 0; cut < one.length; cut++) link.inject(one.subarray(0, cut), stranger(rng));
    const turned = one.slice();
    turned[turned.length - 1] = turned[turned.length - 1]! ^ 0xff;
    link.inject(turned, stranger(rng));

    // Assert: nothing was handed on, the server did not move, nothing was sent to anybody.
    expect(JSON.stringify([atServer.length, link.server.address, link.server.moved, link.stats.down])).toBe(before);
    expect(link.server.lane().again - again).toBeGreaterThanOrEqual(heard.length);
    expect(link.strays.size).toBe(0);
    // And the lane goes on: the client's next datagram is taken.
    link.client.send({ t: "m", i: 99 }, "unreliable");
    link.advance(5);
    expect(atServer.at(-1)![0]).toEqual({ t: "m", i: 99 });
  });

  test("one who has the token (it listened on the way) gets an answer no longer than its probe, once, and the server goes back to its client with that one's next datagram", () => {
    const { link, atClient } = live(4);
    const token = link.server.key;
    const thief = { address: "203.0.113.9", port: 4444 };
    // A probe of its own, with a number ahead of the client's: answered there, once — sent again, not.
    const probe = writeDatagram(1, false, token, 5000, null, null, PROBE_SIZE)!;
    link.inject(probe, thief);
    link.inject(probe, thief);
    const got = link.strays.get("203.0.113.9:4444")!;
    expect(got.length).toBe(1);
    expect(got[0]!.length).toBeLessThanOrEqual(probe.length);
    expect(link.server.address).toEqual(thief);
    // A probe shorter than a probe is, with a number of its own, is not answered at all.
    link.inject(writeDatagram(1, false, token, 5001, null, null)!, thief);
    expect(link.strays.get("203.0.113.9:4444")!.length).toBe(1);
    // The client's own datagrams are older than the thief's number: the server stays where the newest came from…
    link.server.send({ t: "m", i: 500 }, "unreliable");
    expect(link.strays.get("203.0.113.9:4444")!.length).toBe(2);
    // …until the client has gone past it (here: at once, by one of its own with a later number): then it is followed again.
    const client = link.client as unknown as { numbered: number };
    client.numbered = 6000;
    link.client.send({ t: "m", i: 501 }, "unreliable");
    link.server.send({ t: "m", i: 502 }, "unreliable");
    link.advance(5);
    expect(link.server.address).toEqual({ address: "10.0.0.2", port: 50000 });
    expect(atClient.at(-1)![0]).toEqual({ t: "m", i: 502 });
  });

  test("more datagrams from one address in a second than many players behind it could send are dropped unread", () => {
    const { link, snapshot } = live(5);
    const before = snapshot();
    const from = { address: "198.51.100.1", port: 9 };
    const junk = new Uint8Array(40).fill(0xa3);
    for (let k = 0; k < 6000; k++) link.inject(junk, from);
    expect(link.hub.counts.flood).toBe(6000 - 4096);
    expect(snapshot()).toBe(before);
    // (A second later the count starts again.)
    link.advance(1000);
    link.inject(junk, from);
    expect(link.hub.counts.flood).toBe(6000 - 4096);
  });

  test("a datagram's bytes come back as they were written, and what is none is told from its length and its first byte alone", () => {
    const rng = new Rng(3);
    for (let k = 0; k < 500; k++) {
      const token = 1 + Math.floor(rng.next() * (TOKEN_MOST - 1));
      const number = rng.chance(0.3) ? 1 + Math.floor(rng.next() * 2 ** 40) : rng.int(1, 100_000);
      const report = rng.chance(0.5) ? ([rng.int(0, 1_000_000), rng.int(0, 1_000_000)] as const) : null;
      const payload = new Uint8Array(rng.int(0, 60)).map(() => rng.int(0, 256));
      const kind = rng.int(1, 4);
      const down = rng.chance(0.5);
      const d = readDatagram(writeDatagram(kind, down, token, number, report, payload)!)!;
      expect([d.kind, d.down, d.token, d.number, d.highest, d.taken, [...d.payload]]).toEqual([kind, down, token, number, report ? report[0] : -1, report ? report[1] : -1, [...payload]]);
    }
    expect(writeDatagram(3, true, 5, 1, null, new Uint8Array(DATAGRAM_MOST))).toBeNull();
    expect(readDatagram(new Uint8Array(0))).toBeNull();
    expect(readDatagram(new Uint8Array(7).fill(0xa3))).toBeNull();
    expect(readDatagram(new Uint8Array(DATAGRAM_MOST + 1).fill(0xa3))).toBeNull();
    // (No token, no number, a number that runs on, a report cut short.)
    expect(readDatagram(Uint8Array.from([0xa3, 0, 0, 0, 0, 0, 0, 1]))).toBeNull();
    expect(readDatagram(Uint8Array.from([0xa3, 0, 0, 0, 0, 0, 1, 0]))).toBeNull();
    expect(readDatagram(Uint8Array.from([0xa3, 0, 0, 0, 0, 0, 1, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80]))).toBeNull();
    expect(readDatagram(Uint8Array.from([0xab, 0, 0, 0, 0, 0, 1, 1, 5]))).toBeNull();
    expect(readDatagram(Uint8Array.from([0x13, 0, 0, 0, 0, 0, 1, 1]))).toBeNull();
    expect(readDatagram(Uint8Array.from([0xa0, 0, 0, 0, 0, 0, 1, 1]))).toBeNull();
  });
});
