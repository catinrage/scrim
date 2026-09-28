import { describe, expect, test } from "bun:test";
import { GameMap } from "../src/sim/game-map";
import type { EntityPlacement } from "../src/sim/map-placements";
import { BUILTIN_LEGEND, parseMap } from "../src/sim/map-parser";
import { FLOOR, SOLID, SOLID_HEIGHT, TILE_FLAG, WALL, type MapDef } from "../src/sim/map-types";
import { MAPS } from "../src/maps";
import { TEST_YARD } from "../src/maps/test-yard";

const def = (map: string[], legend?: MapDef["legend"]): MapDef => ({ id: "t", name: "T", map, legend });

describe("parseMap", () => {
  test("reads built-in floors, solids and heights", () => {
    const m = parseMap(def(["#Hnx", ".,_A", "-;Xs"]));
    expect(m.w).toBe(4);
    expect(m.h).toBe(3);
    const at = (x: number, y: number) => y * m.w + x;
    expect(m.solid[at(0, 0)]).toBe(SOLID.Wall);
    expect(m.solid[at(1, 0)]).toBe(SOLID.Tall);
    expect(m.solid[at(2, 0)]).toBe(SOLID.Low);
    expect(m.wall[at(3, 0)]).toBe(WALL.crate);
    expect(m.height[at(0, 0)]).toBeCloseTo(2.2, 5);
    expect(m.height[at(1, 0)]).toBeCloseTo(3.0, 5);
    expect(m.height[at(2, 0)]).toBeCloseTo(0.95, 5);
    expect(m.height[at(0, 1)]).toBe(0);
    expect(m.floor[at(1, 1)]).toBe(FLOOR.earth);
    expect(m.floor[at(2, 1)]).toBe(FLOOR.paving);
    expect(m.flags[at(0, 2)]! & TILE_FLAG.Covered).toBe(TILE_FLAG.Covered);
    expect(m.flags[at(1, 2)]! & TILE_FLAG.Covered).toBe(TILE_FLAG.Covered);
    expect(m.floor[at(1, 2)]).toBe(FLOOR.stone);
    expect(m.wall[at(3, 2)]).toBe(WALL.sandbag);
    expect(m.solid[at(2, 2)]).toBe(SOLID.Wall);
  });

  test("pads ragged rows with tall walls", () => {
    const m = parseMap(def(["A..", "."]));
    expect(m.w).toBe(3);
    expect(m.solid[1 * 3 + 2]).toBe(SOLID.Tall);
  });

  test("places markers at tile centres, on the tile the legend asks for", () => {
    const m = parseMap(
      def(["AB.", "Dw^", "lPo"], {
        l: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern" } },
      }),
    );
    expect(m.spawns).toHaveLength(2);
    expect(m.spawns[0]).toMatchObject({ x: 0.5, y: 0.5, team: 0 });
    expect(m.spawns[1]).toMatchObject({ x: 1.5, y: 0.5, team: 1 });
    expect(m.dummies[0]).toMatchObject({ x: 0.5, y: 1.5 });
    expect(m.waypoints[0]).toMatchObject({ x: 1.5, y: 1.5, route: "" });
    const kinds = m.props.map((p) => p.kind).sort();
    expect(kinds).toEqual(["barrel", "dome", "lantern", "palm"]);
    // A dome sits on a roof: its tile becomes a tall block.
    expect(m.solid[1 * 3 + 2]).toBe(SOLID.Tall);
    // The lantern's tile is covered paving.
    expect(m.flags[2 * 3 + 0]! & TILE_FLAG.Covered).toBeTruthy();
    expect(m.floor[2 * 3 + 0]).toBe(FLOOR.paving);
  });

  test("spawns face the middle of the map unless given an angle", () => {
    const m = parseMap(def(["A....", ".....", "....."], { 1: { marker: { kind: "spawn", team: 1, angle: 1.25 } } }));
    expect(m.spawns[0]!.angle).toBeCloseTo(Math.atan2(1.5 - 0.5, 2.5 - 0.5), 6);
    const m2 = parseMap(def(["A..1"], { 1: { marker: { kind: "spawn", team: 1, angle: 1.25 } } }));
    expect(m2.spawns[1]!.angle).toBe(1.25);
  });

  test("fails fast on malformed maps", () => {
    expect(() => parseMap(def([]))).toThrow(/empty/);
    expect(() => parseMap(def(["A?"]))).toThrow(/unknown map character '\?' at \(1, 0\)/);
    expect(() => parseMap(def(["..."]))).toThrow(/no spawn/);
    expect(() => parseMap(def(["A"], { "#": { tile: { solid: "low" } } }))).toThrow(/shadows a built-in/);
    expect(() => parseMap(def(["A"], { ab: { tile: {} } }))).toThrow(/one character/);
  });

  test("props anywhere follow the grid's markers, seeded by where they stand", () => {
    const m = parseMap({ ...def(["AP.", "..."]), props: [{ prop: "barrel", x: 2.3, y: 1.7 }, { prop: "rack", x: 1, y: 1, rot: 0.5, weapon: "longshot", scale: 0.9 }] });
    expect(m.props.map((p) => p.kind)).toEqual(["palm", "barrel", "rack"]);
    expect(m.props.map((p) => p.id)).toEqual([0, 1, 2]);
    expect(m.props[1]).toMatchObject({ x: 2.3, y: 1.7, scale: 1 });
    expect(m.props[2]).toMatchObject({ rot: 0.5, weapon: "longshot", scale: 0.9 });
    const again = parseMap({ ...def(["A..", "..."]), props: [{ prop: "barrel", x: 2.3, y: 1.7 }] });
    expect(again.props[0]!.seed).toBe(m.props[1]!.seed);
    expect(again.props[0]!.rot).toBe(m.props[1]!.rot);
    // A blocking prop anywhere blocks like a marker's.
    expect(new GameMap(m).obstacles.some((o) => o.x === 2.3 && o.y === 1.7)).toBe(true);
    expect(() => parseMap({ ...def(["A.."]), props: [{ prop: "barrel", x: 3.5, y: 0.5 }] })).toThrow(/off the map/);
    expect(() => parseMap({ ...def(["A.."]), props: [{ prop: "boulder" as never, x: 1, y: 0.5 }] })).toThrow(/unknown prop/);
  });

  test("typed placements and the road graph pass through, checked", () => {
    const entities: EntityPlacement[] = [
      { kind: "tank", x: 2, y: 1, angle: 0, params: { team: 1 } },
      { kind: "item", x: 0.5, y: 0.5, angle: 0, params: { item: "longshot" } },
    ];
    const roads = { nodes: [{ id: 1, x: 0.5, y: 1 }, { id: 2, x: 3.5, y: 1 }], edges: [{ a: 1, b: 2, width: 2, kind: "track" as const }] };
    const m = parseMap({ ...def(["A...", "...."]), entities, roads });
    expect(m.entities).toEqual(entities);
    expect(m.roads).toEqual(roads);
    const bare = parseMap(def(["A.."]));
    expect(bare.entities).toEqual([]);
    expect(bare.roads.nodes).toEqual([]);
    expect(() => parseMap({ ...def(["A.."]), entities: [{ kind: "zeppelin", x: 1, y: 0.5, angle: 0 }] })).toThrow(/unknown placement kind "zeppelin"/);
    expect(() => parseMap({ ...def(["A.."]), entities: [{ kind: "car", x: 9, y: 0.5, angle: 0 }] })).toThrow(/off the map/);
    expect(() => parseMap({ ...def(["A.."]), roads: { nodes: [{ id: 1, x: 0, y: 0 }], edges: [{ a: 1, b: 7, width: 8, kind: "road" }] } })).toThrow(/missing node/);
  });

  test("tile variants are stable for a seed", () => {
    const a = parseMap(def(["A...", "...."]));
    const b = parseMap(def(["A...", "...."]));
    expect([...a.variant]).toEqual([...b.variant]);
  });

  test("every registered map parses", () => {
    for (const m of MAPS) expect(() => parseMap(m)).not.toThrow();
  });

  test("the M0 test yard has all three heights, crates, a covered strip and both teams", () => {
    const m = parseMap(TEST_YARD);
    const heights = new Set(m.height);
    for (const h of SOLID_HEIGHT.slice(1)) expect([...heights].some((v) => Math.abs(v - h) < 1e-5)).toBe(true);
    expect([...m.wall].includes(WALL.crate)).toBe(true);
    expect([...m.flags].some((f) => (f & TILE_FLAG.Covered) !== 0)).toBe(true);
    expect(m.spawns.some((s) => s.team === 0)).toBe(true);
    expect(m.spawns.some((s) => s.team === 1)).toBe(true);
    expect(m.dummies.length).toBeGreaterThan(0);
  });

  test("built-in legend never marks an unknown prop", () => {
    for (const entry of Object.values(BUILTIN_LEGEND)) {
      if (entry.marker?.kind === "prop") expect(typeof entry.marker.prop).toBe("string");
    }
  });
});
