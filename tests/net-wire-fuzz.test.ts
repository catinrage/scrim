/**
 * `unpack` is fed by strangers (docs/plan track S.2; net/wire/): whatever the bytes, it answers a message or "bad".
 * It never throws, never reads past the end, never takes long, never allocates by a length it was told — and what it
 * does answer is plain data the wire itself can carry again, with nothing done to any other object.
 *
 * The bytes come from a seeded generator (core/rng.ts), so a failure names its case and can be played again: noise
 * of every length; real messages of a bot match cut short, with bits flipped, with bytes overwritten by the ones a
 * length is made of, with pieces of each other spliced in; and bytes written to do harm — nesting without end,
 * counts of millions, text that is no text.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { dictionary, dictionaryOf, newSession, pack, unpack, Wire, type Unpacked } from "../src/net/wire";
import { hashValue } from "../src/sim/hash";
import { MATCHES, play } from "./wire-matches";

const SEED = 0x5c21f00d;
const hex = (bytes: Uint8Array): string => [...bytes.subarray(0, 96)].map((b) => b.toString(16).padStart(2, "0")).join(" ") + (bytes.length > 96 ? ` … (${bytes.length} bytes)` : "");

/** Real messages, packed: a hello, states with their patches and events, commands — of two matches. */
function corpus(): Uint8Array[] {
  const out: Uint8Array[] = [];
  let kept = 0;
  const keep = (m: ClientMessage | ServerMessage): void => {
    // The first of each kind, then a sample: the long states (a body come into view, a fight's events) among them.
    if (m.t === "hello" ? out.length < 2 : kept++ % 37 === 0 || (m.t === "state" && m.events.length > 3 && kept % 5 === 0)) out.push(pack(m));
  };
  for (const match of [MATCHES[0]!, MATCHES[3]!]) {
    const played = play(match.recipe, { seats: [0, 1], ...(match.drive ? { drive: match.drive } : {}), onDown: (_s, m) => keep(m), onUp: (_s, m) => keep(m) });
    played.run(64 * 4);
  }
  out.push(pack({ t: "act", tick: 5, seq: 2, action: { type: "give", id: 3, item: "carbine" } }), pack({ t: "refused", reason: "full", message: "No room." }), pack({ t: "clock", n: 3, scale: 0.5 }));
  // A tick's commands with those before it sent again, as a client's clock sends them.
  const run = { moveX: 1, moveY: -0.5, aimAngle: 1.234, aimDist: 7.5, buttons: 17, slot: -1 };
  out.push(pack({ t: "cmd", tick: 900, commands: [[3, run]], back: [[[3, run]], [[3, { ...run, aimAngle: 1.1, item: 2 }]]], seen: 897.25 }));
  // A state that travelled as a datagram, and one of the reliable lane that says its numbers; the commands that say what the client holds (net/protocol.ts).
  out.push(pack({ t: "state", n: 0, tick: 7000, step: 7100, ack: 7099, held: 4, of: 7101, lead: 2.5, patch: { o: { soldiers: { a: [1, { o: { x: { s: 3.5 }, hp: 3 } }] } } }, events: [{ type: "step", tick: 7000, seq: 1, payload: { foot: 1 } }], count: 6400, said: 912, from: 6397 }));
  out.push(pack({ t: "state", n: 14, tick: 41, step: 42, ack: 40, held: 2, patch: null, events: [], answers: [{ seq: 1 }], you: 3, count: 9, said: 4, from: 5 }));
  out.push(pack({ t: "cmd", tick: 901, commands: [[3, run]], back: [[[3, run]]], seen: 898.5, have: 6399, heard: 912, lost: 17, waits: true }));
  // A state as a link sends it: the next one after the state before.
  out.push(pack({ t: "state", n: 12, tick: 40, step: 41, ack: 39, held: 2, of: 43, lead: 1.25, patch: { o: { soldiers: { a: [1, { o: { hp: 3 } }] } } }, events: [{ type: "step", tick: 40, seq: 1, payload: { foot: 1 } }] }, { step: 40, n: 11 }));
  return out;
}

/** What `unpack` must hold to for any bytes at all (throws, naming the case, when it does not). */
function check(bytes: Uint8Array, wire: Wire, label: string): Unpacked {
  let got: Unpacked;
  try {
    // (As a link's end reads them: with what its states stand to — somewhere along a match.)
    got = wire.unpack(bytes, undefined, { step: 40, n: 11 });
  } catch (err) {
    throw new Error(`unpack threw on ${label}: ${String(err)}\n${hex(bytes)}`);
  }
  if (got.bad !== undefined) {
    if (got.message !== undefined || typeof got.bad !== "string" || got.bad.length < 8 || (got.why !== "malformed" && got.why !== "build")) throw new Error(`a bad answer that is not one, on ${label}: ${JSON.stringify(got)}`);
    return got;
  }
  // A message: plain data — the wire carries it again, and it comes back the same.
  let again: Unpacked;
  try {
    again = wire.unpack(wire.pack(got.message));
  } catch (err) {
    throw new Error(`what unpack answered on ${label} cannot be packed: ${String(err)}\n${hex(bytes)}`);
  }
  if (again.bad !== undefined || hashValue(again.message) !== hashValue(got.message)) throw new Error(`what unpack answered on ${label} does not survive the wire\n${hex(bytes)}`);
  return got;
}

/** The bytes a length or a count is made of, and the tags that take one. */
const NASTY = [0x00, 0x7f, 0x80, 0xff, 0xab, 0xac, 0xad, 0xae, 0xaf, 0xb1, 0xb3, 0xb5, 0xc0, 0xe0];

describe("unpack, fed anything", () => {
  const wire = new Wire(dictionary());
  const real = corpus();

  test("noise: random bytes of every length are a message or bad", () => {
    const rng = new Rng(SEED);
    let messages = 0;
    for (let i = 0; i < 30000; i++) {
      const bytes = new Uint8Array(rng.int(0, i % 50 === 0 ? 2000 : 64));
      // Half of it leans to the bytes that mean something: a frame's head, a tag, a count.
      for (let j = 0; j < bytes.length; j++) bytes[j] = rng.chance(0.5) ? rng.int(0, 256) : j === 0 ? rng.int(0, 6) : rng.pick(NASTY);
      if (check(bytes, wire, `noise ${i} (seed ${SEED.toString(16)})`).bad === undefined) messages++;
    }
    // (Some noise is a message — a lone small number is one — and most is not.)
    expect(messages).toBeGreaterThan(0);
    expect(messages).toBeLessThan(15000);
  });

  test("real messages cut short at every length are bad, never half a message", () => {
    expect(real.length).toBeGreaterThan(20);
    const rng = new Rng(SEED ^ 1);
    for (const [m, bytes] of real.entries()) {
      expect(check(bytes, wire, `message ${m}`).bad).toBeUndefined();
      // Every cut of a short one, a few hundred of a long one (a hello).
      const cuts = bytes.length <= 400 ? Array.from({ length: bytes.length }, (_, i) => i) : Array.from({ length: 400 }, () => rng.int(0, bytes.length));
      for (const cut of cuts) {
        const got = check(bytes.subarray(0, cut), wire, `message ${m} cut at ${cut}`);
        if (got.bad === undefined) throw new Error(`message ${m} cut at ${cut} of ${bytes.length} was taken for a whole one\n${hex(bytes)}`);
      }
    }
  });

  test("real messages with bits flipped, lengths rewritten and pieces of each other spliced in are a message or bad", () => {
    const rng = new Rng(SEED ^ 2);
    let bad = 0;
    const rounds = 24000;
    for (let i = 0; i < rounds; i++) {
      const source = rng.pick(real);
      // (A hello is long: mostly the short ones, so that every byte of them is tried.)
      if (source.length > 3000 && i % 40 !== 0) continue;
      let bytes: Uint8Array<ArrayBufferLike> = source.slice();
      const how = i % 4;
      if (how === 0) {
        for (let k = rng.int(1, 9); k > 0; k--) bytes[rng.int(0, bytes.length)]! ^= 1 << rng.int(0, 8);
      } else if (how === 1) {
        for (let k = rng.int(1, 5); k > 0; k--) bytes[rng.int(0, bytes.length)] = rng.pick(NASTY);
      } else if (how === 2) {
        // A number that runs on, or a count of everything, put in somewhere.
        const at = rng.int(0, bytes.length);
        const huge = rng.chance(0.5) ? [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f] : [0xff, 0xff, 0xff, 0xff, 0x0f];
        bytes = new Uint8Array([...bytes.subarray(0, at), ...huge, ...bytes.subarray(at + (rng.chance(0.5) ? 1 : 0))]);
      } else {
        const other = rng.pick(real);
        const at = rng.int(0, bytes.length);
        const from = rng.int(0, other.length);
        bytes = new Uint8Array([...bytes.subarray(0, at), ...other.subarray(from, from + rng.int(1, 40)), ...bytes.subarray(at + rng.int(0, 8))]);
      }
      if (check(bytes, wire, `mutation ${i} (seed ${(SEED ^ 2).toString(16)})`).bad !== undefined) bad++;
    }
    // Most of them broke the message; what did not is still one.
    expect(bad).toBeGreaterThan(rounds / 4);
  });

  test("bytes made to do harm: nesting without end, counts of millions, text that is none, a key that poisons", () => {
    const deep = (tag: number[], n: number): Uint8Array => new Uint8Array([0, ...Array.from({ length: n }, () => tag).flat(), 0xa0]);
    const cases: [string, Uint8Array][] = [
      ["arrays in arrays, 100 000 deep", deep([0xad, 1], 100_000)],
      ["sets in sets", deep([0xb0], 100_000)],
      ["objects in objects", new Uint8Array([0, ...Array.from({ length: 50_000 }, () => [0xae, 1]).flat()])],
      ["an array of 2^53 things", new Uint8Array([0, 0xad, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x0f, 0xa0])],
      ["an array of a million things, three there", new Uint8Array([0, 0xad, 0xc0, 0x84, 0x3d, 1, 2, 3])],
      ["text of four gigabytes", new Uint8Array([0, 0xab, 0xff, 0xff, 0xff, 0xff, 0x0f, 0x41])],
      ["text of UTF-16 units, half of one", new Uint8Array([0, 0xaf, 2, 0x41, 0x00, 0x42])],
      ["text that is not UTF-8", new Uint8Array([0, 0xab, 4, 0xc3, 0x28, 0xa0, 0xa1])],
      ["text of a surrogate's bytes", new Uint8Array([0, 0xab, 3, 0xed, 0xa0, 0x80])],
      ["text of an overlong slash", new Uint8Array([0, 0xab, 2, 0xc0, 0xaf])],
      ["a word the dictionary does not have", new Uint8Array([0, 0xac, 0xff, 0xff, 0x7f])],
      ["a keyed list whose record is not in it", new Uint8Array([0, 0xb5, 1, 2, 1, 5, 0xa0])],
      ["a list patch of a million places", new Uint8Array([0, 0xb3, 0xc0, 0x84, 0x3d, 0, 0xa0])],
      ["a place past any list", new Uint8Array([0, 0xb3, 1, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01, 0xa0])],
      ["a state that ends in its head", new Uint8Array([3, 0x3f])],
      ["a state of a million events", new Uint8Array([3, 0, 5, 0, 0, 0, 0, 0x81, 0x89, 0x7a])],
      ["commands for a million soldiers", new Uint8Array([4, 5, 0xc0, 0x84, 0x3d, 1])],
      ["a hello that ends in its hash", new Uint8Array([1, 1, 0xaa, 0xbb])],
      ["a frame of no kind", new Uint8Array([0x0e, 1, 2, 3])],
    ];
    for (const [label, bytes] of cases) {
      const got = check(bytes, wire, label);
      expect({ label, bad: got.bad !== undefined }).toEqual({ label, bad: true });
    }
    // A key that would set an object's prototype is refused, inline or as its UTF-16 units; and nothing was set.
    const n = dictionary().words.length;
    const key = [..."__proto__"].map((c) => c.charCodeAt(0));
    const varint = (v: number): number[] => (v < 0x80 ? [v] : [(v & 0x7f) | 0x80, ...varint(v >>> 7)]);
    const poison = new Uint8Array([0, 0xae, ...varint(n + 2 + key.length), ...key, 0xae, ...varint(n + 2 + 8), ...[..."polluted"].map((c) => c.charCodeAt(0)), 1, 0, 0]);
    expect(check(poison, wire, "a key named __proto__").bad).toContain("a key no message has");
    expect(check(new Uint8Array([0, 0xae, ...varint(n + 1), key.length, ...key.flatMap((c) => [c, 0]), 1, 0]), wire, "__proto__ in UTF-16").bad).toContain("a key no message has");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    // As a value it is a string like any other.
    expect(wire.unpack(wire.pack({ name: "__proto__" })).message).toEqual({ name: "__proto__" });
  });

  test("a wire with another dictionary reads real messages as a message or bad — and their hello as another build's", () => {
    const other = new Wire(dictionaryOf(dictionary().words.slice(0, 300)));
    let hellos = 0;
    for (const [m, bytes] of real.entries()) {
      const got = check(bytes, other, `message ${m} by another dictionary`);
      if ((bytes[0]! & 0x0f) !== 1) continue;
      hellos++;
      expect(got.why).toBe("build");
    }
    expect(hellos).toBe(2);
  });

  test("the largest message it reads is the one it is told: a longer one is not looked at", () => {
    const big = pack({ list: Array.from({ length: 5000 }, (_, i) => i) });
    expect(unpack(big).bad).toBeUndefined();
    expect(unpack(big, 4096).why).toBe("malformed");
  });
});
