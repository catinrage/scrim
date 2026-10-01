/**
 * The canonical hash (docs/plan M3.6, defect H4; sim/hash.ts): a value hashes
 * as its JSON image, so a state hashes the same before and after a JSON round
 * trip — whatever is in it — and two values that differ never write the same
 * words.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { Hasher, hashValue } from "../src/sim/hash";
import { createMatch } from "../src/sim/recipe";

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** NaNs with different bits: the quiet one, one with a payload, a negative one. */
function nans(): number[] {
  const f = new Float64Array(3);
  const u = new Uint32Array(f.buffer);
  f[0] = Number.NaN;
  u[2] = 0x000dead1;
  u[3] = 0x7ff80000;
  u[4] = 1;
  u[5] = 0xfff00000;
  return [...f];
}

describe("the hash is canonical", () => {
  test("−0 hashes as 0, alone and inside a value", () => {
    expect(hashValue(-0)).toBe(hashValue(0));
    expect(hashValue({ vx: -0, list: [-0, 1] })).toBe(hashValue({ vx: 0, list: [0, 1] }));
    expect(new Hasher().num(-0).digest()).toBe(new Hasher().num(0).digest());
  });

  test("every NaN hashes alike — and as JSON writes it: null; so do ±Infinity", () => {
    const all = nans();
    expect(all.every((n) => Number.isNaN(n))).toBe(true);
    for (const n of [...all, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(hashValue(n)).toBe(hashValue(null));
      expect(hashValue({ hp: n })).toBe(hashValue({ hp: null }));
      expect(new Hasher().value(n).digest()).toBe(new Hasher().value(null).digest());
    }
  });

  test("an array's holes and its undefined items hash as null; a key whose value is undefined is left out", () => {
    const holed: unknown[] = [1, , 3]; // eslint-disable-line no-sparse-arrays
    expect(hashValue(holed)).toBe(hashValue([1, null, 3]));
    expect(hashValue([1, undefined, 3])).toBe(hashValue([1, null, 3]));
    expect(hashValue({ a: 1, gone: undefined, b: 2 })).toBe(hashValue({ a: 1, b: 2 }));
    expect(new Hasher().value(holed).digest()).toBe(new Hasher().value([1, null, 3]).digest());
    expect(new Hasher().value({ a: 1, gone: undefined }).digest()).toBe(new Hasher().value({ a: 1 }).digest());
  });

  test("any plain value hashes the same before and after a JSON round trip", () => {
    const holed: unknown[] = [];
    holed[3] = "last";
    const nasty: unknown[] = [
      0,
      -0,
      1,
      -1,
      0.1,
      2 ** 31,
      -(2 ** 31),
      2 ** 32 + 0.5,
      Number.MAX_SAFE_INTEGER,
      Number.MIN_VALUE,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "",
      "wall",
      "día ☂",
      true,
      false,
      null,
      [],
      {},
      [[], {}, [{}]],
      holed,
      { x: -0, y: Number.NaN, z: undefined, list: [undefined, -0, { deep: [Number.NEGATIVE_INFINITY] }], 10: "ten", 2: "two" },
    ];
    for (const v of nasty) expect({ v, same: hashValue(json(v)) === hashValue(v) }).toEqual({ v, same: true });
    expect(hashValue(json(nasty))).toBe(hashValue(nasty));
  });

  test("a fight's state, with a −0 and a NaN put in it, hashes the same after a JSON round trip", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 5 });
    const none = new Map<number, never>();
    for (let t = 0; t < 400; t++) sim.step(none);
    const state = structuredClone(sim.state);
    expect(hashValue(json(state))).toBe(hashValue(state));
    state.soldiers[0]!.vx = -0;
    state.soldiers[1]!.hp = Number.NaN;
    const copy = json(state);
    expect(Object.is(copy.soldiers[0]!.vx, 0)).toBe(true);
    expect(copy.soldiers[1]!.hp).toBeNull();
    expect(hashValue(copy)).toBe(hashValue(state));
  });
});

describe("the hash tells values apart", () => {
  test("what differs hashes differently: a type, a key, a value, an order, where an object ends", () => {
    const values: unknown[] = [
      null,
      0,
      1,
      1.5,
      "1",
      "",
      true,
      false,
      [],
      {},
      [0],
      [null],
      [[]],
      [1, 2],
      [2, 1],
      [[1], 2],
      [1, [2]],
      "ab",
      ["a", "b"],
      { a: 1 },
      { b: 1 },
      { a: 2 },
      { a: "1" },
      { a: 1, b: 2 },
      { b: 2, a: 1 },
      // The same leaves, another nesting: the old hash could not tell these two apart.
      { a: { b: 1 }, c: 2 },
      { a: { b: 1, c: 2 } },
      { a: [], b: {} },
      { a: {}, b: [] },
    ];
    const hashes = values.map((v) => hashValue(v));
    expect(new Set(hashes).size).toBe(values.length);
    const old = values.map((v) => new Hasher().value(v).digest());
    expect(new Set(old).size).toBe(values.length);
  });

  test("one bit of one number changes it", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 5 });
    const before = sim.stateHash();
    const s = sim.state.soldiers[0]!;
    s.x += 2 ** -40;
    expect(sim.stateHash()).not.toBe(before);
    expect(hashValue(1 + 2 ** -52)).not.toBe(hashValue(1));
  });
});
