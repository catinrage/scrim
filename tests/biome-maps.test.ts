/**
 * Showcase biome maps: Night Harbor (rainy night port) and Frostpeak (alpine
 * snowy outpost). Verifies registration, geometry, connectivity, spawns,
 * props, CTF bases, Beacon spots, regions, waypoints, and 5v5 TDM bot soaks.
 */
import { describe, expect, test } from "bun:test";
import { BEACON_MODES, CTF_MODES, FIGHT_MODES, mapById, MAPS, mapSuits, NIGHT_MODES } from "../src/maps";
import { FROSTPEAK, FROSTPEAK_SIZE } from "../src/maps/frostpeak";
import { HARBOR, HARBOR_SIZE } from "../src/maps/harbor";
import { beaconMapProblems, beaconSpots, spotWays, unfairness } from "../src/sim/beacon/map";
import { botGrid, roomFor } from "../src/sim/bot-nav";
import { ITEMS } from "../src/sim/content";
import { basesOf, ctfMapProblems } from "../src/sim/ctf/map";
import { wayTo } from "../src/sim/ctf/ways";
import { GameMap } from "../src/sim/game-map";
import type { ItemId } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import { regionProblems, regionsOf } from "../src/sim/map-regions";
import { FLOOR, PROP_INFO, SOLID, TILE_FLAG, WALL, type MapDef } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";

interface BiomeSpec {
  readonly def: MapDef;
  readonly id: string;
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly expectedModes: readonly string[];
  readonly requiredFloors: readonly number[];
  readonly requiredWalls: readonly number[];
  readonly seed: number;
}

const BIOME_MAPS: readonly BiomeSpec[] = [
  {
    def: HARBOR,
    id: "harbor",
    name: "Night Harbor",
    w: HARBOR_SIZE.w,
    h: HARBOR_SIZE.h,
    expectedModes: [...FIGHT_MODES, ...CTF_MODES, ...BEACON_MODES, ...NIGHT_MODES],
    requiredFloors: [FLOOR.asphalt, FLOOR.concrete, FLOOR.planks, FLOOR.metal],
    requiredWalls: [WALL.metal, WALL.concrete, WALL.crate, WALL.sandbag],
    seed: 0x4a1b01,
  },
  {
    def: FROSTPEAK,
    id: "frostpeak",
    name: "Frostpeak",
    w: FROSTPEAK_SIZE.w,
    h: FROSTPEAK_SIZE.h,
    expectedModes: [...FIGHT_MODES, ...CTF_MODES, ...BEACON_MODES],
    requiredFloors: [FLOOR.gravel, FLOOR.stone, FLOOR.concrete, FLOOR.planks, FLOOR.earth],
    requiredWalls: [WALL.rock, WALL.concrete, WALL.crate, WALL.sandbag],
    seed: 0xf40571,
  },
];

const PRIMARIES: readonly ItemId[] = ["ak47", "m4a4", "famas", "mp9", "carbine"];

function assertFinite(v: unknown, path: string, bad: string[]): void {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) bad.push(path);
  } else if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) assertFinite(v[i], `${path}[${i}]`, bad);
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) assertFinite(x, `${path}.${k}`, bad);
  }
}

describe("showcase biome maps (Night Harbor & Frostpeak)", () => {
  for (const spec of BIOME_MAPS) {
    describe(spec.name, () => {
      const data = parseMap(spec.def);
      const map = new GameMap(data);
      const grid = botGrid(map);

      test("is registered in MAPS with expected id, name, dimensions, and modes", () => {
        expect(MAPS).toContain(spec.def);
        expect(mapById(spec.id)).toBe(spec.def);
        expect(spec.def.name).toBe(spec.name);
        expect(data.w).toBe(spec.w);
        expect(data.h).toBe(spec.h);
        expect(spec.def.modes).toEqual([...spec.expectedModes]);
        for (const mode of spec.expectedModes) expect(mapSuits(spec.def, mode)).toBe(true);
      });

      test("has a closed solid border and zero sealed walkable pockets", () => {
        for (let x = 0; x < data.w; x++) {
          expect(map.isSolid(x, 0)).toBe(true);
          expect(map.isSolid(x, data.h - 1)).toBe(true);
        }
        for (let y = 0; y < data.h; y++) {
          expect(map.isSolid(0, y)).toBe(true);
          expect(map.isSolid(data.w - 1, y)).toBe(true);
        }
        const start = data.spawns.find((s) => s.team === 0)!;
        const seen = new Uint8Array(data.w * data.h);
        const sx = Math.floor(start.x);
        const sy = Math.floor(start.y);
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
        const sealed: string[] = [];
        for (let y = 0; y < data.h; y++) {
          for (let x = 0; x < data.w; x++) {
            if (map.isWalkable(x, y) && !seen[y * data.w + x]) sealed.push(`${x},${y}`);
          }
        }
        expect(sealed).toEqual([]);

        // Non-door walkable tiles should not be pinched to a 1-tile squeeze between opposing solids.
        const doorTiles = new Set(data.entities.filter((e) => e.kind === "door").map((e) => `${Math.floor(e.x)},${Math.floor(e.y)}`));
        const pinched: string[] = [];
        for (let y = 1; y < data.h - 1; y++) {
          for (let x = 1; x < data.w - 1; x++) {
            if (!map.isWalkable(x, y) || doorTiles.has(`${x},${y}`)) continue;
            const ew = map.isSolid(x - 1, y) && map.isSolid(x + 1, y);
            const ns = map.isSolid(x, y - 1) && map.isSolid(x, y + 1);
            if (ew || ns) pinched.push(`${x},${y}`);
          }
        }
        expect(pinched).toEqual([]);
      });

      test("has balanced, unblocked spawns for both teams with connected walkable paths between them", () => {
        const teamA = data.spawns.filter((s) => s.team === 0);
        const teamB = data.spawns.filter((s) => s.team === 1);
        expect(teamA.length).toBeGreaterThanOrEqual(6);
        expect(teamB.length).toBe(teamA.length);
        for (const s of [...teamA, ...teamB]) {
          expect({ at: `${s.x},${s.y}`, walkable: map.isWalkable(Math.floor(s.x), Math.floor(s.y)), room: roomFor(map, s.x, s.y) }).toEqual({
            at: `${s.x},${s.y}`,
            walkable: true,
            room: true,
          });
        }
        for (const a of teamA) {
          for (const b of teamB) {
            const path = findPath(grid, Math.floor(a.x), Math.floor(a.y), Math.floor(b.x), Math.floor(b.y), 20000);
            expect(path).not.toBeNull();
            expect(path!.length).toBeGreaterThan(40);
          }
        }
      });

      test("has valid CTF flag bases, Beacon spots, and callout regions", () => {
        expect(regionProblems(data)).toEqual([]);
        expect(regionsOf(data, "callout").length).toBeGreaterThanOrEqual(10);

        expect(ctfMapProblems(data)).toEqual([]);
        const bases = basesOf(data);
        expect(bases).toHaveLength(2);
        const flagDist = wayTo(map, 0, bases[1]!.x, bases[1]!.y);
        expect(Number.isFinite(flagDist) && flagDist > 40).toBe(true);

        expect(beaconMapProblems(map)).toEqual([]);
        const spots = beaconSpots(data);
        expect(spots.every((s) => s.name !== "")).toBe(true);
        expect(spots.filter((s) => unfairness(map, s.index) <= 8).length).toBeGreaterThanOrEqual(2);
        const ways = spotWays(map);
        const lean = spots.reduce((sum, s) => sum + ways.fromA[s.index]! - ways.fromB[s.index]!, 0) / spots.length;
        expect(Math.abs(lean)).toBeLessThanOrEqual(8);
      });

      test("has biome materials, covered interiors, valid props, lighting, weapon racks, and reachable waypoints", () => {
        const floorSet = new Set(data.floor);
        const wallSet = new Set<number>();
        let coveredCount = 0;
        let lowCoverCount = 0;
        for (let i = 0; i < data.solid.length; i++) {
          if (data.solid[i] !== SOLID.Floor) wallSet.add(data.wall[i]!);
          if (data.solid[i] === SOLID.Low) lowCoverCount++;
          if (data.solid[i] === SOLID.Floor && (data.flags[i]! & TILE_FLAG.Covered) !== 0) coveredCount++;
        }
        for (const f of spec.requiredFloors) expect(floorSet.has(f)).toBe(true);
        for (const w of spec.requiredWalls) expect(wallSet.has(w)).toBe(true);
        expect(coveredCount).toBeGreaterThan(40);
        expect(lowCoverCount).toBeGreaterThan(20);

        // Props stand where their kind requires (roof props on tall roofs, others on open floor).
        for (const p of data.props) {
          const tx = Math.floor(p.x);
          const ty = Math.floor(p.y);
          if (PROP_INFO[p.kind].onRoof) expect(map.solidAt(tx, ty)).toBe(SOLID.Tall);
          else expect({ kind: p.kind, at: `${tx},${ty}`, walkable: map.isWalkable(tx, ty) }).toEqual({ kind: p.kind, at: `${tx},${ty}`, walkable: true });
        }

        // Lighting, switches, doors, and droppable weapon racks.
        expect(data.props.some((p) => p.kind === "floodlight")).toBe(true);
        expect(data.props.filter((p) => p.kind === "lantern" && p.circuit).length).toBeGreaterThanOrEqual(6);
        expect(data.entities.some((e) => e.kind === "switch" && e.params?.def === "fuse-box")).toBe(true);
        expect(data.entities.filter((e) => e.kind === "door").length).toBeGreaterThanOrEqual(4);

        const racks = data.props.filter((p) => p.kind === "rack");
        expect(racks.length).toBeGreaterThanOrEqual(6);
        for (const r of racks) {
          expect(typeof r.weapon).toBe("string");
          expect(ITEMS.find(r.weapon!)?.droppable).toBe(true);
        }

        // Every bot waypoint is walkable and reachable from Team A spawn.
        expect(data.waypoints.length).toBeGreaterThanOrEqual(30);
        const start = data.spawns.find((s) => s.team === 0)!;
        for (const w of data.waypoints) {
          const tx = Math.floor(w.x);
          const ty = Math.floor(w.y);
          expect({ at: `${tx},${ty}`, walkable: grid.isWalkable(tx, ty) }).toEqual({ at: `${tx},${ty}`, walkable: true });
          expect(findPath(grid, Math.floor(start.x), Math.floor(start.y), tx, ty, 20000)).not.toBeNull();
        }
      });

      test("runs a 5v5 TDM bot soak with zero errors, active movement, and combat", () => {
        const sim = new Sim(data, { seed: spec.seed, mode: "tdm", modeOptions: { scoreLimit: 0, timeLimit: 0 } });
        const startPos = new Map<number, { x: number; y: number }>();
        const maxDist = new Map<number, number>();
        for (let i = 0; i < 5; i++) {
          const a = sim.addSoldier({ name: `alpha${i}`, team: 0, isBot: true, primary: PRIMARIES[i]! });
          const b = sim.addSoldier({ name: `bravo${i}`, team: 1, isBot: true, primary: PRIMARIES[(i + 2) % PRIMARIES.length]! });
          startPos.set(a.id, { x: a.x, y: a.y });
          startPos.set(b.id, { x: b.x, y: b.y });
          maxDist.set(a.id, 0);
          maxDist.set(b.id, 0);
        }

        let deaths = 0;
        sim.events.on("death", (e) => {
          if (e.victimKind === "soldier") deaths++;
        });

        const none = new Map();
        const ticks = Math.round(60 / TICK_DT);
        for (let t = 1; t <= ticks; t++) {
          sim.step(none);
          if (t % 16 !== 0) continue;
          for (const s of sim.state.soldiers) {
            if (!s.alive) continue;
            const origin = startPos.get(s.id)!;
            const d = Math.hypot(s.x - origin.x, s.y - origin.y);
            if (d > (maxDist.get(s.id) ?? 0)) maxDist.set(s.id, d);
          }
        }

        const bad: string[] = [];
        assertFinite(sim.state, "state", bad);
        expect(bad).toEqual([]);

        const totalShots = sim.state.soldiers.reduce((n, s) => n + s.shotCount, 0);
        expect(totalShots).toBeGreaterThan(20);
        expect(deaths).toBeGreaterThan(0);

        for (const s of sim.state.soldiers) {
          expect(sim.map.isSolid(Math.floor(s.x), Math.floor(s.y))).toBe(false);
          expect(maxDist.get(s.id)!).toBeGreaterThan(10);
        }
      });
    });
  }
});
