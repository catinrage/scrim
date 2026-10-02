/**
 * What a blast leaves burning behind it (sim/projectiles/blast-leaves.ts: `BlastPayload.leaves`): where its spots
 * fall, that each starts only on open floor the blast reached, that a roof keeps it all, and whose the fires are.
 */
import { describe, expect, test } from "bun:test";
import { STARFALL_BLAST, STARFALL_FIRE } from "../src/sim/content/arcana/nature";
import { blast } from "../src/sim/projectiles/blast";
import { leafSpots } from "../src/sim/projectiles/blast-leaves";
import type { PayloadSource } from "../src/sim/projectiles/payloads";
import type { BlastPayload } from "../src/sim/projectiles/types";
import { COVERED_ROOF_HEIGHT } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";
import { FIELD } from "./sim-yards";
import { WARP_YARD } from "./warp-fixtures";
import { areas } from "./world-fixtures";

const LEAVES = STARFALL_BLAST.leaves;
/** The meteor's blast with no blow in it: only what it leaves. */
const QUIET: BlastPayload = { ...STARFALL_BLAST, damage: 0, push: false, carve: false, tiles: 0, bang: undefined };

const yard = (): Sim => new Sim(WARP_YARD, { seed: 5, rules: { botsAi: false, spawnProtection: 0 } });

/** `payload` goes off at (x, y, z), soldier `owner`'s; the events of it. */
function goOff(sim: Sim, payload: BlastPayload, x: number, y: number, z: number, owner: number, id = 900): Logged[] {
  const at: PayloadSource = { id, owner, team: 0, item: "test-rock", x, y, z };
  blast(sim, at, payload);
  return runTicks(sim, 1);
}

describe("what a blast leaves", () => {
  test("its spots: the first at its heart, the rest spread evenly out to its reach, turned by what went off", () => {
    const a = leafSpots(LEAVES, 41, 10, 5);
    expect(a).toHaveLength(LEAVES.count * 2);
    expect([a[0], a[1]]).toEqual([10, 5]);
    const dist = (s: number[], i: number): number => Math.hypot(s[2 * i]! - 10, s[2 * i + 1]! - 5);
    for (let i = 1; i < LEAVES.count; i++) {
      expect(dist(a, i)).toBeGreaterThan(dist(a, i - 1));
      expect(dist(a, i)).toBeLessThanOrEqual(LEAVES.reach + 1e-9);
    }
    expect(dist(a, LEAVES.count - 1)).toBeCloseTo(LEAVES.reach, 9);
    // No two of them on top of each other.
    for (let i = 0; i < LEAVES.count; i++) for (let j = i + 1; j < LEAVES.count; j++) expect(Math.hypot(a[2 * i]! - a[2 * j]!, a[2 * i + 1]! - a[2 * j + 1]!)).toBeGreaterThan(1);
    // Another blast lays another pattern; the same one, the same.
    expect(leafSpots(LEAVES, 42, 10, 5)).not.toEqual(a);
    expect(leafSpots(LEAVES, 41, 10, 5)).toEqual(a);
  });

  test("in the open every spot takes: so many fires, owned by whoever set it off and named after what made it", () => {
    // A field 60 × 40 of open sand.
    const sim = new Sim(FIELD, { seed: 5, rules: { botsAi: false, spawnProtection: 0 } });
    const s = addAt(sim, 3.5, 8.5);
    blast(sim, { id: 77, owner: s.id, team: s.team, item: "test-rock", x: 30.5, y: 20.5, z: 0.02 }, QUIET);
    const fires = areas(sim).filter((a) => a.def === STARFALL_FIRE.id);
    expect(fires).toHaveLength(LEAVES.count);
    for (const f of fires) expect(f).toMatchObject({ owner: s.id, team: s.team, item: "test-rock", source: 77 });
    expect(fires[0]).toMatchObject({ x: 30.5, y: 20.5 });
  });

  test("never past a wall, nor up on a block: only where the blast itself reached, on floor at its own level", () => {
    const sim = yard();
    // Just west of the two-thick wall block (x 13–14, y 4–5): the spots east of it are behind it.
    const log = goOff(sim, QUIET, 12.4, 5, 0.02, -1);
    void log;
    const fires = areas(sim).filter((a) => a.def === STARFALL_FIRE.id);
    expect(fires.length).toBeGreaterThan(1);
    expect(fires.length).toBeLessThan(LEAVES.count);
    for (const f of fires) {
      expect(sim.map.isSolid(Math.floor(f.x), Math.floor(f.y))).toBe(false);
      // None lies in the wall's shadow: straight east of the block, between its rows.
      expect(f.x > 15 && f.y > 4 && f.y < 6).toBe(false);
    }
  });

  test("gone off on a roof it leaves nothing: the roof keeps it from the floor under it", () => {
    const sim = yard();
    // The covered strip is x 8–11, y 7.
    blast(sim, { id: 78, owner: -1, team: -1, item: "test-rock", x: 9.5, y: 7.5, z: COVERED_ROOF_HEIGHT }, QUIET);
    expect(areas(sim)).toEqual([]);
    // Under the same roof, on the floor: it does.
    blast(sim, { id: 79, owner: -1, team: -1, item: "test-rock", x: 9.5, y: 7.5, z: 0.02 }, QUIET);
    expect(areas(sim).length).toBeGreaterThan(0);
  });

  test("a blast without `leaves` leaves nothing, and the events say what started", () => {
    const sim = yard();
    const plain: BlastPayload = { ...QUIET, leaves: undefined };
    expect(of(goOff(sim, plain, 18.5, 7.5, 0.02, -1), "area")).toEqual([]);
    expect(areas(sim)).toEqual([]);
  });
});
