/**
 * The wire (net/wire/; docs/plan M8.2): a link's messages as bytes, and back.
 * Checked here: every kind of value in the least form that loses nothing; the
 * patch's shapes by their own tags; each message's frame, and what does not
 * fit one travelling all the same; the dictionary and two builds that differ;
 * and every message of both directions, over whole bot matches in every mode,
 * the same on the other side to the canonical hash (sim/hash.ts).
 */
import { describe, expect, test } from "bun:test";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { dictionary, dictionaryOf, newSession, pack, unpack, Wire } from "../src/net/wire";
import { tableWords } from "../src/net/wire/dictionary";
import { FRAME } from "../src/net/wire/messages";
import { WORDS } from "../src/net/wire/words";
import { ITEMS } from "../src/sim/content";
import { hashValue } from "../src/sim/hash";
import type { ItemDef } from "../src/sim/items/types";
import { serve } from "./server-fixtures";
import { withTestDefs } from "./test-defs";
import { MATCHES, play } from "./wire-matches";

/** `v` there and back. */
function trip(v: unknown, wire = new Wire(dictionary())): { back: unknown; size: number } {
  const bytes = wire.pack(v);
  const got = wire.unpack(bytes);
  if (got.bad !== undefined) throw new Error(`${JSON.stringify(v)} came back bad: ${got.bad}`);
  return { back: got.message, size: bytes.length };
}

/** The bytes a value takes after its frame's head. */
const sizeOf = (v: unknown): number => trip(v).size - 1;
const keysOf = (v: unknown): string => (v !== null && typeof v === "object" ? Object.keys(v).join(",") : "");

describe("values", () => {
  test("a number takes the least that loses nothing", () => {
    const sizes: [number, number][] = [
      [0, 1],
      [127, 1],
      [-1, 1],
      [-32, 1],
      [128, 3],
      [-33, 2],
      [16383, 3],
      [2 ** 31, 6],
      [Number.MAX_SAFE_INTEGER, 9],
      [-Number.MAX_SAFE_INTEGER, 9],
      // A fraction with a short binary tail: a whole number over a power of two.
      [0.5, 2],
      [-0.25, 2],
      [12.375, 3],
      [25.37109375, 3],
      [-817.00390625, 4],
      [1 / 65536, 2],
      // Exact in 32 bits: four bytes and the tag.
      [Math.fround(0.1), 5],
      [2 ** -20, 5],
      [1e30 * 0 + 3.5e10 + 0.5, 9],
      // Anything else: eight.
      [0.1, 9],
      [Math.PI, 9],
      [1e300, 9],
      [5e-324, 9],
      [2 ** 60, 5],
    ];
    for (const [v, size] of sizes) {
      const { back } = trip(v);
      expect({ v, back, same: Object.is(back, v), size: sizeOf(v) }).toEqual({ v, back: v, same: true, size });
    }
  });

  test("the numbers JSON has no word for come back as themselves", () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0]) {
      expect(Object.is(trip(v).back, v)).toBe(true);
      expect(sizeOf(v)).toBe(1);
    }
  });

  test("random numbers of every size come back to the bit", () => {
    let seed = 0x1234567;
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const f64 = new Float64Array(1);
    const u32 = new Uint32Array(f64.buffer);
    for (let i = 0; i < 20000; i++) {
      let v: number;
      const kind = i % 5;
      if (kind === 0) v = Math.round((next() - 0.5) * 2 ** (next() * 54));
      else if (kind === 1) v = Math.round((next() - 0.5) * 2 ** 20) / 2 ** Math.floor(next() * 20);
      else if (kind === 2) v = Math.fround((next() - 0.5) * 10 ** (next() * 20 - 10));
      else if (kind === 3) v = (next() - 0.5) * 10 ** (next() * 40 - 20);
      else {
        u32[0] = (next() * 2 ** 32) >>> 0;
        u32[1] = (next() * 2 ** 32) >>> 0;
        v = f64[0]!;
      }
      const { back } = trip(v);
      if (!Object.is(back, v)) throw new Error(`${v} came back ${String(back)}`);
    }
  });

  test("a string: a dictionary's word by its place, any other inline — whatever its characters", () => {
    const d = dictionary();
    // One of the first words is a byte; a later one its tag and its place.
    expect(sizeOf(d.words[3])).toBe(1);
    expect(sizeOf(d.words[200])).toBe(3);
    const strings = ["", "x", "a plain sentence, inline", "żółć and ünïcode", "🙂 two units each 🙃", "﻿a mark at its start", "\u0000nul", "a lone \ud800 half", "\udc00", "x".repeat(5000), "__proto__"];
    for (const s of strings) expect(trip(s).back).toBe(s);
    // Inline: a tag, a length, a byte a character.
    expect(sizeOf("not a word")).toBe(2 + "not a word".length);
  });

  test("arrays and objects: nested, their keys in their order; an undefined field is not there, an undefined item is null", () => {
    const v = { z: 1, a: [1, [2, { deep: [] }], "x", null, true, false], "": 0, "ключ": { "a lone \ud83d half": 1 }, gone: undefined, list: [1, undefined, 3] };
    const { back } = trip(v);
    expect(back).toEqual({ z: 1, a: [1, [2, { deep: [] }], "x", null, true, false], "": 0, "ключ": { "a lone \ud83d half": 1 }, list: [1, null, 3] });
    expect(keysOf(back)).toBe("z,a,,ключ,list");
    expect(hashValue(back)).toBe(hashValue(v));
    // A key the dictionary has is a byte; one it has not, its length and its characters.
    expect(sizeOf({ x: 1 })).toBe(1 + 1 + 1 + 1);
    expect(sizeOf({ "no such key": 1 })).toBe(1 + 2 + 11 + 1 + 1);
  });

  test("what is no plain data is refused, not sent as something else", () => {
    expect(() => pack({ f: () => 1 })).toThrow("plain data");
    expect(() => pack(Symbol("s"))).toThrow("plain data");
    expect(() => pack(10n)).toThrow("plain data");
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(() => pack(loop)).toThrow("deeper");
    // And the wire still packs after it.
    expect(trip({ ok: 1 }).back).toEqual({ ok: 1 });
  });
});

describe("a patch's shapes", () => {
  const state = (patch: unknown): Record<string, unknown> => ({ t: "state", n: 9, tick: 8, step: 8, ack: 8, held: 0, patch, events: [] });
  const patched = (patch: unknown): { back: unknown; size: number } => {
    const { back, size } = trip(state(patch));
    return { back: (back as { patch: unknown }).patch, size: size - trip(state(null)).size };
  };

  test("each travels by its own tag and comes back the object it was", () => {
    const shapes: unknown[] = [
      { o: { tick: 5, time: 0.078125 } },
      { o: { soldiers: { a: [0, { o: { x: 1.5, y: 2, alive: false, name: "Hawk" } }, 3, { o: { hp: 40 } }] } } },
      { o: { entities: { a: [], n: 0 } } },
      { o: { entities: { a: [2, { s: { id: 7, kind: "pickup", item: { uid: 3, def: "carbine" } } }], n: 3 } } },
      { o: { a: 1 }, d: ["gone", "status"] },
      { o: {}, d: ["x"] },
      { o: { entities: { k: "id", l: [3, 4, 9, 1_000_000_000, 1_000_000_001], u: [4, { o: { x: 2 } }, 1_000_000_001, { s: { id: 1_000_000_001 } }] } } },
      { o: { items: { k: "uid", l: [], u: [] } } },
      { o: { lastHit: { s: [1, 2, { z: null }] }, busy: null, name: "x", lit: true } },
      { w: { tick: 0, soldiers: [], rules: { godMode: false } } },
    ];
    for (const patch of shapes) {
      const { back, size } = patched(patch);
      expect(back).toEqual(patch);
      expect(hashValue(back)).toBe(hashValue(patch));
      // Smaller than the object it is would be.
      expect({ patch, smaller: size < sizeOf(patch) }).toEqual({ patch, smaller: true });
    }
    // The usual tick: a record's two changed numbers are its list's key, tag and count, its place, a key and a value each,
    // and the two ends — the state's own fields and the record's go without a tag (less the byte a patch that says
    // nothing takes).
    expect(patched({ o: { soldiers: { a: [1, { o: { x: 25.5, y: 3.25 } }] } } }).size).toBe(1 + 1 + 1 + 1 + (1 + 2) + (1 + 2) + 1 + 1 - 1);
  });

  test("a node of another shape — one somebody adds tomorrow — travels as the object it is", () => {
    const odd: unknown[] = [
      { o: { x: { q: 5, by: 2 } } },
      { o: { x: { s: 1, also: 2 } } },
      { o: { list: { a: [3, 1, 1, 2] } } },
      { o: { list: { a: [1, 2, 3] } } },
      { o: { list: { n: 3, a: [] } } },
      { o: { list: { k: "name", l: [1], u: [] } } },
      { o: { list: { k: "id", l: [1, 2], u: [3, { o: {} }] } } },
      { o: { list: { k: "id", l: [1.5], u: [] } } },
      { d: ["x"], o: {} },
      { o: 5 },
      { w: [1] },
      [{ o: {} }],
      "patch",
    ];
    for (const patch of odd) {
      const { back } = patched(patch);
      expect(back).toEqual(patch);
      expect(keysOf(back)).toBe(keysOf(patch));
    }
  });
});

describe("messages", () => {
  const kind = (m: unknown): number => pack(m)[0]! & 0x0f;
  const whole = (m: unknown): void => {
    const { back } = trip(m);
    expect(back).toEqual(m);
    expect(keysOf(back)).toBe(keysOf(m));
    expect(hashValue(back)).toBe(hashValue(m));
  };

  test("a state has a frame of its own: its counts as they stand to its step, its events without their keys", () => {
    const events = [
      { type: "step", tick: 800, seq: 0, payload: { soldierId: 3, x: 1.5, y: 2.25, foot: 1, surface: "sand", speed: 4, loud: true } },
      { type: "an event nobody knows", tick: 799, seq: 12, payload: {} },
    ];
    const states: Record<string, unknown>[] = [
      { t: "state", n: 801, tick: 800, step: 800, ack: 800, held: 0, patch: { o: { x: 1 } }, events: [] },
      { t: "state", n: 1, tick: 0, step: 0, ack: -1, held: 0, patch: null, events },
      { t: "state", n: 70000, tick: 12, step: 65536, ack: 65530, held: 300, of: 65537, lead: 1.37, patch: { o: {} }, events, answers: [{ seq: 1, result: true }, { seq: 2, error: "no" }] },
      { t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0, snapshot: { version: 1, map: "dust-yard", state: { tick: 4 } }, events: [] },
      { t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0, events: [] },
      { t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0, patch: { o: { soldiers: { a: [0, { o: { hp: 3 } }, 2, { s: { id: 9 } }, 3, { o: {}, d: ["x"] }] } }, d: ["roster"] }, events: [], you: 12 },
      { t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0, patch: { w: { tick: 1 } }, events: [], answers: [], you: -1 },
    ];
    for (const m of states) {
      expect(kind(m)).toBe(FRAME.State);
      whole(m);
    }
    // A quiet tick, nothing changed: the head, what is in it, the step, the message's number.
    expect(pack(states[4]).length).toBe(1 + 1 + 1 + 1);
    // An event: its type, its tick, its number, then a key and a value for each field, and their end.
    const quiet = pack({ ...states[4], events: [] }).length;
    expect(pack({ ...states[4], events: [{ type: "step", tick: 4, seq: 0, payload: { foot: 1 } }] }).length - quiet).toBe(1 + 1 + 1 + 1 + 1 + 1 + 1);
  });

  test("on a link a state is the next one: its step and its number as they stand to the state before, a byte each", () => {
    const w = new Wire(dictionary());
    const sent = newSession();
    const read = newSession();
    const state = (n: number, step: number): Record<string, unknown> => ({ t: "state", n, tick: step, step, ack: step, held: 0, events: [] });
    const hello = { t: "hello", n: 1, protocol: 3, you: 4, operator: false, scale: 1, snapshot: { state: { tick: 2_000_000 } }, step: 2_000_000 };
    // A server long under way: its hello says where it stands, and every state after it is four bytes for its counts.
    expect(w.unpack(w.pack(hello, sent), undefined, read).message).toEqual(hello);
    for (let i = 0; i < 300; i++) {
      const m = state(2 + i, 2_000_001 + i);
      const bytes = w.pack(m, sent);
      expect(bytes[0]! & 0x0f).toBe(FRAME.StateNext);
      expect(bytes.length).toBe(1 + 1 + 1 + 1);
      expect(w.unpack(bytes, undefined, read).message).toEqual(m);
    }
    // With no link each state stands by itself: its step whole.
    expect(w.pack(state(302, 2_000_301)).length).toBe(1 + 1 + 3 + 4);
    expect(w.pack(state(302, 2_000_301))[0]! & 0x0f).toBe(FRAME.State);
    // A message between two states (the pace changed: it takes a number), a tick with no state, a restart: all the same.
    for (const m of [state(304, 2_000_302), state(305, 2_000_310), state(306, 5), state(400, 6)]) expect(w.unpack(w.pack(m, sent), undefined, read).message).toEqual(m);
    // A state that stands to one before it is no message where there is no link, or where it would stand nowhere.
    const next = w.pack(state(401, 7), sent);
    expect(w.unpack(next).why).toBe("malformed");
    expect(w.unpack(w.pack(state(1, 0), { step: 5, n: 0 }), undefined, { step: 2, n: 0 }).bad).toContain("out of step");
  });

  test("an event with its type's usual fields travels as its values alone; with any others, with its keys", () => {
    const base = { t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0 };
    const usual = { type: "step", tick: 4, seq: 3, payload: { soldierId: 3, x: 1.5, y: 2.25, foot: 1, surface: "sand", speed: 4, loud: true } };
    expect(dictionary().shapes.get("step")).toEqual(["soldierId", "x", "y", "foot", "surface", "speed", "loud"]);
    const quiet = pack({ ...base, events: [] }).length;
    // Its type, its tick, its number — and seven values.
    expect(pack({ ...base, events: [usual] }).length - quiet).toBe(1 + 1 + 1 + 1 + (1 + 2 + 2 + 1 + 1 + 1 + 1));
    for (const payload of [{ ...usual.payload, more: 1 }, { x: 1.5, soldierId: 3, y: 2.25, foot: 1, surface: "sand", speed: 4, loud: true }, { soldierId: 3 }, {}, { ...usual.payload, loud: undefined }]) {
      const m = { ...base, events: [usual, { ...usual, payload }] };
      expect(kind(m)).toBe(FRAME.State);
      const { back } = trip(m);
      expect(hashValue(back)).toBe(hashValue(m));
      expect(JSON.stringify(back)).toBe(JSON.stringify(m));
    }
    // A wire with no shapes sends the same event with its keys, and reads its own.
    const bare = new Wire(dictionaryOf(dictionary().words));
    expect(bare.pack({ ...base, events: [usual] }).length).toBeGreaterThan(pack({ ...base, events: [usual] }).length);
    expect(trip({ ...base, events: [usual] }, bare).back).toEqual({ ...base, events: [usual] });
  });

  test("a field added to a state tomorrow travels with it, in its place", () => {
    const m = { t: "state", n: 5, tick: 4, novel: { a: [1, 2] }, step: 4, ack: 4, held: 0, patch: null, events: [], you: 7, last: "x" };
    expect(kind(m)).toBe(FRAME.State);
    whole(m);
  });

  test("a state that is not what the protocol says travels as the value it is", () => {
    const odd: Record<string, unknown>[] = [
      { t: "state", tick: 4, n: 5, step: 4, ack: 4, held: 0, events: [] },
      { t: "state", n: 5, tick: 4, step: 4, ack: 4, events: [] },
      { t: "state", n: 5.5, tick: 4, step: 4, ack: 4, held: 0, events: [] },
      { t: "state", n: 5, tick: 4, step: -4, ack: 4, held: 0, events: [] },
      { t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0, events: "none" },
      { t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0, of: "x", events: [] },
    ];
    for (const m of odd) {
      expect(kind(m)).toBe(FRAME.Value);
      whole(m);
    }
    // Events that are not the record the protocol says: the list as the value it is, in the state's frame.
    for (const events of [[{ type: "x", seq: 1, tick: 1, payload: {} }], [{ type: "x", tick: 1, seq: 1, payload: {}, more: 1 }], [5], [{ type: 5, tick: 1, seq: 1, payload: {} }]]) {
      const m = { t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0, events };
      expect(kind(m)).toBe(FRAME.State);
      whole(m);
    }
  });

  test("a tick's commands have a frame: each command's fields by their place, the ticks before it repeated", () => {
    const run = { moveX: 1, moveY: -0.5, aimAngle: 1.234, aimDist: 7.5, buttons: 17, slot: -1 };
    const full = { ...run, aimZ: 1.2, item: 4, equip: -1, seat: -1, ping: { kind: 0, x: 3, y: 4, target: -1 }, build: { def: 1, turn: 3 } };
    const messages: Record<string, unknown>[] = [
      { t: "cmd", tick: 77, commands: [[3, run]] },
      { t: "cmd", tick: 77, commands: [] },
      { t: "cmd", tick: 77, commands: [[3, full], [9, { ...run, seat: 2 }]], back: [[[3, run]], [], [[3, { ...run, novel: "x", item: 1 }]]] },
      // A command that is no such record is sent as what it is.
      { t: "cmd", tick: 77, commands: [[3, { buttons: 1 }], [4, { ...run, slot: undefined }], [5, { slot: 1, moveX: 0, moveY: 0, aimAngle: 0, aimDist: 4, buttons: 0 }]] },
      { t: "cmd", tick: 77, commands: [[3, run]], novel: 1 },
    ];
    for (const m of messages) {
      expect(kind(m)).toBe(FRAME.Commands);
      const { back } = trip(m);
      expect(hashValue(back)).toBe(hashValue(m));
      expect(JSON.stringify(back)).toBe(JSON.stringify(m));
    }
    // A running soldier's tick: the head, the tick, a count, an id, a byte of what is there, six values.
    expect(pack(messages[0]).length).toBe(1 + 1 + 1 + 1 + 1 + (1 + 2 + 9 + 2 + 1 + 1));
    for (const m of [{ t: "cmd", tick: -1, commands: [] }, { t: "cmd", tick: 1, commands: [[1, 2]] }, { t: "cmd", tick: 1, commands: [], back: [5] }, { t: "cmd", commands: [], tick: 1 }]) {
      expect(kind(m)).toBe(FRAME.Value);
      whole(m);
    }
  });

  test("a command sent again is what changed: the same soldier's of the tick before, in the same message, is three bytes when nothing did", () => {
    const run = { moveX: 0.7071067811865476, moveY: -0.7071067811865476, aimAngle: 1.2345678901234567, aimDist: 7.123456789012345, buttons: 17, slot: -1 };
    const one = { t: "cmd", tick: 70_000, commands: [[3, run]], seen: 69_997.5 };
    const again = { t: "cmd", tick: 70_000, commands: [[3, run]], back: [[[3, run]], [[3, run]]], seen: 69_997.5 };
    // Its own: four numbers that are no short ones. Each repeat: the soldier, what is there, what is the same.
    const alone = pack(one).length;
    expect(alone).toBe(1 + 3 + 1 + 1 + 1 + (9 + 9 + 9 + 9 + 1 + 1) + 2);
    expect(pack(again).length - alone).toBe(1 + 2 * (1 + 1 + 1 + 1));
    // The aim moved between two ticks, the keys did not: the aim is what the repeat costs.
    const turned = { ...again, back: [[[3, { ...run, aimAngle: 1.2 }]], [[3, { ...run, aimAngle: 1.1, buttons: 1 }]]] };
    expect(pack(turned).length - alone).toBe(1 + (4 + 9) + (4 + 9 + 1));
    const cases: Record<string, unknown>[] = [
      again,
      turned,
      // Other soldiers in between, a tick with nobody, one that is no such record, the numbers JSON has no word for.
      { t: "cmd", tick: 9, commands: [[1, run], [2, { ...run, slot: 2 }]], back: [[], [[2, { ...run, slot: 2 }], [1, { ...run, moveX: -0 }]], [[1, { buttons: 1 }], [2, { ...run, aimZ: 1.5, item: 3 }]], [[1, { ...run, aimDist: Number.NaN }], [1, { ...run, aimDist: Number.NaN }]]] },
      // What was seen: a whole number of 256ths from the tick, any other number, what is no number.
      { t: "cmd", tick: 9, commands: [], seen: 9 - 513 / 256 },
      { t: "cmd", tick: 9, commands: [], seen: 7.123456789 },
      { t: "cmd", tick: 9, commands: [], seen: -0 },
      { t: "cmd", tick: 9, commands: [], seen: "then" },
      { t: "cmd", tick: 9, commands: [], seen: 1e300 },
      { t: "cmd", tick: 9, commands: [], back: [], seen: 8.5, novel: [1] },
    ];
    for (const m of cases) {
      expect(kind(m)).toBe(FRAME.Commands);
      const { back } = trip(m);
      if (hashValue(back) !== hashValue(m)) expect(back).toEqual(m);
      expect(JSON.stringify(back)).toBe(JSON.stringify(m));
      // (−0 and NaN come back as themselves: what is "the same as before" is the same to the bit.)
      expect(Object.is((back as { seen?: unknown }).seen, m.seen)).toBe(true);
    }
    const zero = trip(cases[2]).back as { back: [number, { moveX: number; aimDist: number }][][] };
    expect(Object.is(zero.back[1]![1]![1].moveX, -0)).toBe(true);
    expect(zero.back[3]![1]![1].aimDist).toBeNaN();
    expect(pack(cases[3]).length).toBe(1 + 1 + 1 + 2);
  });

  test("every other message travels as the value it is", () => {
    const messages: unknown[] = [
      { t: "act", tick: 5, seq: 2, action: { type: "give", id: 3, item: "carbine" } },
      { t: "clock", tick: 5, scale: 0.5 },
      { t: "clock", tick: 5, resync: true },
      { t: "clock", n: 12, scale: 0 },
      { t: "ready" },
      { t: "a message of tomorrow", with: [1, 2, { fields: true }] },
      "not even an object",
      null,
      [1, 2],
    ];
    for (const m of messages) {
      expect(kind(m)).toBe(FRAME.Value);
      whole(m);
    }
  });
});

describe("the dictionary", () => {
  test("names the state's fields, the events, the items: what a match sends is a byte or two a string", () => {
    const d = dictionary();
    for (const word of ["x", "aim", "spawnGuard", "respawnTimer", "soldiers", "entities", "step", "bullet", "carbine", "projectile", "tdm", "godMode", "moveX", "stuckTimer", "o", "uid"]) expect({ word, known: d.places.has(word) }).toEqual({ word, known: true });
    expect(d.words.length).toBeGreaterThan(600);
    expect(new Set(d.words).size).toBe(d.words.length);
    // The head of it is what matches send most (tools/wire-words.ts): a field that changes every tick is one byte.
    for (const word of ["x", "y", "aim", "vx", "vy"]) expect(d.places.get(word)!).toBeLessThan(127);
  });

  describe("with a test's own definitions registered", () => {
    withTestDefs(ITEMS, { ...ITEMS.get("carbine"), id: "test-wire-gun" } as ItemDef);

    test("it is the same list: what a test adds is never in it, and travels inline", () => {
      const again = dictionaryOf([...WORDS, ...tableWords()]);
      expect(again.words).toEqual([...dictionary().words]);
      expect(again.places.has("test-wire-gun")).toBe(false);
      expect(trip({ def: "test-wire-gun" }).back).toEqual({ def: "test-wire-gun" });
    });
  });

  test("two builds: a hello of another dictionary is refused in words a player can read, and nothing of it is read", () => {
    const ours = new Wire(dictionary());
    const theirs = new Wire(dictionaryOf([...dictionary().words, "a field this build does not have"]));
    expect(theirs.dictionary.hash).not.toBe(ours.dictionary.hash);
    const hello = { t: "hello", n: 1, protocol: 2, you: 3, operator: false, scale: 1, snapshot: { version: 1, map: "dust-yard", state: { tick: 0, soldiers: [{ x: 1 }] } }, step: 0 };
    // One build to itself: the hello whole.
    expect(trip(hello, ours).back).toEqual(hello);
    expect(ours.pack(hello)[0]! & 0x0f).toBe(FRAME.Hello);
    // The server's hello to a client of another build, and that client's to the server.
    for (const [from, to] of [
      [theirs, ours],
      [ours, theirs],
    ] as const) {
      const got = to.unpack(from.pack(hello));
      expect(got.message).toBeUndefined();
      expect(got.why).toBe("build");
      expect(got.bad).toContain("another build of the game");
      expect(got.bad).toContain("protocol 2");
      expect(got.bad).toContain(from.dictionary.hash.toString(16).padStart(8, "0"));
    }
    const join = { t: "hello", protocol: 2, content: 12345, name: "Player" };
    expect(theirs.unpack(ours.pack(join)).why).toBe("build");
    expect(trip(join, ours).back).toEqual(join);
    // What a server answers such a client is packed with no dictionary: the other build reads it.
    const refused = { t: "refused", reason: "protocol", message: "This server runs another build of the game." };
    expect(ours.pack(refused)[0]).toBe(FRAME.Plain);
    expect(theirs.unpack(ours.pack(refused)).message).toEqual(refused);
    expect(new Wire(dictionaryOf(["other", "words", "altogether"])).unpack(ours.pack(refused)).message).toEqual(refused);
  });

  test("a word is its first place; no word is one that would poison an object", () => {
    const d = dictionaryOf(["a", "b", "a", "__proto__", "c"]);
    expect(d.words).toEqual(["a", "b", "c"]);
    expect(dictionaryOf(["a", "b", "c"], "salt").hash).not.toBe(d.hash);
    expect(dictionaryOf(["a", "b", "c"]).hash).toBe(d.hash);
  });
});

describe("over whole bot matches, in every mode", () => {
  for (const match of MATCHES) {
    test(`${match.name}: every message of both directions is the same message on the other side`, () => {
      const w = new Wire(dictionary());
      const frames = new Map<string, number>();
      let bytes = 0;
      let chars = 0;
      // (Each client's link, as its two ends keep it: what goes down stands to the state before it.)
      const links = new Map<number, { sent: ReturnType<typeof newSession>; read: ReturnType<typeof newSession> }>();
      const through = (m: ClientMessage | ServerMessage, seat = -1): void => {
        const link = seat < 0 ? null : (links.get(seat) ?? links.set(seat, { sent: newSession(), read: newSession() }).get(seat)!);
        const packed = w.pack(m, link?.sent ?? null);
        const got = w.unpack(packed, undefined, link?.read ?? null);
        if (got.bad !== undefined) throw new Error(`a ${m.t} came back bad: ${got.bad}`);
        if (hashValue(got.message) !== hashValue(m)) expect(got.message).toEqual(m);
        const frame = `${m.t}:${packed[0]! & 0x0f}`;
        frames.set(frame, (frames.get(frame) ?? 0) + 1);
        bytes += packed.length;
        chars += JSON.stringify(m).length;
      };
      // A client for every soldier and one that only watches, each sent what its player may know; then everything, to one.
      for (const whole of [false, true]) {
        const seats = whole ? [0] : [...play(match.recipe, { seats: [] }).server.sim.state.soldiers.map((_, i) => i), -1];
        links.clear();
        const played = play(match.recipe, { seats, whole, ...(match.drive ? { drive: match.drive } : {}), onDown: (seat, m) => through(m, whole ? -1 : seat), onUp: (_seat, m) => through(m) });
        played.run(match.seconds * 64);
        expect(played.server.sim.state.tick).toBe(match.seconds * 64);
      }
      // Each kind went by its own frame — none fell back to a plain value. (The states of the clients on a link as the
      // next one; those of the one sent everything, each by itself.)
      expect([...frames.keys()].sort()).toEqual([...(match.drive ? [`cmd:${FRAME.Commands}`] : []), `hello:${FRAME.Hello}`, `state:${FRAME.State}`, `state:${FRAME.StateNext}`]);
      // And the bytes are a fraction of the JSON's characters.
      expect(bytes).toBeLessThan(chars * 0.4);
    }, 120_000);
  }

  test("a client behind a link that packs every message plays the same match: its replica is the server's state, tick by tick", () => {
    const { server, link, driver, replica } = serve({ ...MATCHES[0]!.recipe }, { link: { copy: "wire" } });
    for (let t = 0; t < 64 * 6; t++) {
      server.step();
      if (replica.stateHash() !== server.sim.stateHash()) throw new Error(`the replica differs from the server after tick ${t + 1}`);
    }
    expect(driver.step).toBe(64 * 6);
    expect(link.stats.down).toBe(64 * 6 + 1);
    expect(link.stats.downBytes).toBeGreaterThan(0);
    expect(link.stats.downChars).toBe(0);
  }, 60_000);
});

describe("the loopback's wire", () => {
  test("told to pack, it hands over an equal message that shares nothing, and counts the bytes each way", () => {
    const link = loopback<{ n: number; at: number[] }, { n: number }>({ copy: "wire" });
    const sent = { n: 1, at: [1, 2, 3] };
    const got: { n: number; at: number[] }[] = [];
    link.server.receive((m) => void got.push(m));
    link.client.receive(() => {});
    link.client.send(sent);
    link.server.send({ n: 300 });
    expect(got[0]).toEqual(sent);
    expect(got[0]).not.toBe(sent);
    expect(got[0]!.at).not.toBe(sent.at);
    expect([link.stats.upBytes, link.stats.downBytes]).toEqual([pack(sent).length, pack({ n: 300 }).length]);
  });

  test("what is no plain data does not travel: the sender is told", () => {
    const link = loopback<unknown, unknown>({ copy: "wire" });
    link.server.receive(() => {});
    expect(() => link.client.send({ f: () => 1 })).toThrow("plain data");
  });
});

describe("unpack", () => {
  test("bytes that are no message are bad, in words — never thrown", () => {
    const good = pack({ t: "state", n: 5, tick: 4, step: 4, ack: 4, held: 0, patch: { o: { x: 1.5 } }, events: [] });
    expect(unpack(good).bad).toBeUndefined();
    const cases: Uint8Array[] = [new Uint8Array(0), new Uint8Array([0x0f]), good.subarray(0, good.length - 1), new Uint8Array([...good, 0]), new Uint8Array([0, 0xad, 0xff, 0xff, 0xff, 0x7f]), new Uint8Array([0, 0xab, 5, 0xff, 0xfe, 0xfd, 0xfc, 0xfb])];
    for (const bytes of cases) {
      const got = unpack(bytes);
      expect(got.message).toBeUndefined();
      expect(got.why).toBe("malformed");
      expect(got.bad!.length).toBeGreaterThan(10);
    }
    expect(unpack("text" as unknown as Uint8Array).why).toBe("malformed");
    expect(unpack(good, good.length - 1).bad).toContain("is the most one may be");
  });
});
