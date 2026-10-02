/**
 * The loopback link (net/loopback.ts, net/link.ts; docs/plan D2, D6): two
 * ends in one process that send, receive and close like any transport — and
 * can be told to behave like the ones that will take its place: every message
 * through a JSON round trip or a structured clone, deliveries held for a
 * later turn, unreliable messages lost.
 */
import { describe, expect, test } from "bun:test";
import type { Lane } from "../src/net/link";
import { loopback } from "../src/net/loopback";

interface Note {
  readonly n: number;
  readonly body?: { readonly at: number[]; readonly who: string | null };
}

describe("a loopback link", () => {
  test("what one end sends the other receives, in order, with its lane — before `send` returns", () => {
    const link = loopback<Note, Note>();
    const up: [number, Lane][] = [];
    const down: number[] = [];
    link.server.receive((m, lane) => void up.push([m.n, lane]));
    link.client.receive((m) => void down.push(m.n));
    link.client.send({ n: 1 });
    link.client.send({ n: 2 }, "unreliable");
    expect(up).toEqual([
      [1, "reliable"],
      [2, "unreliable"],
    ]);
    link.server.send({ n: 7 });
    expect(down).toEqual([7]);
    expect(link.stats).toMatchObject({ up: 2, down: 1, lost: 0 });
  });

  test("by default the very object is handed over; told to copy, an equal one that shares nothing", () => {
    const sent: Note = { n: 1, body: { at: [1, 2, 3], who: null } };
    // (Said outright: the tests' own default may be the wire — tests/as-on-a-wire.ts.)
    const plain = loopback<Note, Note>({ copy: "none" });
    const got: Note[] = [];
    plain.server.receive((m) => void got.push(m));
    plain.client.send(sent);
    expect(got[0]).toBe(sent);
    for (const copy of ["json", "clone", "wire"] as const) {
      const link = loopback<Note, Note>({ copy });
      const others: Note[] = [];
      link.server.receive((m) => void others.push(m));
      link.client.send(sent);
      expect(others[0]).toEqual(sent);
      expect(others[0]).not.toBe(sent);
      expect(others[0]!.body!.at).not.toBe(sent.body!.at);
    }
  });

  test("a JSON round trip is counted in characters, each way", () => {
    const link = loopback<Note, Note>({ copy: "json" });
    link.server.receive(() => {});
    link.client.receive(() => {});
    link.client.send({ n: 5 });
    link.server.send({ n: 12 });
    expect([link.stats.upChars, link.stats.downChars]).toEqual(['{"n":5}'.length, '{"n":12}'.length]);
  });

  test("what arrives before an end listens waits for it", () => {
    const link = loopback<Note, Note>();
    link.server.send({ n: 1 });
    link.server.send({ n: 2 });
    const got: number[] = [];
    link.client.receive((m) => void got.push(m.n));
    expect(got).toEqual([1, 2]);
    link.server.send({ n: 3 });
    expect(got).toEqual([1, 2, 3]);
  });

  test("deferred: nothing arrives until the link is flushed, then everything in the order it was sent", () => {
    const link = loopback<Note, Note>({ deferred: true });
    const got: string[] = [];
    link.server.receive((m) => {
      got.push(`up ${m.n}`);
      // An answer sent while flushing goes out in the same flush, after what was already waiting.
      if (m.n === 1) link.server.send({ n: 100 });
    });
    link.client.receive((m) => void got.push(`down ${m.n}`));
    link.client.send({ n: 1 });
    link.server.send({ n: 50 });
    expect(got).toEqual([]);
    expect(link.flush()).toBe(3);
    expect(got).toEqual(["up 1", "down 50", "down 100"]);
    expect(link.flush()).toBe(0);
  });

  test("the unreliable lane may lose a message; the reliable lane is never asked", () => {
    const asked: number[] = [];
    const link = loopback<Note, Note>({
      lose: (m, toward) => {
        asked.push((m as Note).n);
        return toward === "server" && (m as Note).n % 2 === 0;
      },
    });
    const got: number[] = [];
    link.server.receive((m) => void got.push(m.n));
    for (let n = 1; n <= 4; n++) link.client.send({ n }, "unreliable");
    link.client.send({ n: 6 });
    expect(got).toEqual([1, 3, 6]);
    expect(asked).toEqual([1, 2, 3, 4]);
    expect(link.stats.lost).toBe(2);
  });

  test("closing either end closes both: each is told once, and nothing more is carried", () => {
    const link = loopback<Note, Note>({ deferred: true });
    const told: string[] = [];
    const got: number[] = [];
    link.client.onClose(() => void told.push("client"));
    link.server.onClose(() => void told.push("server"));
    link.server.receive((m) => void got.push(m.n));
    link.client.send({ n: 1 });
    expect([link.client.open, link.server.open]).toEqual([true, true]);
    link.server.close();
    link.client.close();
    expect([link.client.open, link.server.open]).toEqual([false, false]);
    expect(told.sort()).toEqual(["client", "server"]);
    // What was held is dropped, and what is sent now goes nowhere.
    link.client.send({ n: 2 });
    expect(link.flush()).toBe(0);
    expect(got).toEqual([]);
    // An end that asks afterwards is told at once.
    link.client.onClose(() => void told.push("late"));
    expect(told).toContain("late");
  });
});
