/**
 * The map builder (src/maps/builder): its layers come back exactly through
 * the ASCII + legend format the parser reads, and its shapes do what they
 * say — roads join the graph and clear their band, buildings and walls get
 * their doors and gates, nests and pits their placements, natural shapes are
 * deterministic and keep off the roads, pockets get joined, the border
 * sealed.
 */
import { describe, expect, test } from "bun:test";
import { building, cityBlock, connectPockets, courtyards, encodeMap, MapBuilder, mortarPit, outcrop, rect, road, sandbagNest, scatter, sealBorder, wallRing } from "../src/maps/builder";
import { buildDustValley } from "../src/maps/dust-valley";
import { BUILTIN_LEGEND, parseMap } from "../src/sim/map-parser";
import { FLOOR, SOLID, TILE_FLAG, WALL } from "../src/sim/map-types";

function small(): MapBuilder {
  const b = new MapBuilder(24, 16, 7, "sand");
  b.block(rect(0, 0, 24, 1), "tall").block(rect(0, 15, 24, 1), "tall").block(rect(0, 0, 1, 16), "tall").block(rect(23, 0, 1, 16), "tall");
  b.spawn(0, 2, 2).spawn(1, 20, 12, Math.PI);
  return b;
}

describe("map builder", () => {
  test("the layers survive the round trip through the def the parser reads", () => {
    const b = small();
    b.ground(rect(3, 3, 4, 3), "paving", { covered: true, cracks: true });
    b.block(rect(8, 3, 2, 2), "wall", { wall: "plaster", trim: true, roof: "stone" });
    b.block(rect(11, 3, 1, 1), "low", { wall: "crate" });
    b.paint(rect(3, 8, 6, 2), "earth");
    b.ground(rect(3, 12, 6, 2), "asphalt").flag(rect(3, 12, 6, 1), TILE_FLAG.Lane);
    b.waypoint(5, 9).dummy(12, 9, 1);
    b.prop("palm", 14.3, 9.7).entity("tank", 16, 11, 0, { team: 1 }).lookout(rect(3, 3, 2, 2), 20);
    const def = encodeMap(b, { id: "trip", name: "Trip" });
    const m = parseMap(def);
    expect([m.w, m.h]).toEqual([24, 16]);
    expect([...m.solid]).toEqual([...b.solid]);
    expect([...m.floor].filter((_, i) => b.solid[i] !== SOLID.Floor || true)).toEqual([...b.floor]);
    for (let i = 0; i < m.w * m.h; i++) {
      if (m.solid[i] !== SOLID.Floor) expect(m.wall[i]).toBe(b.wall[i]!);
      expect(m.flags[i]).toBe(b.flags[i]!);
    }
    expect(m.spawns.map((s) => [s.x, s.y, s.team])).toEqual([[2.5, 2.5, 0], [20.5, 12.5, 1]]);
    expect(m.spawns[1]!.angle).toBe(Math.PI);
    expect(m.waypoints).toEqual([{ x: 5.5, y: 9.5, route: "" }]);
    expect(m.dummies).toEqual([{ x: 12.5, y: 9.5, facing: 1 }]);
    expect(m.props.map((p) => [p.kind, p.x, p.y])).toEqual([["palm", 14.3, 9.7]]);
    expect(m.entities).toEqual([{ kind: "tank", x: 16, y: 11, angle: 0, params: { team: 1 } }]);
    expect(def.lookouts).toEqual([{ x0: 3, y0: 3, x1: 5, y1: 5, reach: 20 }]);
    // Built-in characters where a tile is exactly one; the legend never shadows them.
    expect(def.map[1]![1]).toBe(".");
    expect(def.map[0]![0]).toBe(" ");
    for (const ch of Object.keys(def.legend ?? {})) expect(ch in BUILTIN_LEGEND).toBe(false);
  });

  test("a big map needs more legend characters than ASCII has, and still parses", () => {
    const v = buildDustValley();
    expect(Object.keys(v.legend ?? {}).length).toBeGreaterThan(10);
    expect(() => parseMap(v)).not.toThrow();
    // Built twice, the same map.
    expect(JSON.stringify(buildDustValley())).toBe(JSON.stringify(v));
  });

  test("a road paints its band, marks it, and joins the graph with its lane width", () => {
    const b = small();
    b.block(rect(5, 6, 2, 2), "wall");
    b.roadNode("a", 2, 7);
    b.roadNode("b", 20, 7);
    const band = road(b, "a", "b", { width: 4, floor: "stone", kind: "road", shoulder: { floor: "earth", width: 1 }, lane: 3 });
    expect(band).toEqual({ x0: 0, y0: 5, x1: 22, y1: 9 });
    expect(b.isOpen(5, 6)).toBe(true);
    expect(b.floorAt(10, 5)).toBe("stone");
    expect(b.floorAt(10, 4)).toBe("earth");
    expect(b.isRoad(10, 4) && b.isRoad(10, 8) && !b.isRoad(10, 10)).toBe(true);
    expect(b.roads.edges).toEqual([{ a: 1, b: 2, width: 3, kind: "road" }]);
    expect(b.roadNode("a", 2, 7)).toBe(1);
    expect(() => b.roadNode("a", 3, 7)).toThrow(/twice/);
    b.roadNode("c", 10, 12);
    expect(() => road(b, "a", "c", { width: 4, floor: "stone", kind: "road" })).toThrow(/axis-aligned/);
  });

  test("buildings: solid with roof props, or hollow with a covered floor and doors", () => {
    const b = small();
    building(b, rect(2, 2, 5, 4), { height: "tall", wall: "plaster", domes: [[4, 3]] });
    expect(b.isSolid(4, 3)).toBe(true);
    expect(b.props).toEqual([{ prop: "dome", x: 4.5, y: 3.5 }]);
    building(b, rect(9, 2, 6, 5), { height: "wall", wall: "sandstone", hollow: "paving", doors: [{ x: 11, y: 6, w: 2 }, { x: 9, y: 3, w: 2 }] });
    expect(b.isSolid(9, 2) && b.isSolid(14, 6)).toBe(true);
    expect(b.isOpen(11, 4) && b.isCovered(11, 4)).toBe(true);
    expect(b.isOpen(11, 6) && b.isOpen(12, 6) && b.isSolid(13, 6)).toBe(true);
    expect(b.isOpen(9, 3) && b.isOpen(9, 4) && b.isSolid(9, 5)).toBe(true);
  });

  test("a wall ring with gates keeps the ground laid in the gateway", () => {
    const b = small();
    b.paint(rect(1, 7, 22, 2), "earth");
    wallRing(b, rect(4, 3, 14, 10), { height: "tall", wall: "plaster", thickness: 2, gates: [{ side: "w", at: 7, width: 2 }, { side: "n", at: 10, width: 3, floor: "paving" }] });
    expect(b.isSolid(4, 3) && b.isSolid(5, 4) && b.isOpen(6, 5)).toBe(true);
    expect(b.isOpen(4, 7) && b.isOpen(5, 8) && b.floorAt(4, 7)).toBe("earth");
    expect(b.isOpen(10, 3) && b.isOpen(12, 4) && b.floorAt(11, 3)).toBe("paving");
    expect(b.isSolid(13, 3)).toBe(true);
  });

  test("a sandbag nest and a mortar pit place their emplacement, facing where asked", () => {
    const b = small();
    sandbagNest(b, 6, 7, "w", "mg", { team: 1 });
    expect(b.entities[0]).toEqual({ kind: "mg", x: 6.5, y: 7.5, angle: 0, params: { team: 1 } });
    expect(b.isSolid(8, 7) && b.isOpen(4, 7) && b.isOpen(6, 7)).toBe(true);
    expect(b.wall[b.index(8, 7)]).toBe(WALL.sandbag);
    mortarPit(b, 15, 7, "s", 1, "earth");
    expect(b.entities[1]).toMatchObject({ kind: "mortar", x: 15.5, y: 7.5, angle: 1 });
    expect(b.isOpen(15, 10) && b.isSolid(18, 7)).toBe(true);
  });

  test("outcrops and scattering are deterministic and keep off the roads", () => {
    const make = () => {
      const b = new MapBuilder(40, 40, 99);
      b.roadNode("w", 0, 20);
      b.roadNode("e", 40, 20);
      road(b, "w", "e", { width: 4, floor: "earth", kind: "track" });
      outcrop(b, 20, 20, { radius: 8 }, 1);
      return b;
    };
    const a = make();
    expect([...a.solid]).toEqual([...make().solid]);
    for (let x = 0; x < 40; x++) for (let y = 18; y < 22; y++) expect(a.isOpen(x, y)).toBe(true);
    expect(a.solid.some((s) => s === SOLID.Tall)).toBe(true);
    const pts = scatter(rect(0, 0, 40, 40), 30, 5, a.rng(3), (x, y) => a.isOpen(Math.floor(x), Math.floor(y)));
    expect(pts.length).toBeGreaterThan(10);
    for (const p of pts) for (const q of pts) if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(5);
  });

  test("a town block fills its rectangle with houses and alleys; blind pockets get a covered way out", () => {
    const b = new MapBuilder(40, 30, 5);
    const opts = { minLot: 3, maxLot: 30, alley: 0.6, alleyWidth: [2, 3] as const, alleyFloor: "earth" as const, courtyard: 1, courtyardMin: 8, yardFloor: "earth" as const, walls: ["plaster" as const], tall: 0.5, domes: 0, vents: 0 };
    const out = cityBlock(b, rect(2, 2, 36, 26), opts, b.rng(1));
    expect(out.lots.length).toBeGreaterThan(8);
    for (const a of out.alleys) b.each(a, (x, y) => expect(b.isOpen(x, y)).toBe(true));
    courtyards(b, out.courts, opts, b.rng(2));
    // Wall the block in, open one gate, cut a room into the houses with no way in, and join what cannot be reached.
    b.ring(rect(0, 0, 40, 30), "tall");
    b.ground(rect(0, 14, 4, 2), "earth");
    b.ground(rect(30, 3, 4, 3), "earth");
    expect(connectPockets(b, 1, 14, rect(2, 2, 36, 26), "stone")).toBeGreaterThan(0);
    const seen = new Set<number>();
    const stack = [b.index(1, 14)];
    seen.add(stack[0]!);
    while (stack.length) {
      const i = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = (i % 40) + dx;
        const ny = Math.floor(i / 40) + dy;
        const n = b.index(nx, ny);
        if (b.isOpen(nx, ny) && !seen.has(n)) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
    b.each(rect(0, 0, 40, 30), (x, y, i) => {
      if (b.isOpen(x, y)) expect({ x, y, reached: seen.has(i) }).toEqual({ x, y, reached: true });
    });
  });

  test("sealing the border fills cut-off corners and one-tile squeezes near the edge", () => {
    const b = new MapBuilder(20, 12, 1);
    b.ring(rect(0, 0, 20, 12), "tall");
    b.block(rect(3, 1, 1, 3), "wall").block(rect(1, 3, 2, 1), "wall"); // a sealed corner at (1..2, 1..2)
    b.block(rect(10, 1, 1, 1), "low"); // (11, 1) squeezed between it and... nothing: stays
    b.block(rect(12, 1, 1, 1), "low"); // (11, 1) now squeezed
    sealBorder(b, 3, 10, 6);
    expect(b.isSolid(1, 1) && b.isSolid(2, 2)).toBe(true);
    expect(b.isSolid(11, 1)).toBe(true);
    expect(b.isOpen(10, 6)).toBe(true);
    expect(b.flags[b.index(1, 1)]! & TILE_FLAG.Covered).toBe(0);
    expect(FLOOR.sand).toBe(0);
  });
});
