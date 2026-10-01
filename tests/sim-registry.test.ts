/**
 * The registry helpers (foundation §3.2, P0.2): Registry (order, duplicates,
 * lookups, indices, plain data, freezing), deepFreeze and contentHash.
 */
import { describe, expect, test } from "bun:test";
import { contentHash, deepFreeze, notPlainData, Registry, TEST_PREFIX, type Def } from "../src/sim/registry";

interface GunDef extends Def {
  readonly damage: number;
  readonly fire: { readonly rpm: number; readonly recoil: readonly number[] };
  readonly tags: readonly string[];
}

const gun = (id: string, damage = 30): GunDef => ({ id, damage, fire: { rpm: 600, recoil: [0, 0.01, 0.02] }, tags: ["rifle"] });

describe("Registry", () => {
  test("keeps definitions in registration order and finds them by id and index", () => {
    const r = new Registry<GunDef>("gun").add(gun("carbine"), gun("scattergun")).add(gun("longshot"));
    expect(r.all.map((d) => d.id)).toEqual(["carbine", "scattergun", "longshot"]);
    expect(r.size).toBe(3);
    expect(r.get("scattergun").id).toBe("scattergun");
    expect(r.find("longshot")?.id).toBe("longshot");
    expect(r.find("ak47")).toBeUndefined();
    expect(r.has("carbine")).toBe(true);
    expect(r.has("ak47")).toBe(false);
    expect(["carbine", "scattergun", "longshot"].map((id) => r.index(id))).toEqual([0, 1, 2]);
  });

  test("an unknown id throws, naming the registry and what it knows", () => {
    const r = new Registry<GunDef>("gun").add(gun("carbine"), gun("sidearm"));
    expect(() => r.get("ak47")).toThrow('Unknown gun "ak47" (known: carbine, sidearm)');
    expect(() => r.index("ak47")).toThrow('Unknown gun "ak47"');
    expect(() => new Registry<GunDef>("gun").get("x")).toThrow("(known: none)");
  });

  test("a duplicate id throws, across calls and within one batch; a bad batch adds nothing", () => {
    const r = new Registry<GunDef>("gun").add(gun("carbine"));
    expect(() => r.add(gun("carbine"))).toThrow('Duplicate gun "carbine"');
    expect(() => r.add(gun("ak47"), gun("m4"), gun("ak47"))).toThrow('Duplicate gun "ak47"');
    expect(r.all.map((d) => d.id)).toEqual(["carbine"]);
    expect(() => r.add(gun("m4"), { ...gun("bad"), damage: Number.NaN })).toThrow('gun "bad": damage is NaN');
    expect(r.has("m4")).toBe(false);
    expect(() => r.add({ ...gun("x"), id: "" })).toThrow("needs an id");
  });

  test("definitions must be plain data: no functions, undefined, non-finite numbers, class instances or cycles", () => {
    const r = new Registry<Def & Record<string, unknown>>("thing");
    expect(() => r.add({ id: "f", step: () => 0 })).toThrow('thing "f": step is a function (definitions are plain data)');
    expect(() => r.add({ id: "u", fire: { rpm: undefined } })).toThrow("fire.rpm is undefined");
    expect(() => r.add({ id: "i", recoil: [0, Infinity] })).toThrow("recoil[1] is Infinity");
    expect(() => r.add({ id: "m", table: new Map() })).toThrow("table is a Map");
    expect(() => r.add({ id: "h", list: [1, , 3] })).toThrow("list[1] is undefined");
    const loop: Def & Record<string, unknown> = { id: "loop" };
    loop.self = loop;
    expect(() => r.add(loop)).toThrow("self refers back to itself");
    expect(r.size).toBe(0);
    // Shared parts are fine (not a cycle), and so are null and objects without a prototype.
    const shared = { rpm: 60 };
    r.add({ id: "ok", a: shared, b: shared, none: null, bare: Object.assign(Object.create(null), { x: 1 }) });
    expect(r.size).toBe(1);
  });

  test("definitions are frozen all the way down", () => {
    const r = new Registry<GunDef>("gun").add(gun("carbine"));
    const d = r.get("carbine") as unknown as { damage: number; fire: { rpm: number; recoil: number[] }; tags: string[] };
    expect(() => {
      d.damage = 99;
    }).toThrow();
    expect(() => {
      d.fire.rpm = 1;
    }).toThrow();
    expect(() => {
      d.fire.recoil[0] = 1;
    }).toThrow();
    expect(() => {
      d.tags.push("x");
    }).toThrow();
    expect(r.get("carbine").damage).toBe(30);
  });

  test("a test's own definition can be removed again: lookups, order and indices are as if it never was", () => {
    const r = new Registry<GunDef>("gun").add(gun("carbine"), gun(`${TEST_PREFIX}burst`), gun("sidearm"), gun(`${TEST_PREFIX}slug`));
    const all = r.all;
    r.remove(`${TEST_PREFIX}burst`);
    expect(r.all.map((d) => d.id)).toEqual(["carbine", "sidearm", `${TEST_PREFIX}slug`]);
    expect(all).toBe(r.all);
    expect([r.size, r.has(`${TEST_PREFIX}burst`), r.find(`${TEST_PREFIX}burst`)]).toEqual([3, false, undefined]);
    expect(["carbine", "sidearm", `${TEST_PREFIX}slug`].map((id) => r.index(id))).toEqual([0, 1, 2]);
    expect(() => r.index(`${TEST_PREFIX}burst`)).toThrow("Unknown gun");
    // The id is free again, and a definition added later goes to the end.
    r.add(gun(`${TEST_PREFIX}burst`, 9));
    expect([r.get(`${TEST_PREFIX}burst`).damage, r.index(`${TEST_PREFIX}burst`)]).toEqual([9, 3]);
  });

  test("only a test's definitions are removed: content stays, and an unknown id throws", () => {
    const r = new Registry<GunDef>("gun").add(gun("carbine"), gun(`${TEST_PREFIX}burst`));
    expect(() => r.remove("carbine")).toThrow(`Only test definitions (ids starting with "${TEST_PREFIX}") are removed, not gun "carbine"`);
    expect(() => r.remove(`${TEST_PREFIX}nothing`)).toThrow(`Unknown gun "${TEST_PREFIX}nothing"`);
    expect(r.all.map((d) => d.id)).toEqual(["carbine", `${TEST_PREFIX}burst`]);
  });
});

describe("deepFreeze and notPlainData", () => {
  test("deepFreeze returns the same object, frozen through nested objects and arrays", () => {
    const shared = { n: 1 };
    const v = { a: [shared, { b: [1, 2] }], c: shared };
    expect(deepFreeze(v)).toBe(v);
    expect([v, v.a, shared, v.a[1], (v.a[1] as { b: number[] }).b].every((o) => Object.isFrozen(o))).toBe(true);
    expect(deepFreeze(3)).toBe(3);
    expect(deepFreeze(null)).toBeNull();
  });

  test("notPlainData accepts what JSON round-trips exactly", () => {
    const v = { id: "x", n: -0.5, s: "a", t: true, z: null, list: [[1], { k: "v" }] };
    expect(notPlainData(v)).toBeNull();
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
    expect(notPlainData(Number.NaN)).toBe("the value is NaN");
    expect(notPlainData(10n)).toBe("the value is a bigint");
  });
});

describe("contentHash", () => {
  const registries = (...defs: GunDef[][]) => defs.map((list, i) => new Registry<GunDef>(`r${i}`).add(...list));

  test("is equal for equal content and ignores the order fields were written in", () => {
    const a = registries([gun("carbine"), gun("sidearm", 26)]);
    const b = registries([{ tags: ["rifle"], fire: { recoil: [0, 0.01, 0.02], rpm: 600 }, damage: 30, id: "carbine" }, gun("sidearm", 26)]);
    expect(contentHash(a)).toBe(contentHash(b));
  });

  test("changes with any number, the definitions' order, the registries' order or names", () => {
    const base = contentHash(registries([gun("carbine"), gun("sidearm", 26)], [gun("he")]));
    expect(contentHash(registries([gun("carbine"), gun("sidearm", 27)], [gun("he")]))).not.toBe(base);
    expect(contentHash(registries([gun("sidearm", 26), gun("carbine")], [gun("he")]))).not.toBe(base);
    expect(contentHash(registries([gun("he")], [gun("carbine"), gun("sidearm", 26)]))).not.toBe(base);
    const renamed = [new Registry<GunDef>("gun").add(gun("carbine"), gun("sidearm", 26)), new Registry<GunDef>("r1").add(gun("he"))];
    expect(contentHash(renamed)).not.toBe(base);
    expect(contentHash(registries([gun("carbine"), { ...gun("sidearm", 26), fire: { rpm: 600, recoil: [0, 0.01, 0.021] } }], [gun("he")]))).not.toBe(base);
  });

  test("leaves test-only definitions out, so a test adding one never changes it", () => {
    const r = new Registry<GunDef>("gun").add(gun("carbine"));
    const before = contentHash([r]);
    r.add(gun(`${TEST_PREFIX}burst`));
    expect(contentHash([r])).toBe(before);
    r.add(gun("ak47"));
    expect(contentHash([r])).not.toBe(before);
  });

  test("is a fixed function of the content (the same number in every run and engine build)", () => {
    expect(contentHash([])).toBe(contentHash([]));
    expect(contentHash(registries([gun("carbine")]))).toBe(0x81797e9b);
  });
});
