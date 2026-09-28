/**
 * The placement vocabulary (sim/map-placements.ts): kinds, footprints, the
 * road graph's checks.
 */
import { describe, expect, test } from "bun:test";
import { footprintCorners, footprintPoints, isPlacementKind, PLACEMENT_KINDS, placementTeam, roadNeighbours, roadProblems, roadsConnected, type RoadGraph } from "../src/sim/map-placements";

describe("placement kinds", () => {
  test("the coming vehicles, emplacements, the drone station and items are registered", () => {
    for (const k of ["car", "pickup", "humvee", "tank", "mg", "mortar", "drone-station", "item"]) expect(isPlacementKind(k)).toBe(true);
    expect(isPlacementKind("toString")).toBe(false);
    expect(PLACEMENT_KINDS.tank).toMatchObject({ category: "vehicle", length: 7, width: 3.6, openSky: true });
    expect(PLACEMENT_KINDS.mg.category).toBe("emplacement");
  });

  test("a box footprint turns with the angle; a disc's points stay within its radius", () => {
    const tank = { kind: "tank", x: 10, y: 5, angle: Math.PI / 2 };
    const c = footprintCorners(tank);
    const xs = c.map((p) => p.x);
    const ys = c.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(3.6, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(7, 6);
    const pts = footprintPoints({ kind: "mortar", x: 0, y: 0, angle: 0 });
    expect(pts.length).toBeGreaterThan(20);
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(1 + 1e-9);
    expect(placementTeam({ kind: "tank", x: 0, y: 0, angle: 0, params: { team: 1 } })).toBe(1);
    expect(placementTeam({ kind: "tank", x: 0, y: 0, angle: 0 })).toBeNull();
  });
});

describe("road graph", () => {
  const g: RoadGraph = {
    nodes: [
      { id: 1, x: 0, y: 0 },
      { id: 2, x: 10, y: 0 },
      { id: 3, x: 10, y: 10 },
      { id: 4, x: 30, y: 30 },
    ],
    edges: [
      { a: 1, b: 2, width: 8, kind: "road" },
      { a: 2, b: 3, width: 8, kind: "road" },
    ],
  };

  test("connectivity and neighbours", () => {
    expect(roadsConnected(g)).toBe(false);
    expect(roadsConnected({ ...g, edges: [...g.edges, { a: 3, b: 4, width: 6, kind: "track" }] })).toBe(true);
    expect(roadNeighbours(g).get(2)).toEqual([1, 3]);
    expect(roadsConnected({ nodes: [], edges: [] })).toBe(true);
  });

  test("problems: missing nodes, duplicates, zero length or width", () => {
    expect(roadProblems(g)).toEqual([]);
    const bad: RoadGraph = {
      nodes: [...g.nodes, { id: 1, x: 5, y: 5 }],
      edges: [
        { a: 1, b: 9, width: 8, kind: "road" },
        { a: 2, b: 2, width: 8, kind: "road" },
        { a: 2, b: 3, width: 0, kind: "road" },
      ],
    };
    const p = roadProblems(bad).join("\n");
    expect(p).toMatch(/defined twice/);
    expect(p).toMatch(/missing node/);
    expect(p).toMatch(/no length/);
    expect(p).toMatch(/no width/);
  });
});
