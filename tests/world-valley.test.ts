/**
 * Dust Valley (src/maps/dust-valley): the big map is closed and whole —
 * no sealed pockets, no one-tile squeezes, both spawns joined by A* — every
 * district is patrolled, the placements for the coming vehicles, emplacements,
 * drone stations and items stand on open ground of their own, and the road
 * graph is connected, wide enough for the 3.6 m tank with a lane to spare
 * along every edge, with room to turn it at every junction and bend.
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_MAP_ID, mapById, MAPS } from "../src/maps";
import { DISTRICTS, DUST_VALLEY, SPOTS } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { botGrid } from "../src/sim/bot-nav";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { footprintPoints, PLACEMENT_KINDS, placementTeam, roadNeighbours, roadsConnected, type PlacementKind } from "../src/sim/map-placements";
import { FLOOR, PROP_INFO, TILE_FLAG, WALL, type MapData } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";

const data: MapData = parseMap(DUST_VALLEY);
const map = new GameMap(data);
const grid = botGrid(map);
const at = (x: number, y: number) => ({ tx: Math.floor(x), ty: Math.floor(y) });
const TANK = PLACEMENT_KINDS.tank;
/** A tank's half-diagonal: the disc it sweeps turning on the spot. */
const TURN_RADIUS = Math.hypot(TANK.length / 2, TANK.width / 2);

/** Tiles reachable on foot from a start tile (4-way flood over walkable tiles). */
function reachable(sx: number, sy: number): Uint8Array {
  const seen = new Uint8Array(data.w * data.h);
  const stack: [number, number][] = [[sx, sy]];
  seen[sy * data.w + sx] = 1;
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
  return seen;
}

/** Is (x, y) inside a blocking prop's circle (grown by `pad`)? */
const inProp = (x: number, y: number, pad = 0) => map.obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.r + pad);

describe("Dust Valley", () => {
  test("is the default map, eight times Dust Yard's area, and Dust Yard stays", () => {
    expect(DEFAULT_MAP_ID).toBe(DUST_VALLEY.id);
    expect(mapById("dust-valley")).toBe(DUST_VALLEY);
    expect(MAPS).toContain(DUST_YARD);
    const yard = parseMap(DUST_YARD);
    expect(data.w * data.h).toBeGreaterThanOrEqual(8 * yard.w * yard.h);
    expect(data.w).toBe(192);
    expect(data.h).toBe(128);
  });

  test("is closed: every border tile is solid", () => {
    for (let x = 0; x < data.w; x++) expect([map.isSolid(x, 0), map.isSolid(x, data.h - 1)]).toEqual([true, true]);
    for (let y = 0; y < data.h; y++) expect([map.isSolid(0, y), map.isSolid(data.w - 1, y)]).toEqual([true, true]);
  });

  test("every floor tile is reachable from the raiders' spawn (no sealed pockets)", () => {
    const s = data.spawns.find((p) => p.team === 0)!;
    const seen = reachable(Math.floor(s.x), Math.floor(s.y));
    const sealed: string[] = [];
    for (let y = 0; y < data.h; y++) for (let x = 0; x < data.w; x++) if (map.isWalkable(x, y) && !seen[y * data.w + x]) sealed.push(`${x},${y}`);
    expect(sealed).toEqual([]);
  });

  test("passages are at least 2 tiles wide (no walkable tile pinched between two solids)", () => {
    const pinched: string[] = [];
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        if (!map.isWalkable(x, y)) continue;
        if ((map.isSolid(x - 1, y) && map.isSolid(x + 1, y)) || (map.isSolid(x, y - 1) && map.isSolid(x, y + 1))) pinched.push(`${x},${y}`);
      }
    }
    expect(pinched).toEqual([]);
  });

  test("the teams spawn far apart, six a side, and A* joins every spawn to every enemy spawn", () => {
    const a = data.spawns.filter((s) => s.team === 0);
    const b = data.spawns.filter((s) => s.team === 1);
    expect(a.length).toBe(6);
    expect(b.length).toBe(6);
    for (const s of [...a, ...b]) expect(grid.isWalkable(at(s.x, s.y).tx, at(s.x, s.y).ty)).toBe(true);
    const mean = (ss: typeof a) => ({ x: ss.reduce((n, s) => n + s.x, 0) / ss.length, y: ss.reduce((n, s) => n + s.y, 0) / ss.length });
    const ma = mean(a);
    const mb = mean(b);
    expect(Math.hypot(ma.x - mb.x, ma.y - mb.y)).toBeGreaterThan(140);
    for (const s of a) {
      for (const t of b) {
        const path = findPath(grid, at(s.x, s.y).tx, at(s.x, s.y).ty, at(t.x, t.y).tx, at(t.x, t.y).ty, 60000);
        expect(path).not.toBeNull();
      }
    }
  });

  test("waypoints stand on walkable floor, patrol every district, and the named spots are open floor", () => {
    for (const w of data.waypoints) {
      const { tx, ty } = at(w.x, w.y);
      expect({ at: `${tx},${ty}`, walkable: grid.isWalkable(tx, ty) }).toEqual({ at: `${tx},${ty}`, walkable: true });
    }
    for (const [name, r] of Object.entries(DISTRICTS)) {
      const n = data.waypoints.filter((w) => w.x >= r.x0 && w.x < r.x1 && w.y >= r.y0 && w.y < r.y1).length;
      expect({ name, enough: n >= 3 }).toEqual({ name, enough: true });
    }
    expect(data.waypoints.length).toBeGreaterThan(100);
    for (const [name, p] of Object.entries(SPOTS)) expect({ name, open: map.isWalkable(at(p.x, p.y).tx, at(p.x, p.y).ty) }).toEqual({ name, open: true });
  });

  test("placements: every coming kind is there, each on open floor of its own, the tall ones under open sky", () => {
    const kinds = new Set(data.entities.map((e) => e.kind));
    // Every kind of the open field: vehicles, emplacements, the drone station, items. A building's fixtures (doors,
    // switches: category "fixture") are for the maps that have such buildings, not for the valley.
    const field = (Object.keys(PLACEMENT_KINDS) as PlacementKind[]).filter((k) => PLACEMENT_KINDS[k].category !== "fixture");
    expect(field.length).toBeGreaterThanOrEqual(8);
    for (const k of field) expect({ kind: k, placed: kinds.has(k) }).toEqual({ kind: k, placed: true });
    const bad: string[] = [];
    for (const e of data.entities) {
      const def = PLACEMENT_KINDS[e.kind as PlacementKind];
      for (const p of footprintPoints(e)) {
        const { tx, ty } = at(p.x, p.y);
        if (map.isSolid(tx, ty)) bad.push(`${e.kind} at ${e.x},${e.y}: solid under ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
        else if (inProp(p.x, p.y)) bad.push(`${e.kind} at ${e.x},${e.y}: a prop at ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
        else if (def.openSky && map.isCovered(tx, ty)) bad.push(`${e.kind} at ${e.x},${e.y}: under a roof`);
      }
    }
    expect(bad).toEqual([]);
    // No two footprints overlap.
    const overlaps: string[] = [];
    data.entities.forEach((e, i) => {
      const pts = footprintPoints(e, 0.5);
      data.entities.slice(i + 1).forEach((f) => {
        const def = PLACEMENT_KINDS[f.kind as PlacementKind];
        const c = Math.cos(-f.angle);
        const s = Math.sin(-f.angle);
        const hl = def.length > 0 ? def.length / 2 : def.radius;
        const hw = def.length > 0 ? def.width / 2 : def.radius;
        if (pts.some((p) => Math.abs(c * (p.x - f.x) - s * (p.y - f.y)) < hl && Math.abs(s * (p.x - f.x) + c * (p.y - f.y)) < hw)) overlaps.push(`${e.kind}@${e.x},${e.y} / ${f.kind}@${f.x},${f.y}`);
      });
    });
    expect(overlaps).toEqual([]);
  });

  test("the teams' vehicles and emplacements stand on their own side", () => {
    for (const e of data.entities) {
      const team = placementTeam(e);
      if (team === null) continue;
      expect({ kind: e.kind, x: e.x, side: team === 1 ? e.x < 96 : e.x > 96 }).toEqual({ kind: e.kind, x: e.x, side: true });
    }
    const tanks = data.entities.filter((e) => e.kind === "tank");
    expect(tanks.length).toBeGreaterThanOrEqual(2);
  });

  test("the road graph is connected and joins both bases, the village, the compound and the town", () => {
    expect(roadsConnected(data.roads)).toBe(true);
    const names = new Set(data.roads.nodes.map((n) => n.name));
    for (const n of ["baseYard", "checkpointWest", "crossroads", "villageSquare", "compoundGate", "plaza", "townSouth"]) expect(names.has(n)).toBe(true);
  });

  test("every road edge is wide enough for the tank with a lane to spare, clear of walls and props all along", () => {
    const blocked: string[] = [];
    for (const e of data.roads.edges) {
      expect(e.width).toBeGreaterThanOrEqual(TANK.width + 2);
      const a = data.roads.nodes.find((n) => n.id === e.a)!;
      const b = data.roads.nodes.find((n) => n.id === e.b)!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      for (let t = 0; t <= len; t += 0.25) {
        for (let v = -e.width / 2 + 0.05; v <= e.width / 2 - 0.05; v += 0.25) {
          const x = a.x + ux * t - uy * v;
          const y = a.y + uy * t + ux * v;
          if (map.isSolid(Math.floor(x), Math.floor(y)) || inProp(x, y)) {
            blocked.push(`${a.name}–${b.name} at ${x.toFixed(1)},${y.toFixed(1)}`);
            t = len + 1;
            break;
          }
        }
      }
    }
    expect(blocked).toEqual([]);
  });

  test("the tank can turn on the spot at every junction and bend", () => {
    const next = roadNeighbours(data.roads);
    const cramped: string[] = [];
    for (const n of data.roads.nodes) {
      const ns = next.get(n.id)!.map((id) => data.roads.nodes.find((m) => m.id === id)!);
      const straight = ns.length === 2 && Math.abs((ns[0]!.x - n.x) * (ns[1]!.y - n.y) - (ns[0]!.y - n.y) * (ns[1]!.x - n.x)) < 1e-6;
      if (ns.length === 1 || straight) continue;
      for (let k = 0; k < 64; k++) {
        const a = (k / 64) * Math.PI * 2;
        const x = n.x + Math.cos(a) * TURN_RADIUS;
        const y = n.y + Math.sin(a) * TURN_RADIUS;
        if (map.isSolid(Math.floor(x), Math.floor(y)) || inProp(x, y)) {
          cramped.push(`${n.name} toward ${Math.round((a * 180) / Math.PI)}°`);
          break;
        }
      }
    }
    expect(cramped).toEqual([]);
  });

  test("props stand where they can: roof props on roofs, lanterns under a roof, the rest on open floor", () => {
    const bad: string[] = [];
    for (const p of data.props) {
      const { tx, ty } = at(p.x, p.y);
      const info = PROP_INFO[p.kind];
      if (info.onRoof) {
        if (!map.isSolid(tx, ty)) bad.push(`${p.kind} at ${p.x},${p.y} is not on a roof`);
      } else if (p.kind === "lantern") {
        if (!map.isCovered(tx, ty) && !map.isSolid(tx, ty)) bad.push(`lantern at ${p.x},${p.y} hangs from no roof`);
      } else if (map.isSolid(tx, ty)) bad.push(`${p.kind} at ${p.x},${p.y} stands in a wall`);
    }
    expect(bad).toEqual([]);
  });

  test("made of the right stuff: asphalt highway with its centre line, rock ridges and outcrops, a concrete apron", () => {
    const at2 = (x: number, y: number) => y * data.w + x;
    // The highway between the checkpoint and the crossroads: asphalt kerb to kerb, the lane rows either side of y 67.
    for (let y = 62; y < 72; y++) expect(data.floor[at2(84, y)]).toBe(FLOOR.asphalt);
    expect([66, 67].every((y) => (data.flags[at2(84, y)]! & TILE_FLAG.Lane) !== 0)).toBe(true);
    expect((data.flags[at2(84, 64)]! & TILE_FLAG.Lane) === 0).toBe(true);
    // No centre line across the crossroads.
    expect((data.flags[at2(96, 66)]! & TILE_FLAG.Lane) === 0).toBe(true);
    // The valley's walls and its outcrops are rock, not masonry.
    expect(data.wall[at2(0, 60)]).toBe(WALL.rock);
    expect(data.wall[at2(96, 0)]).toBe(WALL.rock);
    expect(data.floor[at2(15, 55)]).toBe(FLOOR.concrete);
    // The base's yard is gravel (the most of its open ground).
    const counts = new Map<number, number>();
    const r = DISTRICTS.base;
    for (let y = r.y0 + 1; y < r.y1 - 1; y++) for (let x = r.x0 + 1; x < r.x1 - 1; x++) if (!map.isSolid(x, y)) counts.set(data.floor[at2(x, y)]!, (counts.get(data.floor[at2(x, y)]!) ?? 0) + 1);
    expect([...counts].sort((a, b) => b[1] - a[1])[0]![0]).toBe(FLOOR.gravel);
  });

  test("lit at night: lamps in every inhabited district", () => {
    for (const name of ["base", "checkpoint", "crossroads", "village", "compound", "town"] as const) {
      const r = DISTRICTS[name];
      const lamps = data.props.filter((p) => PROP_INFO[p.kind].light && p.x >= r.x0 && p.x < r.x1 && p.y >= r.y0 && p.y < r.y1);
      expect({ name, lit: lamps.length >= 2 }).toEqual({ name, lit: true });
    }
  });
});
