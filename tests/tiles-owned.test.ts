/**
 * Owned tiles (sim/damage/owned-tiles.ts): a tile raised by an owner is the map's tile for everything that reads the
 * grid, takes blows through the tile health there is and breaks by itself, is never raised through what stands
 * there, and is put back exactly — its layers and the state's own record of it — when its owner lets go, or goes.
 * Proved with a test's own owner, a kind that only counts down (a timed effect's: the hedge to come).
 */
import { describe, expect, test } from "bun:test";
import { LevelTextures } from "../src/render/level-textures";
import { botGrid } from "../src/sim/bot-nav";
import { lowerTile, ownedAt, ownerOf, raiseRefusal, raiseTile, releaseTile, releaseTiles, setOwnedHp, tilesOf } from "../src/sim/damage/owned-tiles";
import { changeTile, damageTile, tileHp } from "../src/sim/damage/tiles";
import type { DamageInfo } from "../src/sim/damage/types";
import { clearLine } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { SOLID, TILE_FLAG, WALL } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { Sim } from "../src/sim/sim";
import { EYE_HEIGHT, TICK_DT } from "../src/sim/types";
import { PHASE, type Entity, type EntityKindDef } from "../src/sim/world/entity";
import { BUILD_MAP, BUILD_YARD, buildSim, builder, putUp } from "./build-fixtures";
import { heardAt } from "./bot-fixtures";
import { fakeGl } from "./fake-gl";
import { addAt, of, runTicks } from "./sim-fixtures";
import { withTestKind } from "./test-kinds";

/** A timed effect that owns tiles: it only counts down, and is gone at 0. What it is told of its tiles it writes down. */
interface Timed extends Entity {
  left: number;
  spare: boolean;
  told: string[];
}
const TIMED: EntityKindDef<Timed> = withTestKind<Timed>({
  id: "test-timed-owner",
  phase: PHASE.Static,
  layers: 0,
  extent: () => 0,
  interpolate: false,
  roundScoped: true,
  step(ctx, e) {
    e.left -= TICK_DT;
    if (e.left <= 0) ctx.world.remove(e, "expired");
  },
  tiles: {
    counts: (_ctx, e) => !e.spare,
    struck: (_ctx, e, tx, ty, _info, dealt, left) => void e.told.push(`${tx},${ty}:${dealt}:${left}`),
  },
});

const owner = (sim: Sim, left = 60): Timed => sim.world.spawn(TIMED, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, left, spare: false, told: [] });
const blow = (damage: number, type = "explosive"): DamageInfo => ({ attackerId: -1, source: "world", damage, angle: 0, x: 0, y: 0, z: 1, type, penetration: 1, byId: -1, fromAbove: false });
const SPEC = { height: 0.95, wall: "sandbag", hp: 100, profile: "structure" } as const;
const f = Math.fround;
/** The `tile` events `act` emits (outside a tick an event goes to its listeners at once). */
function tileEvents(sim: Sim, act: () => void): { tx: number; ty: number; hp: number; broke: boolean; solid: number; height: number; wall: number; flags: number }[] {
  const out: ReturnType<typeof tileEvents> = [];
  const off = sim.events.on("tile", (e) => void out.push({ ...e }));
  act();
  off();
  return out;
}
/** The tile as the map has it. */
const tile = (sim: Sim, tx: number, ty: number) => ({ solid: sim.map.solidAt(tx, ty), height: sim.map.heightAt(tx, ty), wall: sim.map.wallAt(tx, ty), flags: sim.map.flagsAt(tx, ty) });
/** Everything a tile change can move: the map's layers, and what the state keeps. */
const world = (sim: Sim) => JSON.stringify({ layers: [...sim.map.tiles.solid, ...sim.map.tiles.height, ...sim.map.tiles.wall, ...sim.map.tiles.flags], tiles: sim.state.tiles, owned: sim.state.owned });

describe("an owned tile", () => {
  test("raised, it is a tile of the map for everything that reads the grid; let go, the map and the state are what they were", () => {
    const sim = buildSim();
    const o = owner(sim);
    const before = world(sim);
    const said = tileEvents(sim, () => expect(raiseTile(sim, o.id, 14, 12, SPEC)).toBeNull());
    expect(tile(sim, 14, 12)).toEqual({ solid: SOLID.Low, height: f(0.95), wall: WALL.sandbag, flags: 0 });
    expect(said).toMatchObject([{ tx: 14, ty: 12, hp: 100, broke: false, solid: SOLID.Low, wall: WALL.sandbag }]);
    expect(ownerOf(sim, 14, 12)).toBe(o.id);
    expect(tileHp(sim, 14, 12)).toBe(100);
    expect(sim.state.owned).toEqual([{ i: sim.map.index(14, 12), owner: o.id, was: null, profile: "structure" }]);
    // Bodies, lines and paths read the grid: nothing else was told.
    expect(sim.map.isWalkable(14, 12)).toBe(false);
    expect(botGrid(sim.map).isWalkable(14, 12)).toBe(false);
    expect(clearLine(sim.map, 14.5, 10.5, EYE_HEIGHT, 14.5, 14.5, EYE_HEIGHT)).toBe(true);
    expect(clearLine(sim.map, 14.5, 10.5, 0.5, 14.5, 14.5, 0.5)).toBe(false);
    // Raised again by its owner — higher: a wall now —, with no question asked.
    expect(raiseTile(sim, o.id, 14, 12, { ...SPEC, height: 2.2, wall: "concrete" })).toBeNull();
    expect(tile(sim, 14, 12)).toMatchObject({ solid: SOLID.Wall, height: f(2.2), wall: WALL.concrete });
    expect(clearLine(sim.map, 14.5, 10.5, EYE_HEIGHT, 14.5, 14.5, EYE_HEIGHT)).toBe(false);
    expect(sim.state.owned).toHaveLength(1);
    // Let go: to the bit what it was.
    expect(releaseTile(sim, 14, 12)).toBe(true);
    expect(world(sim)).toBe(before);
    expect(ownerOf(sim, 14, 12)).toBe(-1);
    expect(releaseTile(sim, 14, 12)).toBe(false);
  });

  test("over a tile the state had already changed, it puts that change back, not the parsed map", () => {
    const sim = buildSim();
    const o = owner(sim);
    // A roof put over the tile by something else (a tent's): a change the state keeps.
    const roofed = { hp: 0, solid: SOLID.Floor, height: 0, wall: sim.map.wallAt(20, 12), flags: TILE_FLAG.Covered };
    changeTile(sim, 20, 12, roofed);
    const before = world(sim);
    raiseTile(sim, o.id, 20, 12, SPEC);
    expect(tile(sim, 20, 12)).toMatchObject({ solid: SOLID.Low, flags: TILE_FLAG.Covered });
    expect(ownedAt(sim, sim.map.index(20, 12))!.was).toEqual(roofed);
    releaseTiles(sim, o.id);
    expect(world(sim)).toBe(before);
  });

  test("it is never raised through what stands there, on a solid, or on another's tile", () => {
    const sim = buildSim();
    const a = owner(sim);
    const b = owner(sim);
    const s = addAt(sim, 10.5, 10.5, { team: 0 });
    // A living body, wherever its circle reaches into the tile; not one beside it.
    expect(raiseRefusal(sim, a.id, 10, 10)).toBe("taken");
    expect(raiseRefusal(sim, a.id, 12, 10)).toBeNull();
    s.x = 11.2;
    expect(raiseRefusal(sim, a.id, 10, 10)).toBe("taken");
    s.x = 11.35;
    expect(raiseRefusal(sim, a.id, 10, 10)).toBeNull();
    s.alive = false;
    s.x = 10.5;
    expect(raiseRefusal(sim, a.id, 10, 10)).toBeNull();
    // The map's own solids, off the map, a prop (the yard's barrel), an object building's box.
    expect(raiseRefusal(sim, a.id, 24, 5)).toBe("solid");
    expect(raiseRefusal(sim, a.id, -1, 5)).toBe("off");
    expect(raiseRefusal(sim, a.id, 30, 14)).toBe("taken");
    const kit = builder(sim, 4.5, 22.5);
    putUp(sim, "supply-depot", kit, 16, 20.5);
    expect(raiseRefusal(sim, a.id, 15, 20)).toBe("taken");
    expect(raiseRefusal(sim, a.id, 16, 20)).toBe("taken");
    expect(raiseRefusal(sim, a.id, 18, 20)).toBeNull();
    // Another owner's tile; its own, raised again.
    expect(raiseTile(sim, a.id, 12, 10, SPEC)).toBeNull();
    expect(raiseRefusal(sim, b.id, 12, 10)).toBe("owned");
    expect(raiseTile(sim, b.id, 12, 10, SPEC)).toBe("owned");
    expect(ownerOf(sim, 12, 10)).toBe(a.id);
    expect(raiseRefusal(sim, a.id, 12, 10)).toBeNull();
    // Refused, nothing changed.
    const before = world(sim);
    expect(raiseTile(sim, a.id, 24, 5, SPEC)).toBe("solid");
    expect(raiseTile(sim, a.id, 30, 14, SPEC)).toBe("taken");
    expect(world(sim)).toBe(before);
  });

  test("a door's tile is never raised, open or shut", () => {
    const map = parseMap({ ...BUILD_YARD, id: "test-owned-door", entities: [{ kind: "door", x: 24.5, y: 11.5, angle: 0, params: { open: true } }] });
    const sim = new Sim(map, { seed: 5 });
    const o = owner(sim);
    expect(sim.map.isSolid(24, 11)).toBe(false);
    expect(raiseRefusal(sim, o.id, 24, 11)).toBe("taken");
  });

  test("it takes blows through the tile's health and its armour, and breaks by itself: what it was again, its owner told", () => {
    const sim = buildSim();
    const o = owner(sim);
    const before = world(sim);
    raiseTile(sim, o.id, 14, 12, SPEC);
    const version = sim.map.version;
    // The structures' armour: a round chips (× 0.12), a blast wrecks (× 1.6).
    const hurt = tileEvents(sim, () => expect(damageTile(sim, 14, 12, blow(100, "bullet"))).toBe(12));
    expect(tileHp(sim, 14, 12)).toBe(88);
    expect(hurt).toMatchObject([{ tx: 14, ty: 12, hp: 88, broke: false }]);
    // Its hit points alone moved: the map is as it was, and nothing built from it is built again.
    expect(sim.map.version).toBe(version);
    expect(damageTile(sim, 14, 12, blow(40))).toBe(64);
    expect(tileHp(sim, 14, 12)).toBe(24);
    const end = tileEvents(sim, () => expect(damageTile(sim, 14, 12, blow(40))).toBe(24));
    expect(end).toMatchObject([{ tx: 14, ty: 12, hp: 0, broke: true, solid: SOLID.Floor, height: 0 }]);
    expect(o.told).toEqual(["14,12:12:88", "14,12:64:24", "14,12:24:0"]);
    expect(world(sim)).toBe(before);
    expect(tileHp(sim, 14, 12)).toBe(0);
    expect(damageTile(sim, 14, 12, blow(40))).toBe(0);
  });

  test("its owner's kind says which blows count; a tile with no hit points cannot be broken", () => {
    const sim = buildSim();
    const o = owner(sim);
    raiseTile(sim, o.id, 14, 12, SPEC);
    o.spare = true;
    expect(damageTile(sim, 14, 12, blow(500))).toBe(0);
    expect(tileHp(sim, 14, 12)).toBe(100);
    expect(o.told).toEqual(["14,12:0:100"]);
    raiseTile(sim, o.id, 16, 12, { ...SPEC, hp: 0 });
    o.spare = false;
    expect(damageTile(sim, 16, 12, blow(500))).toBe(0);
    expect(sim.map.isSolid(16, 12)).toBe(true);
    // Hit points given quietly (an owner's own health, mirrored): no event, the same tile.
    expect(tileEvents(sim, () => setOwnedHp(sim, 16, 12, 70))).toHaveLength(0);
    expect(tileHp(sim, 16, 12)).toBe(70);
  });

  test("lowered, it stays its owner's and is asked again before it rises through a body", () => {
    const sim = buildSim();
    const a = owner(sim);
    const b = owner(sim);
    raiseTile(sim, a.id, 14, 12, { ...SPEC, height: 2.2, wall: "metal" });
    expect(lowerTile(sim, 14, 12)).toBe(true);
    expect(tile(sim, 14, 12)).toMatchObject({ solid: SOLID.Floor, height: 0 });
    expect(ownerOf(sim, 14, 12)).toBe(a.id);
    expect(raiseRefusal(sim, b.id, 14, 12)).toBe("owned");
    const s = addAt(sim, 14.5, 12.5, { team: 0 });
    expect(raiseTile(sim, a.id, 14, 12, { ...SPEC, height: 2.2, wall: "metal" })).toBe("taken");
    expect(sim.map.isSolid(14, 12)).toBe(false);
    s.y = 14.5;
    expect(raiseTile(sim, a.id, 14, 12, { ...SPEC, height: 2.2, wall: "metal" })).toBeNull();
    expect(tile(sim, 14, 12)).toMatchObject({ solid: SOLID.Wall, wall: WALL.metal });
    expect(lowerTile(sim, 20, 20)).toBe(false);
  });

  test("an owner that leaves the world: its tiles are the map's again as that tick ends", () => {
    const sim = buildSim();
    const before = world(sim);
    const o = owner(sim, 0.5);
    for (const tx of [14, 15, 16]) raiseTile(sim, o.id, tx, 12, SPEC);
    expect(tilesOf(sim, o.id).map((t) => t.i)).toEqual([14, 15, 16].map((tx) => sim.map.index(tx, 12)));
    runTicks(sim, Math.round(0.5 / TICK_DT) - 1);
    expect(sim.map.isSolid(15, 12)).toBe(true);
    const log = runTicks(sim, 2);
    expect(sim.world.get(o.id)).toBeUndefined();
    expect(of(log, "tile").map((t) => [t.tx, t.broke])).toEqual([[14, false], [15, false], [16, false]]);
    expect(world(sim)).toBe(before);
  });

  test("a snapshot carries who owns what; a restart forgets it and the map is whole", () => {
    const sim = buildSim();
    const before = world(sim);
    const o = owner(sim);
    raiseTile(sim, o.id, 14, 12, SPEC);
    damageTile(sim, 14, 12, blow(10));
    const twin = buildSim();
    twin.loadState(sim.snapshot());
    expect(twin.stateHash()).toBe(sim.stateHash());
    expect(tile(twin, 14, 12)).toEqual(tile(sim, 14, 12));
    expect(tileHp(twin, 14, 12)).toBe(84);
    expect(releaseTiles(twin, o.id)).toBe(1);
    expect(world(twin)).toBe(before);
    sim.reset();
    expect(world(sim)).toBe(before);
  });
});

describe("what follows a tile as it is raised and lowered", () => {
  test("a path planned afresh goes round a line of raised tiles, and through where it stood once it is gone", () => {
    const sim = buildSim();
    const o = owner(sim);
    const grid = botGrid(sim.map);
    const straight = findPath(grid, 10, 12, 20, 12)!;
    expect(straight.every((p) => p.y === 12.5)).toBe(true);
    for (let ty = 9; ty <= 15; ty++) raiseTile(sim, o.id, 15, ty, SPEC);
    const round = findPath(grid, 10, 12, 20, 12)!;
    expect(round.some((p) => p.y < 9 || p.y > 16)).toBe(true);
    expect(round.every((p) => sim.map.isWalkable(Math.floor(p.x), Math.floor(p.y)))).toBe(true);
    releaseTiles(sim, o.id);
    expect(findPath(grid, 10, 12, 20, 12)).toEqual(straight);
  });

  test("a bot on its way plans again when a line of tiles goes up across it, and gets there round it", () => {
    const sim = buildSim();
    const o = owner(sim);
    const b = addAt(sim, 6.5, 13.5, { team: 1, isBot: true, primary: "carbine" });
    heardAt(sim, b, 20.5, 13.5);
    runTicks(sim, Math.round(0.6 / TICK_DT));
    const before = b.bot!.path.map((p) => `${p.x},${p.y}`).join(" ");
    expect(before.length).toBeGreaterThan(0);
    // Up they go, right across the straight line it is walking: seven tiles of low cover.
    for (let ty = 10; ty <= 16; ty++) expect(raiseTile(sim, o.id, 14, ty, SPEC)).toBeNull();
    let took = 0;
    let stall = 0;
    let longest = 0;
    let last = { x: b.x, y: b.y };
    while (took < 10 / TICK_DT && Math.hypot(b.x - 20.5, b.y - 13.5) >= 1) {
      runTicks(sim, 1);
      took++;
      stall = Math.hypot(b.x - last.x, b.y - last.y) < 0.01 ? stall + 1 : 0;
      longest = Math.max(longest, stall);
      last = { x: b.x, y: b.y };
    }
    expect(took * TICK_DT).toBeLessThan(6);
    // It saw the way was shut before it walked into it: it never stood pushing against the bags.
    expect(longest * TICK_DT).toBeLessThan(0.3);
    expect(b.bot!.path.map((p) => `${p.x},${p.y}`).join(" ")).not.toBe(before);
  });

  test("the level's textures: a tile's texel as it rises; the distance field only when its solid class moves; nothing for its hit points", () => {
    const sim = buildSim();
    const o = owner(sim);
    const fake = fakeGl();
    const textures = new LevelTextures(fake.gl, sim.map.tiles);
    textures.sync(fake.gl);
    sim.events.on("tile", (e) => textures.markTile(e.tx, e.ty));
    const uploads = (act: () => void): number[][] => {
      fake.calls.length = 0;
      act();
      textures.sync(fake.gl);
      return fake.named("texSubImage2D").map((c) => [c.args[2], c.args[3], c.args[4], c.args[5]] as number[]);
    };
    // Up from the floor: its texel, and the distances round it (5 × 5 tiles at 8 texels a tile).
    expect(uploads(() => raiseTile(sim, o.id, 14, 12, { ...SPEC, height: 0.1 }))).toEqual([[14, 12, 1, 1], [12 * 8, 10 * 8, 40, 40]]);
    // A course higher, still low cover: its one texel.
    expect(uploads(() => raiseTile(sim, o.id, 14, 12, { ...SPEC, height: 0.5 }))).toEqual([[14, 12, 1, 1]]);
    // Past low cover it is a wall: sun and occlusion measure from it anew.
    expect(uploads(() => raiseTile(sim, o.id, 14, 12, { ...SPEC, height: 1.4 }))).toEqual([[14, 12, 1, 1], [12 * 8, 10 * 8, 40, 40]]);
    // Hurt: nothing to send.
    expect(uploads(() => damageTile(sim, 14, 12, blow(10)))).toEqual([]);
    expect(uploads(() => setOwnedHp(sim, 14, 12, 50))).toEqual([]);
    // Gone: both again, and the textures are the map's as built from scratch.
    expect(uploads(() => releaseTile(sim, 14, 12))).toEqual([[14, 12, 1, 1], [12 * 8, 10 * 8, 40, 40]]);
    const fresh = new LevelTextures(fakeGl().gl, BUILD_MAP);
    const kept = (t: LevelTextures) => t as unknown as { tileData: Uint8Array; distData: Uint8Array };
    expect(kept(textures).tileData).toEqual(kept(fresh).tileData);
    expect(kept(textures).distData).toEqual(kept(fresh).distData);
  });
});
