/**
 * Team skins in the sim (sim/skins.ts): every soldier carries which of its
 * team's skins it wears; bots are dealt one deterministically (a hash of the
 * seed and their id, spread over the skins their team wears least) without
 * touching the gameplay RNG; players wear their pick; skins survive respawns
 * and restarts and are in the state hash.
 */
import { describe, expect, test } from "bun:test";
import { idleCommand } from "../src/sim/command";
import { Sim } from "../src/sim/sim";
import { botSkin, DEFAULT_SKIN, SKINS_PER_TEAM, validSkin } from "../src/sim/skins";
import { RANGE } from "./sim-fixtures";

const sim = (seed = 7) => new Sim(RANGE, { seed, rules: { botsAi: false } });
const bots = (s: Sim, team: 0 | 1, n: number) => Array.from({ length: n }, (_, i) => s.addSoldier({ name: `b${team}${i}`, team, isBot: true }));

describe("skin table (sim/skins.ts)", () => {
  test("a skin is one of a team's four, else the classic look", () => {
    expect(SKINS_PER_TEAM).toBe(4);
    for (let k = 0; k < SKINS_PER_TEAM; k++) expect(validSkin(k)).toBe(k);
    for (const bad of [-1, 4, 1.5, Number.NaN, Infinity, "2", null, undefined, {}]) expect(validSkin(bad)).toBe(DEFAULT_SKIN);
  });

  test("a bot is dealt one of the skins its team wears least, the same one every time", () => {
    for (let id = 1; id < 60; id++) {
      const k = botSkin(1234, id, []);
      expect(k).toBe(botSkin(1234, id, []));
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(SKINS_PER_TEAM);
      expect(botSkin(1234, id, [0, 1, 2])).toBe(3);
      expect([1, 3]).toContain(botSkin(1234, id, [0, 2, 0, 2]));
    }
    // Over many ids and seeds, a fresh team's first bot wears every skin.
    const firsts = new Set<number>();
    for (let seed = 0; seed < 16; seed++) for (let id = 1; id < 4; id++) firsts.add(botSkin(seed * 7919, id, []));
    expect([...firsts].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe("skins in the sim", () => {
  test("four bots on a team wear four different skins; eight wear each twice", () => {
    const s = sim();
    const four = bots(s, 1, 4).map((b) => b.skin);
    expect([...four].sort()).toEqual([0, 1, 2, 3]);
    const eight = [...four, ...bots(s, 1, 4).map((b) => b.skin)];
    for (let k = 0; k < 4; k++) expect(eight.filter((x) => x === k)).toHaveLength(2);
  });

  test("the dealing is deterministic and never draws from the gameplay RNG", () => {
    const a = sim(99);
    const b = sim(99);
    const rng = a.state.rng;
    const skinsA = bots(a, 0, 3).map((x) => x.skin);
    expect(a.state.rng).toBe(rng);
    expect(bots(b, 0, 3).map((x) => x.skin)).toEqual(skinsA);
    expect(a.stateHash()).toBe(b.stateHash());
  });

  test("a player wears their pick (the classic look by default); an unknown skin is the classic look", () => {
    const s = sim();
    expect(s.addSoldier({ name: "me", team: 0 }).skin).toBe(0);
    expect(s.addSoldier({ name: "you", team: 1, skin: 2 }).skin).toBe(2);
    expect(s.addSoldier({ name: "odd", team: 1, skin: 9 }).skin).toBe(0);
    // A bot given a skin wears it (a replay, a restart).
    expect(s.addSoldier({ name: "bot", team: 0, isBot: true, skin: 3 }).skin).toBe(3);
  });

  test("setSkin dresses a soldier (a sandbox action), changing the state's hash", () => {
    const s = sim();
    const me = s.addSoldier({ name: "me", team: 0 });
    const before = s.stateHash();
    expect(s.setSkin(me.id, 3)).toBe(true);
    expect(me.skin).toBe(3);
    expect(s.stateHash()).not.toBe(before);
    expect(s.setSkin(me.id, 7)).toBe(true);
    expect(me.skin).toBe(0);
    expect(s.setSkin(999, 1)).toBe(false);
  });

  test("skins survive a respawn and a restart; a restart equals a fresh sim dressed the same", () => {
    const s = new Sim(RANGE, { seed: 5, rules: { botsAi: false, respawnDelay: 0.5, botRespawnDelay: 0.5 } });
    const me = s.addSoldier({ name: "me", team: 0 });
    const crew = bots(s, 1, 3);
    s.setSkin(me.id, 2);
    const worn = s.state.soldiers.map((x) => x.skin);
    // Die and come back.
    const victim = crew[1]!;
    victim.hp = 0;
    victim.alive = false;
    victim.respawnTimer = 0.5;
    for (let i = 0; i < 64 && !victim.alive; i++) s.step(new Map([[me.id, idleCommand(0)]]));
    expect(victim.alive).toBe(true);
    expect(victim.skin).toBe(worn[2]!);
    s.reset();
    expect(s.state.soldiers.map((x) => x.skin)).toEqual(worn);
    const fresh = new Sim(RANGE, { seed: 5, rules: { botsAi: false, respawnDelay: 0.5, botRespawnDelay: 0.5 } });
    fresh.addSoldier({ name: "me", team: 0, skin: 2 });
    bots(fresh, 1, 3);
    expect(s.stateHash()).toBe(fresh.stateHash());
  });
});
