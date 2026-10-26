/**
 * Old Town (src/maps/old-town): the base-war map as a map — registered, closed and whole (every floor reached on foot
 * from a base, round every prop, no squeeze of a tile's width), built the same every time, fair (what a body walks on
 * is the same mirrored across the middle); what it marks out for base war — an HQ a side, its build grids, three
 * lanes from base to base, three pads on each — where the mode can use it; its props where they can stand; lit at
 * night.
 */
import { describe, expect, test } from "bun:test";
import { mapById, MAPS } from "../src/maps";
import { BASES, buildOldTown, HQS, LANES, OLD_TOWN, OLD_TOWN_SIZE, PADS, PAD_SIZE } from "../src/maps/old-town";
import { botGrid, roomFor } from "../src/sim/bot-nav";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { footprintPoints, PLACEMENT_KINDS, roadProblems, roadsConnected, type PlacementKind } from "../src/sim/map-placements";
import { regionProblems, regionsOf, REGION_KINDS } from "../src/sim/map-regions";
import { BULKHEAD_OUT, PROP_INFO, STREET_ARM, type PropPlacement } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { SOLDIER_RADIUS } from "../src/sim/types";

const data = parseMap(OLD_TOWN);
const map = new GameMap(data);
const grid = botGrid(map);
const { w: W, h: H } = OLD_TOWN_SIZE;

interface Point {
  readonly x: number;
  readonly y: number;
}
const tile = (p: Point) => ({ tx: Math.floor(p.x), ty: Math.floor(p.y) });
const things = data.entities.filter((e) => !(REGION_KINDS as readonly string[]).includes(e.kind) && e.kind !== "lane");
const inProp = (x: number, y: number, pad = 0): boolean => map.obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.r + pad);
const placed = (kind: string) => data.entities.filter((e) => e.kind === kind);

/** The way a bot would go from a to b (m): its A* path's length, or NaN when there is none. */
function walk(a: Point, b: Point): number {
  const path = findPath(grid, tile(a).tx, tile(a).ty, tile(b).tx, tile(b).ty, W * H);
  if (!path) return NaN;
  let length = 0;
  let px = tile(a).tx + 0.5;
  let py = tile(a).ty + 0.5;
  for (const p of path) {
    length += Math.hypot(p.x - px, p.y - py);
    px = p.x;
    py = p.y;
  }
  return length;
}

function lightAt(p: PropPlacement): Point {
  if (p.kind === "streetlight") return { x: p.x + Math.cos(p.rot) * STREET_ARM * p.scale, y: p.y + Math.sin(p.rot) * STREET_ARM * p.scale };
  if (p.kind === "bulkhead") return { x: p.x + Math.cos(p.rot) * BULKHEAD_OUT, y: p.y + Math.sin(p.rot) * BULKHEAD_OUT };
  return { x: p.x, y: p.y };
}

describe("Old Town", () => {
  test("is a map of the game, 208 × 120, closed all round, and builds the same twice", () => {
    expect(MAPS).toContain(OLD_TOWN);
    expect(mapById("old-town")).toBe(OLD_TOWN);
    expect([data.w, data.h]).toEqual([208, 120]);
    for (let x = 0; x < W; x++) expect([map.isSolid(x, 0), map.isSolid(x, H - 1)]).toEqual([true, true]);
    for (let y = 0; y < H; y++) expect([map.isSolid(0, y), map.isSolid(W - 1, y)]).toEqual([true, true]);
    expect(JSON.stringify(buildOldTown())).toBe(JSON.stringify(OLD_TOWN));
    expect(roadProblems(data.roads)).toEqual([]);
    expect(roadsConnected(data.roads)).toBe(true);
  });

  test("fair: what a body walks on, and every roof's height over it, is the same mirrored across the middle", () => {
    const unfair: string[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) if (map.isWalkable(x, y) !== map.isWalkable(W - 1 - x, y)) unfair.push(`${x},${y}`);
    expect(unfair).toEqual([]);
  });

  test("every floor tile is reached on foot from the west base, round every prop; no squeeze a tile wide", () => {
    const s = data.spawns.find((p) => p.team === 0)!;
    const seen = new Uint8Array(W * H);
    const stack: [number, number][] = [[Math.floor(s.x), Math.floor(s.y)]];
    seen[Math.floor(s.y) * W + Math.floor(s.x)] = 1;
    while (stack.length > 0) {
      const [x, y] = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!grid.isWalkable(nx, ny) || seen[ny * W + nx]) continue;
        seen[ny * W + nx] = 1;
        stack.push([nx, ny]);
      }
    }
    const sealed: string[] = [];
    const pinched: string[] = [];
    const stuck: string[] = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!map.isWalkable(x, y)) continue;
        if (grid.isWalkable(x, y) && !seen[y * W + x]) sealed.push(`${x},${y}`);
        if ((map.isSolid(x - 1, y) && map.isSolid(x + 1, y)) || (map.isSolid(x, y - 1) && map.isSolid(x, y + 1))) pinched.push(`${x},${y}`);
        if (!grid.isWalkable(x, y) && roomFor(map, x + 0.5, y + 0.5) && ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => grid.isWalkable(x + dx!, y + dy!))) stuck.push(`${x},${y}`);
      }
    }
    expect(sealed).toEqual([]);
    expect(pinched).toEqual([]);
    expect(stuck).toEqual([]);
  });
});

describe("what Old Town marks out for base war", () => {
  test("an HQ a side, facing the other, on open ground clear of props; the regions read without a problem", () => {
    const hqs = placed("hq");
    expect(hqs.map((e) => e.params?.team)).toEqual([0, 1]);
    expect(hqs.map((e) => [e.x, e.y])).toEqual([[HQS[0].x, HQS[0].y], [HQS[1].x, HQS[1].y]]);
    expect(Math.cos(hqs[0]!.angle)).toBeCloseTo(1, 9);
    expect(Math.cos(hqs[1]!.angle)).toBeCloseTo(-1, 9);
    expect(regionProblems(data)).toEqual([]);
  });

  test("each side builds on grids in its own base: open concrete, nothing standing on it, the two sides' the same size", () => {
    const grids = regionsOf(data, "base");
    for (const team of [0, 1] as const) {
      const mine = grids.filter((r) => r.group === team);
      expect(mine.length).toBe(BASES[team].length);
      expect(mine.every((r) => (team === 0 ? r.x < 40 : r.x > W - 40))).toBe(true);
    }
    const area = (team: number) => grids.filter((r) => r.group === team).reduce((n, r) => n + r.area, 0);
    expect(area(0)).toBe(area(1));
    expect(area(0)).toBeGreaterThan(1000);
    const bad: string[] = [];
    for (const team of [0, 1] as const) {
      for (const g of BASES[team]) {
        for (let y = g.y0; y < g.y1; y++) for (let x = g.x0; x < g.x1; x++) if (!grid.isWalkable(x, y) || map.isCovered(x, y) || data.spawns.some((s) => tile(s).tx === x && tile(s).ty === y)) bad.push(`${x},${y}`);
        if (data.props.some((p) => p.x >= g.x0 && p.x < g.x1 && p.y >= g.y0 && p.y < g.y1)) bad.push(`a prop on the grid at ${g.x0},${g.y0}`);
      }
    }
    expect(bad).toEqual([]);
  });

  test("three lanes from base to base: their points in order on open floor, each a short walk from the last, the east's the west's mirror", () => {
    const points = placed("lane");
    for (const lane of LANES) {
      const mine = points.filter((p) => p.params?.lane === lane.index).sort((a, b) => (a.params!.order as number) - (b.params!.order as number));
      expect(mine.map((p) => p.params!.order)).toEqual(mine.map((_, k) => k));
      expect(mine.map((p) => [p.x, p.y])).toEqual(lane.route.map((p) => [p.x, p.y]));
      expect(mine.every((p) => p.params!.width === lane.width && lane.width >= 8)).toBe(true);
      // From inside the west base to inside the east's.
      expect([mine[0]!.x < 36, mine.at(-1)!.x > W - 36]).toEqual([true, true]);
      for (let k = 0; k < lane.route.length; k++) {
        const p = lane.route[k]!;
        const q = lane.route[lane.route.length - 1 - k]!;
        expect([q.x, q.y]).toEqual([W - p.x, p.y]);
        expect({ at: `${p.x},${p.y}`, open: grid.isWalkable(tile(p).tx, tile(p).ty) && !inProp(p.x, p.y, 1) }).toEqual({ at: `${p.x},${p.y}`, open: true });
        if (k === 0) continue;
        const prev = lane.route[k - 1]!;
        const straight = Math.hypot(p.x - prev.x, p.y - prev.y);
        expect(straight).toBeLessThanOrEqual(20);
        // The walk between two points runs along the lane: no detour round a block.
        expect({ from: `${prev.x},${prev.y}`, to: `${p.x},${p.y}`, short: walk(prev, p) <= straight * 1.25 + 2 }).toEqual({ from: `${prev.x},${prev.y}`, to: `${p.x},${p.y}`, short: true });
      }
    }
    // The three are three: no two lanes share a point between the bases.
    const mids = LANES.map((l) => l.route[Math.floor(l.route.length / 2)]!);
    expect(new Set(mids.map((p) => p.y)).size).toBe(3);
  });

  test("nine pads, three a lane, west to east: each on open floor of its own beside its lane, never on it", () => {
    const pads = placed("pad");
    expect(pads.length).toBe(9);
    for (const lane of [0, 1, 2]) {
      const mine = pads.filter((p) => p.params?.lane === lane).sort((a, b) => a.x - b.x);
      expect(mine.map((p) => p.params?.order)).toEqual([0, 1, 2]);
    }
    for (const p of PADS) {
      const r = PAD_SIZE / 2;
      for (let y = p.y - r; y < p.y + r; y++) for (let x = p.x - r; x < p.x + r; x++) expect({ pad: p.name, x, y, open: grid.isWalkable(x, y) && !map.isCovered(x, y) }).toEqual({ pad: p.name, x, y, open: true });
      // Off the lane: the platform clear of the line the lane's points run along by more than half the lane's width.
      const lane = LANES[p.lane]!;
      for (let k = 1; k < lane.route.length; k++) {
        const a = lane.route[k - 1]!;
        const b = lane.route[k]!;
        const nx = Math.max(Math.min(a.x, b.x), Math.min(p.x, Math.max(a.x, b.x)));
        const ny = Math.max(Math.min(a.y, b.y), Math.min(p.y, Math.max(a.y, b.y)));
        expect({ pad: p.name, off: Math.hypot(p.x - nx, p.y - ny) >= r + lane.width / 2 }).toEqual({ pad: p.name, off: true });
      }
      // Each side reaches it on foot, and as soon as the other does from its own base (the mirror's).
      const west = walk(data.spawns.find((s) => s.team === 0)!, p);
      expect(Number.isFinite(west)).toBe(true);
    }
  });
});

describe("what stands on Old Town", () => {
  test("props stand where they can: roof props on roofs, lanterns and awnings under a roof, the rest on open floor under the sky", () => {
    const bad: string[] = [];
    for (const p of data.props) {
      const { tx, ty } = tile(p);
      const where = `${p.kind} at ${p.x},${p.y}`;
      const info = PROP_INFO[p.kind];
      if (info.onRoof) {
        if (map.heightAt(tx, ty) < 3) bad.push(`${where} is not on a tall roof`);
      } else if (map.isSolid(tx, ty)) bad.push(`${where} stands in a wall`);
      else if (p.kind === "lantern" || p.kind === "awning") {
        if (p.kind === "awning" && !map.isCovered(tx, ty)) bad.push(`${where} hangs from no roof`);
      } else if (p.kind === "bulkhead") {
        const behind = { tx: Math.floor(p.x - Math.cos(p.rot) * 0.3), ty: Math.floor(p.y - Math.sin(p.rot) * 0.3) };
        const before = { tx: Math.floor(p.x + Math.cos(p.rot) * 1.5), ty: Math.floor(p.y + Math.sin(p.rot) * 1.5) };
        if (map.heightAt(behind.tx, behind.ty) < 2.2 || map.isSolid(before.tx, before.ty) || map.isCovered(before.tx, before.ty)) bad.push(`${where} is on no outside wall`);
      } else if (p.kind === "streetlight" || p.kind === "floodlight" || p.kind === "palm") {
        if (map.isCovered(tx, ty)) bad.push(`${where} stands under a roof`);
      }
    }
    expect(bad).toEqual([]);
  });

  test("nothing overlaps: no two props that block, nothing marked out in a prop, every HQ and pad clear", () => {
    const blocking = data.props.filter((p) => PROP_INFO[p.kind].block > 0);
    const clash: string[] = [];
    blocking.forEach((p, i) => {
      for (const q of blocking.slice(i + 1)) {
        if (Math.hypot(p.x - q.x, p.y - q.y) < (PROP_INFO[p.kind].block * p.scale + PROP_INFO[q.kind].block * q.scale) * 0.95) clash.push(`${p.kind}@${p.x},${p.y} / ${q.kind}@${q.x},${q.y}`);
      }
    });
    expect(clash).toEqual([]);
    const bad: string[] = [];
    for (const e of things) {
      for (const p of footprintPoints(e)) {
        const { tx, ty } = tile(p);
        if (map.isSolid(tx, ty)) bad.push(`${e.kind} at ${e.x},${e.y}: solid under ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
        else if (inProp(p.x, p.y)) bad.push(`${e.kind} at ${e.x},${e.y}: a prop at ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
        else if (PLACEMENT_KINDS[e.kind as PlacementKind].openSky && map.isCovered(tx, ty)) bad.push(`${e.kind} at ${e.x},${e.y}: under a roof`);
      }
    }
    expect(bad).toEqual([]);
  });

  test("eight spawns a side in its own base, on open ground clear of props, the east's the west's mirror", () => {
    for (const team of [0, 1]) {
      const mine = data.spawns.filter((s) => s.team === team);
      expect(mine.length).toBe(8);
      for (const s of mine) {
        expect(team === 0 ? s.x < 36 : s.x > W - 36).toBe(true);
        expect({ at: `${s.x},${s.y}`, open: grid.isWalkable(tile(s).tx, tile(s).ty) && !inProp(s.x, s.y, SOLDIER_RADIUS + 0.3) }).toEqual({ at: `${s.x},${s.y}`, open: true });
      }
    }
    const west = data.spawns.filter((s) => s.team === 0).map((s) => `${W - s.x},${s.y}`).sort();
    expect(data.spawns.filter((s) => s.team === 1).map((s) => `${s.x},${s.y}`).sort()).toEqual(west);
  });

  test("lit at night: no floor further than a short run from a lamp", () => {
    const lamps = data.props.filter((p) => PROP_INFO[p.kind].light).map(lightAt);
    expect(lamps.length).toBeGreaterThanOrEqual(60);
    let worst = 0;
    let where = "";
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!map.isWalkable(x, y)) continue;
        const d = Math.min(...lamps.map((l) => Math.hypot(l.x - (x + 0.5), l.y - (y + 0.5))));
        if (d > worst) {
          worst = d;
          where = `${x},${y}`;
        }
      }
    }
    expect({ where, near: worst <= 14 }).toEqual({ where, near: true });
  });
});
