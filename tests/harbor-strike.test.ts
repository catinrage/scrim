/**
 * Harbor Strike (src/maps/harbor-strike.ts): competitive 5v5 Strike map validation,
 * regions, callouts, reachability, switchable floodlights, and Strike bot playability.
 */
import { describe, expect, test } from "bun:test";
import { mapById, mapSuits, STRIKE_MODES } from "../src/maps";
import {
  HARBOR_STRIKE,
  HARBOR_STRIKE_AREAS,
  HARBOR_STRIKE_BUY_ZONES,
  HARBOR_STRIKE_SIDE,
  HARBOR_STRIKE_SITES,
  HARBOR_STRIKE_SIZE,
} from "../src/maps/harbor-strike";
import { validateMapDef } from "../src/maps/validate";
import { botGrid } from "../src/sim/bot-nav";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { inRegion, placeAt, regionsOf, siteNamed } from "../src/sim/map-regions";
import { TILE_FLAG } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { createMatch } from "../src/sim/recipe";
import { buyZoneAt, sideSpawns, siteAt, sitesOf, STRIKE_SIDE, strikeMapProblems } from "../src/sim/strike/map";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_MODE } from "../src/sim/strike/types";
import { TICK_RATE } from "../src/sim/types";

const data = parseMap(HARBOR_STRIKE);
const map = new GameMap(data);
const grid = botGrid(map);

describe("Harbor Strike map validation & structure", () => {
  test("passes map validation and strikeMapProblems with 0 errors", () => {
    expect(mapById("harbor-strike")).toBe(HARBOR_STRIKE);
    expect([data.w, data.h]).toEqual([HARBOR_STRIKE_SIZE.w, HARBOR_STRIKE_SIZE.h]);
    const v = validateMapDef(HARBOR_STRIKE);
    expect(v.errors).toEqual([]);
    expect(v.valid).toBe(true);
    expect(strikeMapProblems(data)).toEqual([]);
  });

  test("suits Strike, Strike Practice, TDM, DM, Elimination, and Sandbox (not Heist)", () => {
    for (const mode of [...STRIKE_MODES, "tdm", "dm", "elimination", "sandbox"]) {
      expect({ mode, suits: mapSuits(HARBOR_STRIKE, mode) }).toEqual({ mode, suits: true });
    }
    expect(mapSuits(HARBOR_STRIKE, "heist")).toBe(false);
  });

  test("has separated A and B sites, valid buy zones containing all spawns, and switchable floodlights", () => {
    expect(sitesOf(data).map((s) => s.name)).toEqual(["A", "B"]);
    const siteA = siteNamed(data, "A")!;
    const siteB = siteNamed(data, "B")!;
    expect(Math.hypot(siteB.x - siteA.x, siteB.y - siteA.y)).toBeGreaterThan(35);

    // Every site holds mostly open floor painted with Bay flag.
    for (const [name, r] of Object.entries(HARBOR_STRIKE_SITES)) {
      let total = 0;
      let open = 0;
      let painted = 0;
      for (let y = r.y0; y < r.y1; y++) {
        for (let x = r.x0; x < r.x1; x++) {
          total++;
          if (grid.isWalkable(x, y)) {
            open++;
            expect((map.flagsAt(x, y) & TILE_FLAG.Bay) !== 0).toBe(true);
            if ((map.flagsAt(x, y) & TILE_FLAG.Paint) !== 0) painted++;
          }
        }
      }
      expect({ name, openShare: open / total >= 0.75, painted: painted > 0 }).toEqual({ name, openShare: true, painted: true });
      expect(siteAt(data, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)?.name).toBe(name);
    }

    // Buy zones contain all spawns and never overlap sites.
    const attackers = sideSpawns(data, STRIKE_SIDE.Attackers);
    const defenders = sideSpawns(data, STRIKE_SIDE.Defenders);
    expect(attackers.length).toBeGreaterThanOrEqual(5);
    expect(defenders.length).toBeGreaterThanOrEqual(5);
    for (const s of attackers) {
      expect(buyZoneAt(data, HARBOR_STRIKE_SIDE.attackers, s.x, s.y)?.group).toBe(HARBOR_STRIKE_SIDE.attackers);
      expect(buyZoneAt(data, HARBOR_STRIKE_SIDE.defenders, s.x, s.y)).toBeNull();
    }
    for (const s of defenders) {
      expect(buyZoneAt(data, HARBOR_STRIKE_SIDE.defenders, s.x, s.y)?.group).toBe(HARBOR_STRIKE_SIDE.defenders);
      expect(buyZoneAt(data, HARBOR_STRIKE_SIDE.attackers, s.x, s.y)).toBeNull();
    }
    for (const s of sitesOf(data)) {
      for (const z of regionsOf(data, "buy-zone")) expect(inRegion(z, s.x, s.y)).toBe(false);
    }

    // Switchable dockyard floodlights + fuse box.
    const floodlights = data.props.filter((p) => p.kind === "floodlight");
    const switches = data.entities.filter((e) => e.kind === "switch");
    expect(floodlights.length).toBeGreaterThanOrEqual(5);
    expect(switches.some((s) => s.params?.def === "fuse-box")).toBe(true);
  });

  test("covers every walkable floor tile with callouts and connects all spawns to both sites", () => {
    const nameless: string[] = [];
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        if (map.isWalkable(x, y) && !placeAt(data, x + 0.5, y + 0.5)) nameless.push(`${x},${y}`);
      }
    }
    expect(nameless).toEqual([]);

    const aMid = { x: (HARBOR_STRIKE_SITES.A.x0 + HARBOR_STRIKE_SITES.A.x1) / 2, y: (HARBOR_STRIKE_SITES.A.y0 + HARBOR_STRIKE_SITES.A.y1) / 2 };
    const bMid = { x: (HARBOR_STRIKE_SITES.B.x0 + HARBOR_STRIKE_SITES.B.x1) / 2, y: (HARBOR_STRIKE_SITES.B.y0 + HARBOR_STRIKE_SITES.B.y1) / 2 };
    for (const sp of data.spawns) {
      expect(findPath(grid, Math.floor(sp.x), Math.floor(sp.y), Math.floor(aMid.x), Math.floor(aMid.y))?.length).toBeGreaterThan(0);
      expect(findPath(grid, Math.floor(sp.x), Math.floor(sp.y), Math.floor(bMid.x), Math.floor(bMid.y))?.length).toBeGreaterThan(0);
    }
    expect(placeAt(data, aMid.x, aMid.y)?.name).toContain("Site A");
    expect(placeAt(data, bMid.x, bMid.y)?.name).toContain("Site B");
    expect(Object.keys(HARBOR_STRIKE_AREAS).length).toBeGreaterThan(10);
    expect(Object.keys(HARBOR_STRIKE_BUY_ZONES)).toEqual(["attackers", "defenders"]);
  });

  test("plays 5v5 Strike bot rounds cleanly with plants and retakes", () => {
    const plantedSites = new Set<string>();
    let totalScore = 0;
    for (const seed of [0x20261206, 0x20261207, 0x20261208, 0x20261209]) {
      const { sim } = createMatch({
        map: HARBOR_STRIKE,
        mode: STRIKE_MODE,
        bots: [5, 5],
        seed,
        options: { modeOptions: { freeze: 1, roundTime: 45, bombTime: 20, end: 1 } },
      });
      sim.events.on("bomb", (e) => {
        if (e.what === "planted" && e.note) plantedSites.add(e.note);
      });
      for (let i = 0; i < TICK_RATE * 70; i++) {
        sim.step(new Map());
      }
      const st = strikeOf(sim.state);
      expect(st).not.toBeNull();
      for (const s of sim.state.soldiers) {
        expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
        expect(s.x).toBeGreaterThan(0);
        expect(s.x).toBeLessThan(data.w);
        expect(s.y).toBeGreaterThan(0);
        expect(s.y).toBeLessThan(data.h);
      }
      totalScore += (sim.state.teams[0]?.score ?? 0) + (sim.state.teams[1]?.score ?? 0);
    }
    expect(totalScore).toBeGreaterThan(0);
    expect(plantedSites.size).toBeGreaterThanOrEqual(1);
  });
});
