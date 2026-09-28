/**
 * Dust Yard (world+light track): the map parses, stays registered beside the
 * default (Dust Valley), is closed, every area is reachable and patrolled,
 * and the range is measured right.
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_MAP_ID, mapById, MAPS } from "../src/maps";
import { DUST_YARD, RANGE, SPOTS } from "../src/maps/dust-yard";
import { TEST_YARD } from "../src/maps/test-yard";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { FLOOR, PROP_INFO, SOLID, TILE_FLAG, WALL, type MapData } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";

const data: MapData = parseMap(DUST_YARD);
const map = new GameMap(data);
const tile = (x: number, y: number) => ({ tx: Math.floor(x), ty: Math.floor(y) });
const idx = (x: number, y: number) => Math.floor(y) * data.w + Math.floor(x);

/** Named areas (tile rectangles, inclusive) the plan asks for. */
const AREAS = {
  spawnA: [1, 11, 9, 24],
  spawnB: [54, 11, 62, 24],
  arcade: [16, 4, 47, 8],
  courtyard: [12, 10, 52, 26],
  tunnel: [10, 29, 53, 31],
  westCorridor: [2, 25, 9, 35],
  eastCorridor: [54, 25, 59, 34],
  range: [1, 36, 44, 43],
  grenadeYard: [47, 35, 62, 46],
} as const;

const inArea = (x: number, y: number, [x0, y0, x1, y1]: readonly number[]) => x >= x0! && x <= x1! + 1 && y >= y0! && y <= y1! + 1;

describe("Dust Yard", () => {
  test("is registered beside the default (Dust Valley), and the M0 test yard is kept", () => {
    expect(DEFAULT_MAP_ID).toBe("dust-valley");
    expect(MAPS).toContain(DUST_YARD);
    expect(mapById("dust-yard")).toBe(DUST_YARD);
    expect(MAPS).toContain(TEST_YARD);
    expect(data.w).toBe(64);
    expect(data.h).toBe(48);
  });

  test("is closed: every border tile is solid, so nothing walks or sees off the map", () => {
    for (let x = 0; x < data.w; x++) {
      expect(map.isSolid(x, 0)).toBe(true);
      expect(map.isSolid(x, data.h - 1)).toBe(true);
    }
    for (let y = 0; y < data.h; y++) {
      expect(map.isSolid(0, y)).toBe(true);
      expect(map.isSolid(data.w - 1, y)).toBe(true);
    }
  });

  test("every floor tile is reachable from spawn A (no sealed pockets)", () => {
    const start = data.spawns.find((s) => s.team === 0)!;
    const seen = new Uint8Array(data.w * data.h);
    const stack = [[Math.floor(start.x), Math.floor(start.y)] as const];
    seen[idx(start.x, start.y)] = 1;
    while (stack.length > 0) {
      const [x, y] = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!map.isWalkable(nx, ny) || seen[ny * data.w + nx]) continue;
        seen[ny * data.w + nx] = 1;
        stack.push([nx, ny]);
      }
    }
    const sealed: string[] = [];
    for (let y = 0; y < data.h; y++) for (let x = 0; x < data.w; x++) if (map.isWalkable(x, y) && !seen[y * data.w + x]) sealed.push(`${x},${y}`);
    expect(sealed).toEqual([]);
  });

  test("passages are at least 2 tiles wide (no walkable tile is pinched between two solids)", () => {
    const pinched: string[] = [];
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        if (!map.isWalkable(x, y)) continue;
        const ew = map.isSolid(x - 1, y) && map.isSolid(x + 1, y);
        const ns = map.isSolid(x, y - 1) && map.isSolid(x, y + 1);
        if (ew || ns) pinched.push(`${x},${y}`);
      }
    }
    expect(pinched).toEqual([]);
  });

  test("both teams have spawns, and A* joins every A spawn to every B spawn", () => {
    const a = data.spawns.filter((s) => s.team === 0);
    const b = data.spawns.filter((s) => s.team === 1);
    expect(a.length).toBeGreaterThanOrEqual(5);
    expect(b.length).toBe(a.length);
    for (const s of [...a, ...b]) expect(map.isWalkable(tile(s.x, s.y).tx, tile(s.x, s.y).ty)).toBe(true);
    for (const s of a) {
      for (const t of b) {
        const path = findPath(map, Math.floor(s.x), Math.floor(s.y), Math.floor(t.x), Math.floor(t.y), 20000);
        expect(path).not.toBeNull();
        expect(path!.length).toBeGreaterThan(40);
      }
    }
  });

  test("every spawn stands on its paved spawn square, which has no sand holes", () => {
    for (const s of data.spawns) expect({ at: `${s.x},${s.y}`, floor: data.floor[idx(s.x, s.y)] }).toEqual({ at: `${s.x},${s.y}`, floor: FLOOR.paving });
    // Each square is one solid run of paving: 5 wide (A: x 3–7, B: x 56–60), rows 13–22.
    for (const x0 of [3, 56]) {
      for (let y = 13; y <= 22; y++) for (let x = x0; x < x0 + 5; x++) expect({ x, y, floor: data.floor[idx(x, y)] }).toEqual({ x, y, floor: FLOOR.paving });
    }
  });

  test("waypoints stand on walkable floor, cover every area, and A* reaches each from spawn A", () => {
    const a = data.spawns.find((s) => s.team === 0)!;
    for (const w of data.waypoints) {
      const { tx, ty } = tile(w.x, w.y);
      expect({ at: `${tx},${ty}`, walkable: map.isWalkable(tx, ty) }).toEqual({ at: `${tx},${ty}`, walkable: true });
      expect(findPath(map, Math.floor(a.x), Math.floor(a.y), tx, ty, 20000)).not.toBeNull();
    }
    for (const [name, rect] of Object.entries(AREAS)) {
      const n = data.waypoints.filter((w) => inArea(w.x, w.y, rect)).length;
      expect({ name, enough: n >= 2 }).toEqual({ name, enough: true });
    }
  });

  test("the range: dummies at 5, 10, 20 and 35 m due east of the platform, each in its own lane, each with its sign", () => {
    const ds = [...data.dummies].sort((p, q) => p.x - q.x);
    expect(ds.map((d) => d.x - RANGE.x)).toEqual([...RANGE.distances]);
    ds.forEach((d, i) => {
      expect(d.y).toBe(RANGE.lanes[i]!);
      expect(d.facing).toBeCloseTo(Math.PI, 6);
      // A clear line of fire along its lane from the platform: nothing solid in between (tests/world-range.test.ts:
      // no other dummy either, from the lane and from the platform's middle).
      for (let x = Math.floor(RANGE.x); x <= Math.floor(d.x); x++) expect(map.isSolid(x, Math.floor(d.y))).toBe(false);
      const sign = data.props.find((p) => p.kind === "sign" && Math.abs(p.x - d.x) < 0.01);
      expect(sign?.label).toBe(String(d.x - RANGE.x));
    });
    expect(new Set(RANGE.lanes).size).toBe(RANGE.lanes.length);
    // The firing platform is planks: the map's wood floor (wood footsteps).
    expect(data.floor[idx(RANGE.x, RANGE.y)]).toBe(FLOOR.planks);
    // Beyond the last dummy: a sandbag berm, then the metal backstop, across the whole lane.
    for (let y = 36; y <= 43; y++) {
      expect(data.wall[idx(43, y)]).toBe(WALL.sandbag);
      expect(data.wall[idx(45, y)]).toBe(WALL.metal);
    }
  });

  test("the arcade and the tunnel are covered and lamp-lit; the courtyard is open to the sun", () => {
    const covered = (x: number, y: number) => (data.flags[idx(x, y)]! & TILE_FLAG.Covered) !== 0;
    expect(covered(SPOTS.arcadeInside.x, SPOTS.arcadeInside.y)).toBe(true);
    expect(covered(SPOTS.tunnel.x, SPOTS.tunnel.y)).toBe(true);
    expect(covered(SPOTS.courtyard.x, SPOTS.courtyard.y)).toBe(false);
    expect(covered(SPOTS.arcadeFront.x, SPOTS.arcadeFront.y)).toBe(false);
    const lamps = data.props.filter((p) => PROP_INFO[p.kind].light);
    const inside = (rect: readonly number[]) => lamps.filter((l) => inArea(l.x, l.y, rect) && covered(l.x, l.y)).length;
    expect(inside(AREAS.arcade)).toBeGreaterThanOrEqual(6);
    expect(inside(AREAS.tunnel)).toBeGreaterThanOrEqual(2);
    expect(lamps.some((l) => l.kind === "floodlight" && inArea(l.x, l.y, AREAS.courtyard))).toBe(true);
    // The arcade's courtyard side: pillars and canvas awnings.
    expect(data.props.filter((p) => p.kind === "awning").length).toBeGreaterThanOrEqual(10);
  });

  test("the courtyard has a well with a palm beside it on the paved square, and more palms", () => {
    const well = data.props.find((p) => p.kind === "well")!;
    expect(well).toBeDefined();
    const palms = data.props.filter((p) => p.kind === "palm");
    expect(palms.length).toBeGreaterThanOrEqual(3);
    const nearest = Math.min(...palms.map((p) => Math.hypot(p.x - well.x, p.y - well.y)));
    expect(nearest).toBeLessThan(4);
    expect(data.floor[idx(well.x, well.y)]).toBe(FLOOR.paving);
  });

  test("the grenade yard has wall-height corners, crate stacks and low walls to bank grenades off", () => {
    const [x0, y0, x1, y1] = AREAS.grenadeYard;
    let walls = 0;
    let crates = 0;
    let low = 0;
    let corners = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const s = map.solidAt(x, y);
        if (s === SOLID.Wall && data.wall[idx(x, y)] === WALL.sandstone) walls++;
        if (s !== SOLID.Floor && data.wall[idx(x, y)] === WALL.crate) crates++;
        if (s === SOLID.Low) low++;
        // An inside corner: a wall-height tile with wall-height neighbours on two perpendicular sides.
        const tall = (tx: number, ty: number) => map.solidAt(tx, ty) >= SOLID.Wall && inArea(tx, ty, AREAS.grenadeYard);
        if (tall(x, y) && ((tall(x - 1, y) || tall(x + 1, y)) && (tall(x, y - 1) || tall(x, y + 1)))) corners++;
      }
    }
    expect(walls).toBeGreaterThanOrEqual(8);
    expect(crates).toBeGreaterThanOrEqual(4);
    expect(low).toBeGreaterThanOrEqual(6);
    expect(corners).toBeGreaterThanOrEqual(2);
  });

  test("weapon racks name their guns and stand in both spawns", () => {
    const racks = data.props.filter((p) => p.kind === "rack");
    expect(racks.length).toBe(6);
    for (const r of racks) expect(["carbine", "longshot", "scattergun"]).toContain(r.weapon!);
    expect(racks.filter((r) => inArea(r.x, r.y, AREAS.spawnA)).length).toBe(3);
    expect(racks.filter((r) => inArea(r.x, r.y, AREAS.spawnB)).length).toBe(3);
  });

  test("every prop stands where it should: roof props on tall roofs, others on walkable floor", () => {
    for (const p of data.props) {
      const { tx, ty } = tile(p.x, p.y);
      if (PROP_INFO[p.kind].onRoof) expect(map.solidAt(tx, ty)).toBe(SOLID.Tall);
      else expect({ kind: p.kind, at: `${tx},${ty}`, floor: map.isWalkable(tx, ty) }).toEqual({ kind: p.kind, at: `${tx},${ty}`, floor: true });
    }
  });
});
