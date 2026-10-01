/**
 * A bot's memory (sim/bot-memory.ts; docs/plan M2.3): what it saw (who, where, when) and what it heard (where, when,
 * what kind, how unsure — never who) are kept apart, and read through one small API: what did I see, what did I hear,
 * how long ago, how sure, where should I look.
 */
import { describe, expect, test } from "bun:test";
import { ageOf, blurOf, createMemory, doubtOf, foeSeen, hear, isSight, lastHeard, lastSeen, leadOf, MEMORY, see, seenOf } from "../src/sim/bot-memory";
import { hashValue } from "../src/sim/hash";
import { createBotBrain } from "../src/sim/state";

describe("what it saw", () => {
  test("a sight is who, where and when; the same enemy seen again is the same record, moved", () => {
    const m = createMemory();
    expect([lastSeen(m), seenOf(m, 7)]).toEqual([null, null]);
    see(m, 7, 10, 4, 1.5);
    expect(lastSeen(m)).toEqual({ id: 7, x: 10, y: 4, at: 1.5 });
    const record = seenOf(m, 7);
    see(m, 7, 11, 5, 1.75);
    expect(seenOf(m, 7)).toBe(record);
    expect(record).toEqual({ id: 7, x: 11, y: 5, at: 1.75 });
    expect(m.seen).toHaveLength(1);
  });

  test("the latest sight comes first; the newest few enemies are kept, the oldest pushed out", () => {
    const m = createMemory();
    for (let id = 1; id <= MEMORY.seen; id++) see(m, id, id, 0, id);
    expect(m.seen.map((f) => f.id)).toEqual([4, 3, 2, 1]);
    // One seen before comes back to the front; nothing is lost.
    see(m, 2, 20, 0, 5);
    expect(m.seen.map((f) => f.id)).toEqual([2, 4, 3, 1]);
    expect(lastSeen(m)).toEqual({ id: 2, x: 20, y: 0, at: 5 });
    // A fifth face: the one seen longest ago goes.
    see(m, 9, 9, 9, 6);
    expect(m.seen.map((f) => f.id)).toEqual([9, 2, 4, 3]);
    expect([seenOf(m, 1), seenOf(m, 3)?.at]).toEqual([null, 3]);
  });

  test("the one a soldier-brained bot fights or has lost: its target's record, nobody's without a target", () => {
    const b = createBotBrain();
    see(b.memory, 3, 12, 6, 2);
    see(b.memory, 5, 1, 1, 3);
    expect(foeSeen(b)).toBeNull();
    b.targetId = 3;
    expect(foeSeen(b)).toEqual({ id: 3, x: 12, y: 6, at: 2 });
    b.targetId = 8;
    expect(foeSeen(b)).toBeNull();
  });
});

describe("what it heard", () => {
  test("a sound is a place, a time, a kind and how unsure — never who; a newer one replaces it", () => {
    const m = createMemory();
    expect(lastHeard(m)).toBeNull();
    hear(m, 30, 10, 2, "shot", 2.4);
    expect(lastHeard(m)).toEqual({ x: 30, y: 10, at: 2, kind: "shot", r: 2.4 });
    expect(Object.keys(lastHeard(m)!).sort()).toEqual(["at", "kind", "r", "x", "y"]);
    hear(m, 5, 5, 3, "step", 0.5);
    expect(lastHeard(m)).toEqual({ x: 5, y: 5, at: 3, kind: "step", r: 0.5 });
    // Hearing leaves what it saw alone.
    expect(m.seen).toEqual([]);
  });

  test("the farther a sound, the less sure its place", () => {
    expect(blurOf(0)).toBe(MEMORY.least);
    expect(blurOf(10)).toBeCloseTo(MEMORY.blur * 10, 12);
    expect(blurOf(30)).toBeGreaterThan(blurOf(10) * 2.9);
  });
});

describe("how long ago, how sure", () => {
  test("a fact's age is the time since; no fact is infinitely old", () => {
    const m = createMemory();
    see(m, 1, 0, 0, 2);
    hear(m, 0, 0, 3.5, "noise", 1);
    expect([ageOf(lastSeen(m), 4), ageOf(lastHeard(m), 4), ageOf(null, 4)]).toEqual([2, 0.5, Infinity]);
  });

  test("a sight is exact when made, a sound as unsure as it was heard; both grow unsure as time passes", () => {
    const m = createMemory();
    see(m, 1, 0, 0, 2);
    hear(m, 0, 0, 2, "shot", 3);
    expect([doubtOf(lastSeen(m), 2), doubtOf(lastHeard(m), 2), doubtOf(null, 2)]).toEqual([0, 3, Infinity]);
    expect(doubtOf(lastSeen(m), 4)).toBeCloseTo(2 * MEMORY.drift, 12);
    expect(doubtOf(lastHeard(m), 4)).toBeCloseTo(3 + 2 * MEMORY.drift, 12);
  });
});

describe("where to go and look", () => {
  test("the latest of the two; a sound leads only when it came after the last sight", () => {
    const m = createMemory();
    expect(leadOf(m)).toBeNull();
    hear(m, 30, 10, 1, "noise", 1);
    expect(leadOf(m)).toBe(lastHeard(m)!);
    expect(isSight(leadOf(m)!)).toBe(false);
    see(m, 4, 12, 6, 2);
    expect(leadOf(m)).toBe(lastSeen(m)!);
    expect(isSight(leadOf(m)!)).toBe(true);
    // Heard in the very tick it was watching its foe: its eyes stay on what it saw.
    hear(m, 30, 10, 2, "shot", 1);
    expect(isSight(leadOf(m)!)).toBe(true);
    // Heard after it lost it: the sound leads.
    hear(m, 31, 11, 2.25, "step", 0.4);
    expect(leadOf(m)).toEqual({ x: 31, y: 11, at: 2.25, kind: "step", r: 0.4 });
  });
});

describe("in the state", () => {
  test("a new brain's memory is empty, plain data that hashes and survives JSON", () => {
    const b = createBotBrain();
    expect(b.memory).toEqual(createMemory());
    expect(b.memory).toEqual({ seen: [], heard: null });
    expect([b.throwX, b.throwY]).toEqual([0, 0]);
    see(b.memory, 2, 1.5, 2.5, 0.25);
    hear(b.memory, 3, 4, 0.5, "blast", 2);
    const copy = JSON.parse(JSON.stringify(b)) as typeof b;
    expect(copy.memory).toEqual(b.memory);
    expect(hashValue(copy)).toBe(hashValue(b));
    const before = hashValue(b);
    hear(b.memory, 3, 4, 0.75, "blast", 2);
    expect(hashValue(b)).not.toBe(before);
  });
});
