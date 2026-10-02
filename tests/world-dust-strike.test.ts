/**
 * Dust Strike (src/maps/dust-strike): Strike's first map as a map — registered,
 * closed and whole (every floor reached on foot round every prop, no squeeze
 * of a tile's width, every gate three tiles or more but the window), built
 * the same every time, in Dust Yard's materials; ten spawns a side on open
 * ground of their own, staggered, none in a line of fire from the middle;
 * the sites a screen wide, their squares painted and open; every named place
 * reached from every spawn; lamps wherever a body can stand; nothing placed
 * on anything else. And its timings, measured by the path the bots plan
 * (`botGrid` + A*) at a rifle's run: the defenders at either site in 6–8 s,
 * 9–11 s between the sites, the attackers at a site's nearest way in a
 * second or two (three at most) after the defenders are on it.
 */
import { describe, expect, test } from "bun:test";
import { mapById, MAPS } from "../src/maps";
import { AREAS, buildDustStrike, BUY_ZONES, DUST_STRIKE, ENTRANCES, GATES, SIDE, SITES, SPAWNS, STRIKE_SIZE, STRIKE_SPOTS, type AreaName, type SiteName } from "../src/maps/dust-strike";
import { DUST_YARD } from "../src/maps/dust-yard";
import { botGrid, roomFor } from "../src/sim/bot-nav";
import { GameMap } from "../src/sim/game-map";
import { clearLine } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { footprintPoints, PLACEMENT_KINDS, type PlacementKind } from "../src/sim/map-placements";
import { BULKHEAD_OUT, PROP_INFO, STREET_ARM, TILE_FLAG, type MapData, type PropPlacement } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { AIM_HEIGHT, SOLDIER_RADIUS } from "../src/sim/types";

const data: MapData = parseMap(DUST_STRIKE);
const map = new GameMap(data);
const grid = botGrid(map);

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A rifle's run (m/s): what the timings are counted at. */
const RUN = 4.7;
/** What a timing may be off its window by (s). */
const TOLERANCE = 0.5;

const tile = (p: Point) => ({ tx: Math.floor(p.x), ty: Math.floor(p.y) });
const within = (p: Point, r: Box): boolean => p.x >= r.x0 && p.x < r.x1 && p.y >= r.y0 && p.y < r.y1;
const centre = (r: Box): Point => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });
const spawnsOf = (team: number) => data.spawns.filter((s) => s.team === team);
const attackers = spawnsOf(SIDE.attackers);
const defenders = spawnsOf(SIDE.defenders);
/** Is (x, y) inside a blocking prop's circle, grown by `pad`? */
const inProp = (x: number, y: number, pad = 0): boolean => map.obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.r + pad);
const tilesOf = (r: Box): Point[] => {
  const out: Point[] = [];
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) out.push({ x, y });
  return out;
};

/** The way a bot would go from a to b (m): its A* path's length, or NaN when there is none. */
function walk(a: Point, b: Point): number {
  const path = findPath(grid, tile(a).tx, tile(a).ty, tile(b).tx, tile(b).ty, data.w * data.h);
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

/** Seconds from a to b at a run. */
const run = (a: Point, b: Point): number => walk(a, b) / RUN;
const mean = (xs: readonly number[]): number => xs.reduce((n, x) => n + x, 0) / xs.length;
/** A side's time to a point: the mean over its spawns. */
const sideTo = (side: readonly Point[], to: Point): number => mean(side.map((s) => run(s, to)));
const siteCentre = (s: SiteName): Point => centre(SITES[s]);

/** Where a lamp's light hangs. */
function lightAt(p: PropPlacement): Point {
  if (p.kind === "streetlight") return { x: p.x + Math.cos(p.rot) * STREET_ARM * p.scale, y: p.y + Math.sin(p.rot) * STREET_ARM * p.scale };
  if (p.kind === "bulkhead") return { x: p.x + Math.cos(p.rot) * BULKHEAD_OUT, y: p.y + Math.sin(p.rot) * BULKHEAD_OUT };
  return { x: p.x, y: p.y };
}

describe("Dust Strike", () => {
  test("is a map of the game, 90 × 80, closed all round, and builds the same twice", () => {
    expect(MAPS).toContain(DUST_STRIKE);
    expect(mapById("dust-strike")).toBe(DUST_STRIKE);
    expect([data.w, data.h]).toEqual([STRIKE_SIZE.w, STRIKE_SIZE.h]);
    expect([data.w, data.h]).toEqual([90, 80]);
    for (let x = 0; x < data.w; x++) expect([map.isSolid(x, 0), map.isSolid(x, data.h - 1)]).toEqual([true, true]);
    for (let y = 0; y < data.h; y++) expect([map.isSolid(0, y), map.isSolid(data.w - 1, y)]).toEqual([true, true]);
    expect(JSON.stringify(buildDustStrike())).toBe(JSON.stringify(DUST_STRIKE));
  });

  test("every floor tile is reached on foot from the attackers' spawn, round every prop", () => {
    const s = attackers[0]!;
    const seen = new Uint8Array(data.w * data.h);
    const stack: [number, number][] = [[Math.floor(s.x), Math.floor(s.y)]];
    seen[Math.floor(s.y) * data.w + Math.floor(s.x)] = 1;
    while (stack.length > 0) {
      const [x, y] = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!grid.isWalkable(nx, ny) || seen[ny * data.w + nx]) continue;
        seen[ny * data.w + nx] = 1;
        stack.push([nx, ny]);
      }
    }
    const sealed: string[] = [];
    for (let y = 0; y < data.h; y++) for (let x = 0; x < data.w; x++) if (grid.isWalkable(x, y) && !seen[y * data.w + x]) sealed.push(`${x},${y}`);
    expect(sealed).toEqual([]);
    // Nowhere a body is boxed in by props: every floor tile a prop takes from the bots, where a body can still stand,
    // has a free one beside it.
    const stuck: string[] = [];
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        if (!map.isWalkable(x, y) || grid.isWalkable(x, y) || !roomFor(map, x + 0.5, y + 0.5)) continue;
        if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => grid.isWalkable(x + dx!, y + dy!))) stuck.push(`${x},${y}`);
      }
    }
    expect(stuck).toEqual([]);
  });

  test("no cage: wherever a body can stand — between a pole, a drum and a wall — it can walk out", () => {
    // Where a body fits, eight points a tile; the ones walked to from a spawn, a step at a time through places it fits.
    const N = 8;
    const W = data.w * N;
    const H = data.h * N;
    const fits = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) fits[j * W + i] = roomFor(map, (i + 0.5) / N, (j + 0.5) / N) ? 1 : 0;
    const s = attackers[0]!;
    const start = Math.floor(s.y * N) * W + Math.floor(s.x * N);
    const reached = new Uint8Array(W * H);
    reached[start] = 1;
    const stack = [start];
    while (stack.length > 0) {
      const k = stack.pop()!;
      for (const d of [1, -1, W, -W]) {
        const n = k + d;
        if (n < 0 || n >= W * H || !fits[n] || reached[n] || (Math.abs(d) === 1 && Math.floor(n / W) !== Math.floor(k / W))) continue;
        reached[n] = 1;
        stack.push(n);
      }
    }
    const caged = new Set<string>();
    for (let k = 0; k < W * H; k++) if (fits[k] && !reached[k]) caged.add(`${Math.floor((k % W) / N)},${Math.floor(k / W / N)}`);
    expect([...caged]).toEqual([]);
  });

  test("passages are two tiles wide or more: no floor tile pinched between two solids", () => {
    const pinched: string[] = [];
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        if (!map.isWalkable(x, y)) continue;
        if ((map.isSolid(x - 1, y) && map.isSolid(x + 1, y)) || (map.isSolid(x, y - 1) && map.isSolid(x, y + 1))) pinched.push(`${x},${y}`);
      }
    }
    expect(pinched).toEqual([]);
  });

  test("every gate is three tiles wide or more — the window two, between sills an eye goes over — and open all through", () => {
    for (const [name, g] of Object.entries(GATES)) {
      const width = Math.max(g.x1 - g.x0, g.y1 - g.y0);
      expect({ name, wide: width >= (name === "bWindow" ? 2 : 3) }).toEqual({ name, wide: true });
      for (const t of tilesOf(g)) expect({ name, at: `${t.x},${t.y}`, open: grid.isWalkable(t.x, t.y) }).toEqual({ name, at: `${t.x},${t.y}`, open: true });
    }
    // The window's sills: low, a tile either side of it.
    const w = GATES.bWindow;
    for (const x of [w.x0 - 1, w.x1]) expect(map.heightAt(x, w.y0)).toBeCloseTo(0.95, 5);
    // Site A's parapet is a parapet: a body stops at it, a round at chest height goes over.
    expect(map.isSolid(68, 22)).toBe(true);
    expect(map.heightAt(68, 22)).toBeLessThan(AIM_HEIGHT);
  });

  test("made of Dust Yard's stuff: no floor or wall the yard does not have", () => {
    const yard = parseMap(DUST_YARD);
    const used = (m: MapData, layer: Uint8Array, solid: boolean): Set<number> => {
      const out = new Set<number>();
      for (let i = 0; i < m.w * m.h; i++) if ((m.solid[i] !== 0) === solid) out.add(layer[i]!);
      return out;
    };
    for (const f of used(data, data.floor, false)) expect({ floor: f, inYard: used(yard, yard.floor, false).has(f) }).toEqual({ floor: f, inYard: true });
    for (const w of used(data, data.wall, true)) expect({ wall: w, inYard: used(yard, yard.wall, true).has(w) }).toEqual({ wall: w, inYard: true });
  });
});

describe("Dust Strike's spawns", () => {
  test("ten a side, each in its own yard — its side's buy zone — on open ground clear of walls, props and what is parked", () => {
    expect([attackers.length, defenders.length]).toEqual([SPAWNS.attackers.at.length, SPAWNS.defenders.at.length]);
    expect(attackers.length).toBeGreaterThanOrEqual(8);
    expect(defenders.length).toBeGreaterThanOrEqual(8);
    const parked = data.entities.flatMap((e) => footprintPoints(e, 0.5));
    for (const s of [...attackers, ...defenders]) {
      const at = `${s.x},${s.y}`;
      expect({ at, open: grid.isWalkable(tile(s).tx, tile(s).ty) && !inProp(s.x, s.y, SOLDIER_RADIUS + 0.3) }).toEqual({ at, open: true });
      expect({ at, clear: parked.every((p) => Math.hypot(p.x - s.x, p.y - s.y) > 1) }).toEqual({ at, clear: true });
    }
    for (const s of attackers) expect([within(s, BUY_ZONES.attackers), within(s, BUY_ZONES.defenders)]).toEqual([true, false]);
    for (const s of defenders) expect([within(s, BUY_ZONES.defenders), within(s, BUY_ZONES.attackers)]).toEqual([true, false]);
    // The attackers in the south, the defenders in the north, between the sites.
    expect(mean(attackers.map((s) => s.y))).toBeGreaterThan(60);
    expect(mean(defenders.map((s) => s.y))).toBeLessThan(14);
    const dx = mean(defenders.map((s) => s.x));
    expect(dx).toBeGreaterThan(centre(SITES.B).x);
    expect(dx).toBeLessThan(centre(SITES.A).x);
  });

  test("staggered: nobody starts within three metres of another, nor in the line the one behind looks along", () => {
    for (const side of [attackers, defenders]) {
      for (const s of side) {
        for (const o of side) {
          if (o === s) continue;
          const at = `${s.x},${s.y} / ${o.x},${o.y}`;
          expect({ at, apart: Math.hypot(o.x - s.x, o.y - s.y) >= 3 }).toEqual({ at, apart: true });
          // Ahead of `s`, within eight metres, nobody stands within a body's width of its line.
          const along = (o.x - s.x) * Math.cos(s.angle) + (o.y - s.y) * Math.sin(s.angle);
          const across = Math.abs(-(o.x - s.x) * Math.sin(s.angle) + (o.y - s.y) * Math.cos(s.angle));
          expect({ at, inLine: along > 0 && along < 8 && across < 2 * SOLDIER_RADIUS }).toEqual({ at, inLine: false });
        }
      }
    }
  });

  test("nothing fired through the middle's doors reaches a spawn: no line at chest height from the far side of them", () => {
    // Every open tile of the lanes the other side holds first, nine points a tile, against every spawn.
    const from = (areas: readonly AreaName[]): Point[] =>
      areas.flatMap((a) => tilesOf(AREAS[a]).filter((t) => map.isWalkable(t.x, t.y)).flatMap((t) => [0.17, 0.5, 0.83].flatMap((u) => [0.17, 0.5, 0.83].map((v) => ({ x: t.x + u, y: t.y + v })))));
    const seen = (spawns: readonly Point[], points: readonly Point[]): string[] =>
      spawns.flatMap((s) => points.filter((p) => clearLine(map, p.x, p.y, AIM_HEIGHT, s.x, s.y, AIM_HEIGHT)).map((p) => `${s.x},${s.y} from ${p.x.toFixed(2)},${p.y.toFixed(2)}`));
    expect(seen(defenders, from(["mid", "sideAlley", "shortStairs", "lowerTunnels", "tYard"]))).toEqual([]);
    expect(seen(attackers, from(["ctMid", "crossStreet", "ctStreet"]))).toEqual([]);
  });
});

describe("Dust Strike's sites and places", () => {
  test("each site's square lies inside its site, a screen wide, open floor nearly all of it, painted with its line and its letter", () => {
    const home: Record<SiteName, Box> = { A: AREAS.aSite, B: AREAS.bCourt };
    for (const name of Object.keys(SITES) as SiteName[]) {
      const zone = SITES[name];
      const site = home[name];
      // The whole site fits the default view (27 × 15 tiles); the square is ten tiles or more each way.
      expect({ name, w: site.x1 - site.x0, h: site.y1 - site.y0 }).toEqual({ name, w: 15, h: 15 });
      expect({ name, inside: zone.x0 >= site.x0 && zone.y0 >= site.y0 && zone.x1 <= site.x1 && zone.y1 <= site.y1 }).toEqual({ name, inside: true });
      expect(Math.min(zone.x1 - zone.x0, zone.y1 - zone.y0)).toBeGreaterThanOrEqual(10);
      const tiles = tilesOf(zone);
      const open = tiles.filter((t) => grid.isWalkable(t.x, t.y));
      expect({ name, open: open.length >= tiles.length * 0.75 }).toEqual({ name, open: true });
      for (const t of tiles.filter((u) => map.isWalkable(u.x, u.y))) expect({ name, at: `${t.x},${t.y}`, line: (map.flagsAt(t.x, t.y) & TILE_FLAG.Bay) !== 0 }).toEqual({ name, at: `${t.x},${t.y}`, line: true });
      const letter = tiles.filter((t) => (map.flagsAt(t.x, t.y) & TILE_FLAG.Paint) !== 0).length;
      expect({ name, letter }).toEqual({ name, letter: name === "A" ? 14 : 16 });
      // A way in for each side, and more than one for the attackers' foe to watch.
      expect(Object.keys(ENTRANCES[name]).length).toBeGreaterThanOrEqual(3);
      for (const [way, p] of Object.entries(ENTRANCES[name])) expect({ name, way, inside: within(p, site) && grid.isWalkable(tile(p).tx, tile(p).ty) }).toEqual({ name, way, inside: true });
    }
    // The sites do not touch, nor a buy zone.
    expect(SITES.A.x0).toBeGreaterThan(SITES.B.x1 + 20);
    for (const z of Object.values(BUY_ZONES)) for (const s of Object.values(SITES)) expect(z.x0 < s.x1 && s.x0 < z.x1 && z.y0 < s.y1 && s.y0 < z.y1).toBe(false);
  });

  test("every named place is open floor, and reached from every spawn of both sides", () => {
    const places: [string, Point][] = [
      ...Object.entries(STRIKE_SPOTS),
      ...(Object.keys(SITES) as SiteName[]).map((s): [string, Point] => [`site ${s}`, siteCentre(s)]),
      ...(Object.keys(ENTRANCES) as SiteName[]).flatMap((s) => Object.entries(ENTRANCES[s]).map(([way, p]): [string, Point] => [`${s} ${way}`, p])),
    ];
    for (const [name, p] of places) {
      expect({ name, open: grid.isWalkable(tile(p).tx, tile(p).ty) }).toEqual({ name, open: true });
      for (const s of [...attackers, ...defenders]) expect({ name, from: `${s.x},${s.y}`, reached: Number.isFinite(walk(s, p)) }).toEqual({ name, from: `${s.x},${s.y}`, reached: true });
    }
    // Every ground of the plan holds a waypoint or a spawn: the bots go everywhere.
    for (const name of Object.keys(AREAS) as AreaName[]) {
      const visited = [...data.waypoints, ...data.spawns].some((w) => within(w, AREAS[name]));
      expect({ name, visited }).toEqual({ name, visited: true });
    }
    for (const w of data.waypoints) expect({ at: `${w.x},${w.y}`, open: grid.isWalkable(tile(w).tx, tile(w).ty) }).toEqual({ at: `${w.x},${w.y}`, open: true });
  });
});

describe("Dust Strike's timings (the bots' paths, at a run)", () => {
  const toA = sideTo(defenders, siteCentre("A"));
  const toB = sideTo(defenders, siteCentre("B"));

  test("a defender is on either site in 6–8 s, and goes from one to the other in 9–11 s", () => {
    for (const t of [toA, toB]) {
      expect(t).toBeGreaterThanOrEqual(6 - TOLERANCE);
      expect(t).toBeLessThanOrEqual(8 + TOLERANCE);
    }
    const between = run(siteCentre("A"), siteCentre("B"));
    expect(between).toBeGreaterThanOrEqual(9 - TOLERANCE);
    expect(between).toBeLessThanOrEqual(11 + TOLERANCE);
    // Each way: the same road.
    expect(run(siteCentre("B"), siteCentre("A"))).toBeCloseTo(between, 6);
  });

  test("an attacker reaches a site's nearest way in a second or two after a defender is on it — three at most, never before", () => {
    const first = (site: SiteName): number => Math.min(...Object.values(ENTRANCES[site]).map((p) => sideTo(attackers, p)));
    for (const [site, defended] of [["A", toA], ["B", toB]] as const) {
      const lead = first(site) - defended;
      expect({ site, soon: lead >= 1 - TOLERANCE, late: lead <= 3 }).toEqual({ site, soon: true, late: true });
    }
    // The nearest ways are the attackers' own: the short way's head, the tunnels' mouth.
    expect(sideTo(attackers, ENTRANCES.A.short)).toBeLessThan(sideTo(attackers, ENTRANCES.A.ramp));
    expect(sideTo(attackers, ENTRANCES.A.short)).toBeLessThan(sideTo(attackers, ENTRANCES.A.street));
    expect(sideTo(attackers, ENTRANCES.B.tunnels)).toBeLessThan(sideTo(attackers, ENTRANCES.B.doors));
  });

  test("Long is the long way: the attackers come through its doors as a defender reaches the ramp's foot; the middle's doors are the defenders' first", () => {
    const doors = sideTo(attackers, STRIKE_SPOTS.beforeLongDoors);
    const foot = sideTo(defenders, STRIKE_SPOTS.aLong);
    expect(doors - foot).toBeGreaterThanOrEqual(-TOLERANCE);
    expect(doors - foot).toBeLessThanOrEqual(2 + TOLERANCE);
    expect(sideTo(attackers, ENTRANCES.A.ramp) - sideTo(attackers, ENTRANCES.A.short)).toBeGreaterThan(3);
    expect(sideTo(defenders, STRIKE_SPOTS.ctMid)).toBeLessThan(sideTo(attackers, STRIKE_SPOTS.midDoors));
  });

  test("no spawn is a head start: each side's slowest to a site is within three seconds of its quickest", () => {
    for (const site of Object.keys(SITES) as SiteName[]) {
      const d = defenders.map((s) => run(s, siteCentre(site)));
      expect(Math.max(...d) - Math.min(...d)).toBeLessThan(3);
      const a = attackers.map((s) => Math.min(...Object.values(ENTRANCES[site]).map((p) => run(s, p))));
      expect(Math.max(...a) - Math.min(...a)).toBeLessThan(3.5);
    }
  });
});

describe("what stands on Dust Strike", () => {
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
        if (!map.isCovered(tx, ty)) bad.push(`${where} hangs from no roof`);
      } else if (p.kind === "bulkhead") {
        const behind = { tx: Math.floor(p.x - Math.cos(p.rot) * 0.3), ty: Math.floor(p.y - Math.sin(p.rot) * 0.3) };
        const before = { tx: Math.floor(p.x + Math.cos(p.rot) * 1.5), ty: Math.floor(p.y + Math.sin(p.rot) * 1.5) };
        if (map.heightAt(behind.tx, behind.ty) < 2.2 || map.isSolid(before.tx, before.ty) || map.isCovered(before.tx, before.ty)) bad.push(`${where} is on no outside wall`);
      } else if (p.kind === "streetlight" || p.kind === "floodlight" || p.kind === "palm") {
        if (map.isCovered(tx, ty)) bad.push(`${where} stands under a roof`);
      }
    }
    expect(bad).toEqual([]);
    // An awning slopes to open ground under the sky beside it.
    for (const p of data.props.filter((q) => q.kind === "awning")) {
      const { tx, ty } = tile(p);
      const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !map.isSolid(tx + dx!, ty + dy!) && !map.isCovered(tx + dx!, ty + dy!));
      expect({ at: `${p.x},${p.y}`, open }).toEqual({ at: `${p.x},${p.y}`, open: true });
    }
  });

  test("nothing overlaps: no two props that block, no prop in a parked hull, each hull on open floor of its own", () => {
    const blocking = data.props.filter((p) => PROP_INFO[p.kind].block > 0);
    const clash: string[] = [];
    blocking.forEach((p, i) => {
      for (const q of blocking.slice(i + 1)) {
        if (Math.hypot(p.x - q.x, p.y - q.y) < (PROP_INFO[p.kind].block * p.scale + PROP_INFO[q.kind].block * q.scale) * 0.95) clash.push(`${p.kind}@${p.x},${p.y} / ${q.kind}@${q.x},${q.y}`);
      }
    });
    expect(clash).toEqual([]);
    const bad: string[] = [];
    for (const e of data.entities) {
      const def = PLACEMENT_KINDS[e.kind as PlacementKind];
      for (const p of footprintPoints(e)) {
        const { tx, ty } = tile(p);
        if (map.isSolid(tx, ty)) bad.push(`${e.kind} at ${e.x},${e.y}: solid under ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
        else if (inProp(p.x, p.y)) bad.push(`${e.kind} at ${e.x},${e.y}: a prop at ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
        else if (def.openSky && map.isCovered(tx, ty)) bad.push(`${e.kind} at ${e.x},${e.y}: under a roof`);
      }
    }
    expect(bad).toEqual([]);
    // What is parked stands in a yard, off every lane and out of both sites.
    for (const e of data.entities.filter((p) => PLACEMENT_KINDS[p.kind as PlacementKind].category === "vehicle")) {
      expect({ at: `${e.x},${e.y}`, yard: within(e, AREAS.tYard) || within(e, AREAS.ctYard) || within(e, AREAS.outsideLong) }).toEqual({ at: `${e.x},${e.y}`, yard: true });
    }
    // No weapon lies about, on a rack or on the ground: Strike's are bought.
    expect(data.props.filter((p) => p.kind === "rack").length + data.entities.filter((e) => e.kind === "item").length).toBe(0);
  });

  test("lit at night: no floor further than a short run from a lamp, a lamp or more over every ground of the plan", () => {
    const lamps = data.props.filter((p) => PROP_INFO[p.kind].light).map(lightAt);
    expect(lamps.length).toBeGreaterThanOrEqual(30);
    let worst = 0;
    let where = "";
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        if (!map.isWalkable(x, y)) continue;
        const d = Math.min(...lamps.map((l) => Math.hypot(l.x - (x + 0.5), l.y - (y + 0.5))));
        if (d > worst) {
          worst = d;
          where = `${x},${y}`;
        }
      }
    }
    // (A street lamp's pool is eleven metres across its radius; twelve is a stride past its edge.)
    expect({ where, near: worst <= 12 }).toEqual({ where, near: true });
    // The tunnels are the tired lamps': none other under their roof.
    const under = data.props.filter((p) => PROP_INFO[p.kind].light && (within(p, AREAS.upperTunnels) || within(p, AREAS.lowerTunnels) || within(p, AREAS.tunnelStairs)));
    expect(under.length).toBeGreaterThanOrEqual(5);
    for (const p of under) expect([p.kind, p.scale < 0.95]).toEqual(["lantern", true]);
  });
});
