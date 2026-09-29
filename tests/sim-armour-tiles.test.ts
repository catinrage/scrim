/**
 * Facing armour and breakable tiles (foundation P2.4, sim/damage/): the
 * share of a blow that gets through a face's armour class, which face a blow
 * strikes, the hull profiles as tables; and the tile layer — every material
 * unbreakable today, a breakable tile's damage and break kept in the state,
 * applied to the map (lines pass where a wall broke), undone by a reset, and
 * the level textures rebuilt round the tile exactly as a whole rebuild would.
 */
import { describe, expect, test } from "bun:test";
import { MATERIALS, PROFILES } from "../src/sim/content";
import { faceHit, resist, throughArmour } from "../src/sim/damage/profiles";
import type { Face } from "../src/sim/damage/types";
import { changeTile, damageTile, tileHp } from "../src/sim/damage/tiles";
import { hashValue } from "../src/sim/hash";
import { traceLine } from "../src/sim/hitscan";
import { SOLID, SOLID_HEIGHT, TILE_FLAG, WALL } from "../src/sim/map-types";
import { buildDistances, packTiles, WALLDIST_RES, type TileSource } from "../src/render/level-textures";
import { blow } from "./damage-fixtures";
import { rangeSim } from "./sim-fixtures";

const E = 0;
const N = -Math.PI / 2;
const W = Math.PI;
const S = Math.PI / 2;

describe("facing armour", () => {
  test("throughArmour: whole when the penetration beats the class; else a chip and what came close", () => {
    expect(throughArmour(0.9, 0.75, 0.02)).toBe(1);
    expect(throughArmour(1, 1, 0)).toBe(1);
    // A rifle against a tank's front or side: the chip.
    expect(throughArmour(0.35, 0.95, 0.02)).toBeCloseTo(0.02, 5);
    expect(throughArmour(0.35, 0.75, 0.02)).toBeCloseTo(0.02, 4);
    // An RPG against a tank's front: it loses most.
    expect(throughArmour(0.9, 0.95, 0.02)).toBeGreaterThan(0.35);
    expect(throughArmour(0.9, 0.95, 0.02)).toBeLessThan(0.5);
    // A pistol against a Humvee's front: a little more than its chip.
    expect(throughArmour(0.1, 0.3, 0.15)).toBeCloseTo(0.15, 5);
    // Monotonic in the penetration.
    let last = 0;
    for (let pen = 0; pen <= 1.0001; pen += 0.05) {
      const k = throughArmour(pen, 0.8, 0.1);
      expect(k).toBeGreaterThanOrEqual(last);
      last = k;
    }
  });

  test("faceHit: a blow from within 45° of ahead strikes the front, of behind the rear, else a side; from above, the top", () => {
    // A hull heading east. A blow travelling west came from ahead of it.
    const cases: readonly [number, Face][] = [
      [W, "front"],
      [W + 0.7, "front"],
      [W - 0.7, "front"],
      [E, "rear"],
      [E + 0.7, "rear"],
      [S, "side"],
      [N, "side"],
      [W + 0.9, "side"],
      [E - 0.9, "side"],
    ];
    for (const [angle, face] of cases) expect({ angle, face: faceHit(angle, E, false) }).toEqual({ angle, face });
    expect(faceHit(W, E, true)).toBe("top");
    // A hull heading south: a blow travelling north strikes its front.
    expect(faceHit(N, S, false)).toBe("front");
  });

  test("the hulls as tables: what of 100 points gets through each face", () => {
    const through = (profile: string, pen: number, angle: number, fromAbove = false): number =>
      resist(PROFILES.get(profile), blow({ damage: 100, type: "explosive", penetration: pen, angle, fromAbove }), E).damage;
    // A tank: an RPG (0.9) from the side, the rear, above: whole; from the front, most lost. A rifle round chips it.
    expect([through("tank", 0.9, W), through("tank", 0.9, S), through("tank", 0.9, E), through("tank", 0.9, W, true)]).toEqual([43, 100, 100, 100]);
    expect([through("tank", 0.35, W), through("tank", 0.35, S), through("tank", 0.35, E)]).toEqual([2, 2, 2]);
    // A Humvee: small arms (0.3) get through; a pistol (0.1) a little.
    expect([through("light-vehicle", 0.3, W), through("light-vehicle", 0.1, W), through("light-vehicle", 0.1, E)]).toEqual([100, 15, 15]);
    // Gas does nothing to either.
    expect(resist(PROFILES.get("tank"), blow({ damage: 50, type: "gas" })).damage).toBe(0);
  });
});

describe("breakable tiles", () => {
  /** A 50 m range: walls of sandstone ("H") all round; tile (5, 4) on the firing line. */
  const AT = { x: 5, y: 4 } as const;

  test("one material per wall material, in its order; every one unbreakable today", () => {
    expect(MATERIALS.all.filter((m) => !m.id.startsWith("test-")).map((m) => m.id)).toEqual(Object.keys(WALL));
    expect(MATERIALS.all.every((m) => m.hp === 0)).toBe(true);
    const sim = rangeSim();
    expect(damageTile(sim, 0, 4, blow({ damage: 5000, type: "explosive" }))).toBe(0);
    expect(tileHp(sim, 0, 4)).toBe(0);
    expect(sim.state.tiles).toEqual([]);
    expect(sim.log.filter((e) => e.type === "tile")).toHaveLength(0);
  });

  test("a breakable wall (set outright) takes damage, then breaks into rubble: in the state, on the map, announced", () => {
    const sim = rangeSim();
    const v0 = sim.map.version;
    expect(changeTile(sim, AT.x, AT.y, { hp: 50, solid: SOLID.Wall, height: SOLID_HEIGHT[SOLID.Wall]!, wall: WALL.plaster, flags: 0 })).toBe(true);
    expect(sim.map.isSolid(AT.x, AT.y)).toBe(true);
    expect(sim.map.version).toBe(v0 + 1);
    // A round down the range stops at it now.
    expect(traceLine(sim.map, 1.5, 4.5, 1.2, 1, 0, 0, 10)?.tx).toBe(AT.x);
    expect(damageTile(sim, AT.x, AT.y, blow({ damage: 30 }))).toBe(30);
    expect(tileHp(sim, AT.x, AT.y)).toBe(20);
    expect(damageTile(sim, AT.x, AT.y, blow({ damage: 45 }))).toBe(20);
    expect(sim.map.isSolid(AT.x, AT.y)).toBe(false);
    expect(sim.map.heightAt(AT.x, AT.y)).toBe(0);
    expect(sim.map.flagsAt(AT.x, AT.y) & TILE_FLAG.Rubble).toBe(TILE_FLAG.Rubble);
    expect(traceLine(sim.map, 1.5, 4.5, 1.2, 1, 0, 0, 10)).toBeNull();
    const tiles = sim.log.filter((e) => e.type === "tile");
    expect(tiles.map((e) => [(e as { hp: number }).hp, (e as { broke: boolean }).broke])).toEqual([
      [50, false],
      [20, false],
      [0, true],
    ]);
    expect(sim.state.tiles).toEqual([{ i: sim.map.index(AT.x, AT.y), hp: 0, solid: SOLID.Floor, height: 0, wall: WALL.plaster, flags: TILE_FLAG.Rubble }]);
    // Nothing left to break.
    expect(damageTile(sim, AT.x, AT.y, blow({ damage: 45 }))).toBe(0);
  });

  test("the changes stay sorted by index, plain data in the hash, and a reset puts the parsed tiles back", () => {
    const sim = rangeSim();
    const wall = { hp: 10, solid: SOLID.Low, height: SOLID_HEIGHT[SOLID.Low]!, wall: WALL.crate, flags: 0 };
    changeTile(sim, 9, 6, wall);
    changeTile(sim, 3, 2, wall);
    changeTile(sim, 7, 2, wall);
    changeTile(sim, 3, 2, { ...wall, hp: 4 });
    expect(sim.state.tiles.map((c) => c.i)).toEqual([2 * 50 + 3, 2 * 50 + 7, 6 * 50 + 9]);
    expect(sim.state.tiles[0]!.hp).toBe(4);
    expect(hashValue(JSON.parse(JSON.stringify(sim.state)))).toBe(sim.stateHash());
    sim.reset();
    expect(sim.state.tiles).toEqual([]);
    expect(sim.map.isSolid(3, 2)).toBe(false);
    expect(sim.map.isSolid(9, 6)).toBe(false);
  });

  test("the level textures rebuilt round a changed tile are exactly a whole rebuild", () => {
    const sim = rangeSim();
    const src: TileSource = sim.map.tiles;
    const texels = src.w * WALLDIST_RES * src.h * WALLDIST_RES * 4;
    const tilesA = new Uint8Array(src.w * src.h * 4);
    const distA = new Uint8Array(texels);
    packTiles(src, tilesA);
    buildDistances(src, distA);
    changeTile(sim, 20, 4, { hp: 0, solid: SOLID.Wall, height: SOLID_HEIGHT[SOLID.Wall]!, wall: WALL.sandstone, flags: TILE_FLAG.Covered });
    buildDistances(src, distA, { x0: 18, y0: 2, x1: 22, y1: 6 });
    const distB = new Uint8Array(texels);
    buildDistances(src, distB);
    expect(Buffer.from(distA).equals(Buffer.from(distB))).toBe(true);
  });
});
