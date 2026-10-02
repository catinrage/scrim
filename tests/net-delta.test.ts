/**
 * A state's delta (net/delta.ts): `diffInto` makes a server's shadow of what
 * a client holds (`shadowOf`) the live state's equal again and answers the
 * patch; `applyPatch` does the same to the client's copy, in place. Checked
 * on small values, on random plain data, and on real matches — bots fighting,
 * soldiers joining and leaving, a restart — where the copy must hash as the
 * sim does after every tick, across a JSON round trip, with every record that
 * stays the object it was.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { applyPatch, diffInto, plainOf, rosterChanged, shadowOf, type ObjectPatch, type StatePatch } from "../src/net/delta";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { hashValue } from "../src/sim/hash";
import { createMatch } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import { clonePlain } from "../src/sim/snapshot";
import type { SimState } from "../src/sim/state";

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A patch's own keys (one that changed its root in place). */
const parts = (patch: StatePatch | null): ObjectPatch["o"] => (patch as ObjectPatch).o;

/**
 * A shadow and a client's copy of `was`; `to` is diffed into the shadow and the patch (through JSON) applied to the
 * copy. `shadow`: what the shadow holds afterwards, as plain data.
 */
function carry<T extends object>(was: T, to: T): { patch: StatePatch | null; shadow: T; copy: T } {
  const shadow = shadowOf(was);
  const copy = clonePlain(was);
  const patch = diffInto(shadow, to);
  if (patch) applyPatch(copy, json(patch));
  return { patch, shadow: plainOf(shadow) as T, copy };
}

describe("diffInto and applyPatch", () => {
  test("equal values make no patch", () => {
    const v = { a: 1, b: [1, 2, { c: "x" }], d: { e: null, f: true } };
    expect(carry(v, clonePlain(v)).patch).toBeNull();
  });

  test("changed, new and lost keys, at any depth", () => {
    const was = { a: 1, b: { c: 2, d: "x", gone: 5 }, keep: [1, 2, 3], e: null as number | null };
    const to = { a: 2, b: { c: 2, d: "y", fresh: { deep: [1] } }, keep: [1, 2, 3], e: 4, more: true };
    const { patch, shadow, copy } = carry<object>(was, to);
    expect(patch).toEqual({ o: { a: 2, b: { o: { d: "y", fresh: { s: { deep: [1] } } }, d: ["gone"] }, e: 4, more: true } });
    expect(shadow).toEqual(to);
    expect(copy).toEqual(to);
  });

  test("a list by place: its places that changed, and its length when it grew or shrank", () => {
    expect(carry({ l: [1, 2, 3] }, { l: [1, 5, 3] }).patch).toEqual({ o: { l: { a: [1, 5] } } });
    const grown = carry({ l: [1, 2] }, { l: [1, 2, 3, 4] });
    expect(grown.patch).toEqual({ o: { l: { a: [2, 3, 3, 4], n: 4 } } });
    expect(grown.copy).toEqual({ l: [1, 2, 3, 4] });
    const shrunk = carry({ l: [{ x: 1 }, { x: 2 }, { x: 3 }] }, { l: [{ x: 9 }] });
    expect(shrunk.patch).toEqual({ o: { l: { a: [0, { o: { x: 9 } }], n: 1 } } });
    expect(shrunk.copy).toEqual({ l: [{ x: 9 }] });
    expect(carry({ l: [1, 2] }, { l: [] as number[] }).copy).toEqual({ l: [] });
  });

  test("records with a number of their own stay the objects they were when one comes, goes or changes places", () => {
    const was = { list: [{ id: 1, x: 0 }, { id: 2, x: 0 }, { id: 3, x: 0 }] };
    const to = { list: [{ id: 3, x: 5 }, { id: 1, x: 0 }, { id: 7, x: 1 }] };
    const copy = clonePlain(was);
    const [one, , three] = copy.list;
    const patch = diffInto(shadowOf(was), to)!;
    expect(patch).toEqual({ o: { list: { k: "id", l: [3, 1, 7], u: [3, { o: { x: 5 } }, 7, { s: { id: 7, x: 1 } }] } } });
    expect(rosterChanged(parts(patch).list)).toBe(true);
    applyPatch(copy, json(patch));
    expect(copy).toEqual(to);
    expect(copy.list[0]).toBe(three!);
    expect(copy.list[1]).toBe(one!);
    // Items are told apart by `uid`.
    const items = carry({ items: [{ uid: 4, mag: 30 }, { uid: 9, mag: 7 }] }, { items: [{ uid: 9, mag: 6 }] });
    expect(items.patch).toEqual({ o: { items: { k: "uid", l: [9], u: [9, { o: { mag: 6 } }] } } });
    expect(items.copy).toEqual({ items: [{ uid: 9, mag: 6 }] });
  });

  test("the same records in the same order are changed where they are, by place", () => {
    const was = { list: [{ id: 1, x: 0 }, { id: 2, x: 0 }] };
    const to = { list: [{ id: 1, x: 0 }, { id: 2, x: 4 }] };
    const { patch, copy } = carry(was, to);
    expect(patch).toEqual({ o: { list: { a: [1, { o: { x: 4 } }] } } });
    expect(rosterChanged(parts(patch).list)).toBe(false);
    expect(copy).toEqual(to);
  });

  test("a list whose records share a number (a team's sightings by the enemy's id) is patched by place", () => {
    const was = { seen: [{ team: 0, id: 5, at: 1 }, { team: 1, id: 5, at: 1 }] };
    const to = { seen: [{ team: 0, id: 5, at: 2 }, { team: 0, id: 6, at: 2 }, { team: 1, id: 5, at: 1 }] };
    const { patch, copy } = carry(was, to);
    expect((parts(patch).seen as { k?: string }).k).toBeUndefined();
    expect(copy).toEqual(to);
  });

  test("a record that is another kind now, or a list replaced by something else, counts as a changed roster", () => {
    const kind = diffInto(shadowOf({ list: [{ id: 1, kind: "pickup" }] }), { list: [{ id: 1, kind: "rack" }] })!;
    expect(rosterChanged(parts(kind).list)).toBe(true);
    expect(rosterChanged(undefined)).toBe(false);
    expect(rosterChanged({ s: [] })).toBe(true);
    expect(rosterChanged({ a: [], n: 0 })).toBe(true);
  });

  test("equality is the canonical hash's: −0 is 0, NaN is NaN, an undefined key is not there", () => {
    expect(carry({ v: 0 }, { v: -0 }).patch).toBeNull();
    expect(carry({ v: Number.NaN }, { v: Number.NaN }).patch).toBeNull();
    expect(carry<{ v: number; w?: number }>({ v: 1 }, { v: 1, w: undefined }).patch).toBeNull();
    const lost = carry<{ v: number; w?: number }>({ v: 1, w: 2 }, { v: 1, w: undefined });
    expect(lost.patch).toEqual({ o: {}, d: ["w"] });
    expect(lost.copy).toEqual({ v: 1 });
  });

  test("an object's keys keep the live one's order: new ones at its end go in place, any other order goes whole", () => {
    const keys = (v: object): string => Object.keys(v).join();
    // A key more at the end, a key gone from the middle: changed in place.
    const grown = carry<{ rec: Record<string, number> }>({ rec: { a: 1, b: 2, c: 3 } }, { rec: { a: 1, c: 3, z: 9 } });
    expect(grown.patch).toEqual({ o: { rec: { o: { z: 9 }, d: ["b"] } } });
    expect([keys(grown.copy.rec), keys(grown.shadow.rec)]).toEqual(["a,c,z", "a,c,z"]);
    // The same keys another way round, or a new key before an old one: the live object is another one, and goes whole.
    const turned = carry<{ rec: Record<string, number> }>({ rec: { a: 1, b: 2 } }, { rec: { b: 2, a: 1 } });
    expect(turned.patch).toEqual({ o: { rec: { s: { b: 2, a: 1 } } } });
    expect([keys(turned.copy.rec), keys(turned.shadow.rec)]).toEqual(["b,a", "b,a"]);
    const between = carry<{ rec: Record<string, number> }>({ rec: { a: 1, c: 3 } }, { rec: { a: 1, b: 2, c: 3 } });
    expect(between.patch).toEqual({ o: { rec: { s: { a: 1, b: 2, c: 3 } } } });
    expect(hashValue(between.copy)).toBe(hashValue({ rec: { a: 1, b: 2, c: 3 } }));
    // Among records with ids, one whose keys turned is sent whole; the others stay the objects they were.
    const was = { list: [{ id: 1, a: 1, b: 2 }, { id: 2, a: 1, b: 2 }] };
    const to = { list: [{ id: 1, a: 1, b: 2 }, { id: 2, b: 5, a: 1 }] } as unknown as typeof was;
    const copy = clonePlain(was);
    const first = copy.list[0];
    applyPatch(copy, json(diffInto(shadowOf(was), to)!));
    expect([hashValue(copy), copy.list[0]]).toEqual([hashValue(to), first]);
    // The root itself cannot be replaced: it is refilled, and is still the object it was.
    const root = { a: 1, b: { n: 1 } } as Record<string, unknown>;
    const shadow = shadowOf(root);
    const patch = diffInto(shadow, { b: { n: 2 }, a: 1 });
    expect(patch).toEqual({ w: { b: { n: 2 }, a: 1 } });
    applyPatch(root, json(patch!));
    expect([keys(root), keys(plainOf(shadow) as object), hashValue(root)]).toEqual(["b,a", "b,a", hashValue({ b: { n: 2 }, a: 1 })]);
    // … and the shadow goes on from there.
    expect(diffInto(shadow, { b: { n: 2 }, a: 1 })).toBeNull();
    expect(diffInto(shadow, { b: { n: 3 }, a: 1 })).toEqual({ o: { b: { o: { n: 3 } } } });
  });

  test("a patch shares nothing with the live state, nor the shadow with either", () => {
    const live = { a: { list: [{ id: 1, deep: { n: 1 } }] }, b: null as { n: number[] } | null };
    const shadow = shadowOf({ a: { list: [] as { id: number; deep: { n: number } }[] }, b: null as { n: number[] } | null });
    live.b = { n: [1, 2] };
    const patch = diffInto(shadow, live)!;
    const before = JSON.stringify(patch);
    live.a.list[0]!.deep.n = 99;
    live.b.n.push(3);
    // Neither the patch nor the shadow moved with the live state …
    expect(JSON.stringify(patch)).toBe(before);
    expect(plainOf(shadow)).toEqual({ a: { list: [{ id: 1, deep: { n: 1 } }] }, b: { n: [1, 2] } });
    // … and what the copy takes from the patch is its own: writing into the copy leaves the shadow as it is.
    const copy = { a: { list: [] as { id: number; deep: { n: number } }[] }, b: null as { n: number[] } | null };
    applyPatch(copy, patch);
    copy.a.list[0]!.deep.n = -5;
    copy.b!.n.length = 0;
    expect(plainOf(shadow)).toEqual({ a: { list: [{ id: 1, deep: { n: 1 } }] }, b: { n: [1, 2] } });
  });

  test("a patch made against another copy is refused, saying so", () => {
    const patch = diffInto(shadowOf({ a: { b: 1 }, l: [{ id: 1 }, { id: 2 }] }), { a: { b: 2 }, l: [{ id: 2 }, { id: 1 }] })!;
    expect(() => applyPatch({ a: 5, l: [] }, patch)).toThrow("does not fit");
    expect(() => applyPatch({ a: { b: 1 }, l: [{ id: 1 }] }, patch)).toThrow("no record 2");
  });
});

type Plain = null | boolean | number | string | Plain[] | { [k: string]: Plain };

/** A random plain value: numbers (whole, fractional, −0), strings, booleans, null, lists (of records with ids, sometimes) and records. */
function randomValue(rng: Rng, depth: number): Plain {
  const roll = rng.next();
  if (depth <= 0 || roll < 0.4) {
    const kind = rng.int(0, 6);
    if (kind === 0) return rng.int(-5, 50);
    if (kind === 1) return rng.range(-10, 10);
    if (kind === 2) return rng.chance(0.5);
    if (kind === 3) return null;
    if (kind === 4) return -0;
    return rng.pick(["a", "b", "carbine", ""]);
  }
  if (roll < 0.6) {
    // Records with ids: unique mostly, so both the keyed and the by-place ways are taken.
    const n = rng.int(0, 6);
    const ids = Array.from({ length: n }, (_, i) => (rng.chance(0.08) ? 1 : i + 1));
    return ids.map((id) => ({ id, v: randomValue(rng, depth - 1) }));
  }
  if (roll < 0.8) return Array.from({ length: rng.int(0, 5) }, () => randomValue(rng, depth - 1));
  const out: { [k: string]: Plain } = {};
  for (let i = rng.int(0, 5); i > 0; i--) out[rng.pick(["x", "y", "hp", "items", "bot", "mode", "s", "o", "a", "k", "d", "n", "l", "u"])] = randomValue(rng, depth - 1);
  return out;
}

/** `v` with some of it changed: values replaced, list members shuffled, dropped and added, keys lost and gained. */
function mutate(rng: Rng, v: Plain, depth: number): Plain {
  if (v === null || typeof v !== "object") return rng.chance(0.3) ? randomValue(rng, depth) : v;
  if (rng.chance(0.08)) return randomValue(rng, depth);
  if (Array.isArray(v)) {
    let out = v.map((x) => mutate(rng, x, depth - 1));
    if (rng.chance(0.3)) out = out.filter(() => !rng.chance(0.3));
    if (rng.chance(0.3)) out.push(randomValue(rng, depth - 1));
    if (rng.chance(0.2)) out.reverse();
    if (rng.chance(0.15) && out.length > 0) out.unshift({ id: rng.int(20, 40), v: 0 });
    return out;
  }
  const out: { [k: string]: Plain } = {};
  for (const k in v) if (!rng.chance(0.1)) out[k] = mutate(rng, v[k]!, depth - 1);
  if (rng.chance(0.2)) out[rng.pick(["x", "fresh", "o", "s"])] = randomValue(rng, depth - 1);
  return out;
}

describe("a value brought whole that the copy has already", () => {
  test("a record with the same number and the same keys stays the object it was, and so does every record under it", () => {
    // Arrange
    const copy = { tick: 1, soldiers: [{ id: 1, hp: 100, items: [{ uid: 5, ammo: 3 }, { uid: 6, ammo: 1 }], at: { x: 1, y: 2 } }, { id: 2, hp: 50, items: [], at: { x: 0, y: 0 } }] };
    const [one, two] = copy.soldiers;
    const [gun, knife] = one!.items;
    const [list, at] = [one!.items, one!.at];

    // Act: a patch against an older state says the list again, the first soldier whole and a third one new.
    applyPatch(copy, { o: { soldiers: { k: "id", l: [1, 2, 3], u: [1, { s: { id: 1, hp: 80, items: [{ uid: 6, ammo: 0 }, { uid: 7, ammo: 9 }], at: { x: 3, y: 4 } } }, 3, { s: { id: 3, hp: 100, items: [], at: { x: 9, y: 9 } } }] } } });

    // Assert: the same objects where the same things are, with the new values; what is new is new.
    expect(copy.soldiers[0]).toBe(one!);
    expect(copy.soldiers[1]).toBe(two!);
    expect(one!.items).toBe(list);
    expect(one!.at).toBe(at);
    expect(one!.items[0]).toBe(knife!);
    expect(one!.items[1]).not.toBe(gun!);
    expect(copy.soldiers).toEqual([{ id: 1, hp: 80, items: [{ uid: 6, ammo: 0 }, { uid: 7, ammo: 9 }], at: { x: 3, y: 4 } }, { id: 2, hp: 50, items: [], at: { x: 0, y: 0 } }, { id: 3, hp: 100, items: [], at: { x: 9, y: 9 } }]);
  });

  test("a record with other keys, or with another number, is another record: it takes the old one's place", () => {
    const copy = { held: { uid: 5, ammo: 3 } as Record<string, number>, list: [{ id: 1, hp: 100 } as Record<string, number>] };
    const [held, first] = [copy.held, copy.list[0]];
    applyPatch(copy, { o: { held: { s: { uid: 6, ammo: 3 } }, list: { a: [0, { s: { id: 1, hp: 100, armour: 2 } }] } } });
    expect(copy.held).not.toBe(held);
    expect(copy.list[0]).not.toBe(first!);
    expect(copy).toEqual({ held: { uid: 6, ammo: 3 }, list: [{ id: 1, hp: 100, armour: 2 }] });
    // A list of what has no number is settled by place; one grown or shrunk is still the list it was.
    const points = { trail: [{ x: 1 }, { x: 2 }, { x: 3 }] };
    const [trail, p0] = [points.trail, points.trail[0]];
    applyPatch(points, { o: { trail: { s: [{ x: 5 }, { x: 6 }] } } });
    expect(points.trail).toBe(trail);
    expect(points.trail[0]).toBe(p0!);
    expect(points).toEqual({ trail: [{ x: 5 }, { x: 6 }] });
  });
});

describe("on random plain data", () => {
  test("a thousand changes carried one after another: the shadow and the copy are the live value's equal every time, through JSON", () => {
    const rng = new Rng(0x5eed);
    let live: Plain = { root: randomValue(rng, 5), list: [], more: {} };
    const shadow = shadowOf(live as object);
    const copy = clonePlain(live) as object;
    let patches = 0;
    /** How often each kind of node was made: every way of the patch is taken. */
    const made = { s: 0, o: 0, d: 0, a: 0, n: 0, k: 0, w: 0 };
    const count = (node: unknown): void => {
      if (node === null || typeof node !== "object") return;
      const p = node as Record<string, unknown>;
      if (Array.isArray(node)) return node.forEach(count);
      for (const key of ["s", "o", "d", "a", "n", "k", "w"] as const) if (p[key] !== undefined) made[key]++;
      if (p.s !== undefined || p.w !== undefined) return;
      for (const child of [p.o, p.a, p.u]) {
        if (Array.isArray(child)) child.forEach(count);
        else if (child) Object.values(child).forEach(count);
      }
    };
    for (let i = 0; i < 1000; i++) {
      live = mutate(rng, live, 5) as { [k: string]: Plain };
      if (live === null || typeof live !== "object" || Array.isArray(live)) live = { root: live };
      // What withers is grown again, so there is always something to change.
      if (i % 7 === 0) (live as { [k: string]: Plain }).more = randomValue(rng, 5);
      const patch = diffInto(shadow, live);
      if (patch) {
        patches++;
        count(patch);
        applyPatch(copy, json(patch));
      }
      if (hashValue(plainOf(shadow)) !== hashValue(live)) throw new Error(`the shadow parted from the live value at change ${i}`);
      if (hashValue(copy) !== hashValue(live)) throw new Error(`the copy parted from the live value at change ${i}`);
    }
    expect(patches).toBeGreaterThan(700);
    for (const [kind, n] of Object.entries(made)) expect({ kind, made: n > 5 }).toEqual({ kind, made: true });
    expect(json(copy)).toEqual(json(live));
  });
});

const NONE: CommandSet = new Map();

/** Follow a sim tick by tick through deltas alone: where the copy first parts from it, or null. `each`: before every tick. */
function follow(sim: { state: SimState; step(c: CommandSet): void; stateHash(): number }, ticks: number, each?: (t: number) => void, wire = json): { parted: string | null; chars: number; copy: SimState } {
  const shadow = shadowOf(sim.state);
  const copy = clonePlain(sim.state);
  let chars = 0;
  for (let t = 1; t <= ticks; t++) {
    each?.(t);
    sim.step(NONE);
    const patch = diffInto(shadow, sim.state);
    if (!patch) return { parted: `no patch for tick ${t}`, chars, copy };
    chars += JSON.stringify(patch).length;
    applyPatch(copy, wire(patch));
    if (hashValue(copy) !== sim.stateHash()) return { parted: `the copy differs after tick ${t}`, chars, copy };
    if (hashValue(plainOf(shadow)) !== sim.stateHash()) return { parted: `the shadow differs after tick ${t}`, chars, copy };
  }
  return { parted: null, chars, copy };
}

describe("on real matches", () => {
  test("bots fighting on Dust Yard for twenty seconds: the copy hashes as the sim after every tick, in a fraction of the state's size", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [4, 4], seed: 21 });
    const whole = JSON.stringify(sim.state).length;
    const { parted, chars } = follow(sim, 1280);
    expect(parted).toBeNull();
    expect(sim.log.length + sim.state.soldiers.reduce((n, s) => n + s.kills, 0)).toBeGreaterThan(0);
    // A tick's patch is a small part of the whole state.
    expect(chars / 1280).toBeLessThan(whole * 0.25);
  }, 60_000);

  test("soldiers join and leave, vehicles come and go, the match restarts: every record that stays is the object it was", () => {
    const { sim, players } = createMatch({ mode: "sandbox", map: DUST_VALLEY, bots: [2, 3], seed: 5, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: true } } });
    const me = players[0]!;
    let joined = -1;
    const seen = new Map<number, object>();
    let copyState: SimState | null = null;
    const identity: string[] = [];
    const each = (t: number): void => {
      if (t === 40) joined = sim.addSoldier({ name: "Late", team: 1, isBot: true }).id;
      if (t === 90) sim.spawnVehicle("pickup", 30.5, 30.5, 0.3);
      if (t === 130) sim.removeSoldier(joined);
      if (t === 170) sim.give(me, "scattergun");
      if (t === 210) sim.removeVehicles();
      if (t === 260) sim.reset();
      // The copy's soldiers and entities, as they were before this tick: each still there afterwards is the same object.
      if (!copyState) return;
      for (const r of [...copyState.soldiers, ...copyState.entities]) {
        const was = seen.get(r.id);
        if (was && was !== r && t !== 261) identity.push(`record ${r.id} is another object at tick ${t}`);
        seen.set(r.id, r);
      }
    };
    const shadow = shadowOf(sim.state);
    const copy = (copyState = clonePlain(sim.state));
    for (let t = 1; t <= 400; t++) {
      each(t);
      // The player runs, fires and switches; its command's optional parts come and go (an aim height, a ping, a plan).
      const cmd: Command = {
        ...idleCommand(t * 0.03),
        moveX: t % 90 < 60 ? 1 : -1,
        buttons: t % 50 < 20 ? BUTTON.Fire : 0,
        slot: t % 120 === 0 ? 1 : t % 120 === 60 ? 0 : -1,
        ...(t % 40 < 10 ? { aimZ: 1.4 } : {}),
        ...(t % 70 === 0 ? { ping: { kind: 0, x: 20, y: 20, target: -1 } } : {}),
      };
      sim.step(new Map([[me, cmd]]));
      const patch = diffInto(shadow, sim.state)!;
      applyPatch(copy, json(patch));
      if (hashValue(copy) !== sim.stateHash()) throw new Error(`the copy differs after tick ${t}`);
    }
    expect(identity).toEqual([]);
    expect(seen.size).toBeGreaterThan(80);
    // The player's own record never changed hands either, whatever its commands held.
    expect(copy.soldiers.find((s) => s.id === me)).toBe(seen.get(me) as never);
  }, 60_000);

  test("a patch applied as it is (no copy on the way) leaves the copy sharing nothing with the sim", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 3 });
    const { parted, copy } = follow(sim, 200, (t) => {
      if (t === 50) sim.addSoldier({ name: "Late", team: 0, isBot: true });
    }, (p) => p);
    expect(parted).toBeNull();
    const live = new Set<object>();
    const walk = (v: unknown, into: Set<object>): void => {
      if (v === null || typeof v !== "object") return;
      into.add(v);
      for (const k in v) walk((v as Record<string, unknown>)[k], into);
    };
    walk(sim.state, live);
    const mine = new Set<object>();
    walk(copy, mine);
    for (const o of mine) if (live.has(o)) throw new Error(`the copy holds one of the sim's own objects: ${JSON.stringify(o).slice(0, 80)}`);
  }, 60_000);
});
