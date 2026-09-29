/**
 * Explosions stay out of walls (the playtest round, ROADMAP Phase 0b): a
 * blast reaches only along open lines from where it went off, and a little
 * round an edge (sim/projectiles/blast-reach.ts) — its blow, its push and
 * the hole it blows in smoke never go through a wall. A low block shields
 * what lies low behind it from a blast on the floor, as before, and a
 * grenade on the block reaches over it.
 */
import { describe, expect, test } from "bun:test";
import { HE_BLAST } from "../src/sim/content/projectiles";
import { parseMap } from "../src/sim/map-parser";
import { blast } from "../src/sim/projectiles/blast";
import { BLAST_WRAP, blastReachAlong, blastReaches } from "../src/sim/projectiles/blast-reach";
import { blastPush } from "../src/sim/projectiles/blast-push";
import type { PayloadSource } from "../src/sim/projectiles/payloads";
import { Sim } from "../src/sim/sim";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";
import { addCloud, addPickup } from "./world-fixtures";

/** A wall (x 10, 2.2 m) with a doorway at y 5; a low block at (14, 7). */
const WALLED = parseMap({
  id: "test-walled",
  name: "Walled",
  map: [
    "HHHHHHHHHHHHHHHHHHHH",
    "HA........#........H",
    "H.........#........H",
    "H.........#........H",
    "H.........#........H",
    "H..................H",
    "H.........#........H",
    "H.........#...n....H",
    "H.........#.......BH",
    "HHHHHHHHHHHHHHHHHHHH",
  ],
});

const sim = (): Sim => new Sim(WALLED, { seed: 3, rules: { botsAi: false, godMode: false, friendlyFire: true } });
const at = (x: number, y: number, z = 0): PayloadSource => ({ id: 999, owner: -1, team: -1, item: "he", x, y, z });

/** Set an HE off at (x, y) and record what follows. */
function goOff(s: Sim, x: number, y: number, z = 0): Logged[] {
  const log: Logged[] = [];
  const types = ["hit", "push", "smokeCarve"] as const;
  const offs = types.map((t) => s.events.on(t, (e) => log.push({ type: t, at: 0, ...e } as Logged)));
  blast(s, at(x, y, z), HE_BLAST);
  for (const off of offs) off();
  return log;
}

describe("a blast's reach", () => {
  test("never through a wall: the soldier a step beyond it takes nothing, the one as near in the open is hurt", () => {
    const s = sim();
    const beyond = addAt(s, 11.2, 3.5, { team: 1 });
    const open = addAt(s, 7.8, 3.5, { team: 1 });
    const log = goOff(s, 9.5, 3.5);
    expect(of(log, "hit").map((h) => h.targetId)).toEqual([open.id]);
    expect(beyond.hp).toBe(100);
  });

  test("round a doorway's edge a little, from the points close round its centre (BLAST_WRAP)", () => {
    const s = sim();
    // The straight line clips the wall's end; a line from a point 0.4 m round the blast clears it.
    expect(blastReaches(s.map, 9.3, 5.2, 0.2, 13, 4.4, 1, [])).toBe(true);
    const round = addAt(s, 13, 4.4, { team: 1 });
    // Deeper round the corner nothing clears it.
    const behind = addAt(s, 11.5, 2.5, { team: 1 });
    const log = goOff(s, 9.3, 5.2);
    const hurt = of(log, "hit").map((h) => h.targetId);
    expect(hurt).toContain(round.id);
    expect(hurt).not.toContain(behind.id);
    expect(BLAST_WRAP.radius).toBeLessThan(0.5);
  });

  test("its push: a gun beyond the wall stays put, one on its side flies, and so does one round the doorway's edge", () => {
    const s = sim();
    const beyond = addPickup(s, "carbine", 11.2, 3.5);
    const near = addPickup(s, "carbine", 8, 3.5);
    const log = goOff(s, 9.5, 3.5);
    const pushed = of(log, "push").map((p) => p.targetId);
    expect(pushed).toContain(near.id);
    expect(pushed).not.toContain(beyond.id);
    expect(blastPush(s.map, 9.3, 5.2, 0, 13, 4.4, 0)).not.toBeNull();
  });

  test("the hole it blows in smoke: the cloud it went off beside is opened, one past the wall is not", () => {
    const s = sim();
    const mine = addCloud(s, { x: 7.5, y: 3.5, age: 5 });
    const theirs = addCloud(s, { x: 12.5, y: 3.5, age: 5 });
    const log = goOff(s, 9.5, 3.5);
    expect(of(log, "smokeCarve").map((c) => c.smokeId)).toEqual([mine.id]);
    expect(theirs.carves).toHaveLength(0);
  });

  test("a low block shields what lies low behind it from a blast on the floor; a grenade on the block reaches over it", () => {
    const s = sim();
    // The block at (14, 7): a floor blast at (13.3, 7.5), a gun on the floor at (15.6, 7.5) behind it.
    expect(blastReaches(s.map, 13.3, 7.5, 0.2, 15.6, 7.5, 0.15, [])).toBe(false);
    expect(blastReaches(s.map, 14.5, 7.5, 0.95 + 0.2, 15.6, 7.5, 0.15, [])).toBe(true);
    const soldier = addAt(s, 15.6, 7.5, { team: 1 });
    const log = goOff(s, 14.5, 7.5, 0.95);
    expect(of(log, "hit").map((h) => h.targetId)).toEqual([soldier.id]);
  });

  test("how far it reaches along a direction at its own height: short of the wall's face", () => {
    const s = sim();
    expect(blastReachAlong(s.map, 9.5, 3.5, 0.2, 1, 0, 3)).toBeCloseTo(0.45, 9);
    expect(blastReachAlong(s.map, 9.5, 3.5, 0.2, -1, 0, 3)).toBe(3);
    // Over the low block at its own height above it, not at the floor.
    expect(blastReachAlong(s.map, 13.3, 7.5, 0.2, 1, 0, 3)).toBeCloseTo(0.65, 9);
    expect(blastReachAlong(s.map, 13.3, 7.5, 1.2, 1, 0, 3)).toBe(3);
  });

  test("deterministic: the same blast twice gives the same events and state", () => {
    const run = () => {
      const s = sim();
      addAt(s, 13, 4.4, { team: 1 });
      addPickup(s, "carbine", 8, 3.5);
      addCloud(s, { x: 7.5, y: 3.5, age: 5 });
      const log = goOff(s, 9.3, 5.2);
      runTicks(s, 10);
      return { log: JSON.stringify(log), hash: s.stateHash() };
    };
    expect(run()).toEqual(run());
  });
});
