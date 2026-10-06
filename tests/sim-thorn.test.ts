/**
 * An area that raises the ground (sim/areas/raise.ts: `AreaDef.raises`) through the Thornseed's hedge
 * (content/arcana/nature.ts): a timed owner of tiles — its ring raised step by step and restored exactly, a tile
 * with something on it left out, fire burning the lot away early, and bodies, paths, sight and rounds following the
 * tiles with no rule of their own.
 */
import { describe, expect, test } from "bun:test";
import { AREA, startArea } from "../src/sim/areas/area";
import { ringTiles, stepsWanted } from "../src/sim/areas/raise";
import type { AreaEntity } from "../src/sim/areas/types";
import { botGrid } from "../src/sim/bot-nav";
import { BUTTON } from "../src/sim/command";
import { AREAS, ITEMS, PROFILES } from "../src/sim/content";
import { THORN_HEDGE, THORN_LIFE, THORNSEED, THORNSEED_PROJECTILE } from "../src/sim/content/arcana/nature";
import { raiseTile, tilesOf } from "../src/sim/damage/owned-tiles";
import { changeTile, damageTile } from "../src/sim/damage/tiles";
import { lineOfSight } from "../src/sim/los";
import { SOLID, TILE_FLAG, WALL } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { canSee, canSeePoint } from "../src/sim/perception";
import type { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";

const HEDGE = THORN_HEDGE.id;
const R = THORN_HEDGE.raises;
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const sim0 = (rules: Parameters<typeof rangeSim>[0] = {}): Sim => rangeSim({ ...rules, rules: { spawnProtection: 0, botsAi: false, ...rules.rules } });

/** The twelve tiles of a ring round the middle of tile (cx, cy), as [tx, ty], sorted. */
const ringAt = (cx: number, cy: number): [number, number][] =>
  [
    [-2, -1], [-2, 0], [-2, 1], [2, -1], [2, 0], [2, 1], [-1, -2], [0, -2], [1, -2], [-1, 2], [0, 2], [1, 2],
  ]
    .map(([dx, dy]) => [cx + dx!, cy + dy!] as [number, number])
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);

/** A hedge started at the middle of tile (cx, 4) by soldier `owner` (-1: nobody). */
const grow = (sim: Sim, cx = 20, owner = -1): AreaEntity => startArea(sim, HEDGE, { x: cx + 0.5, y: 4.5, owner, team: owner < 0 ? -1 : 0, item: THORNSEED.id, source: -1 });

/** What the map and the state say of every tile: enough to tell that nothing is left changed. */
const picture = (sim: Sim): string => JSON.stringify([sim.state.tiles, sim.state.owned, [...sim.map.data.solid], [...sim.map.data.height], [...sim.map.data.wall], [...sim.map.data.flags]]);

/** The tiles the hedge `a` owns now, as [tx, ty], sorted. */
const owned = (sim: Sim, a: AreaEntity): [number, number][] => tilesOf(sim, a.id).map((o) => [o.i % sim.map.w, Math.floor(o.i / sim.map.w)] as [number, number]);

describe("the Thornseed", () => {
  test("its definition: a grenade whose seed splits where it first lands; the hedge an area that raises a ring of low cover for 15 s", () => {
    expect(THORNSEED).toMatchObject({ category: "grenade", fire: { kind: "throw", projectile: "thornseed" } });
    expect(THORNSEED_PROJECTILE).toMatchObject({ trigger: "impact", fuse: -1, payload: { kind: "area", area: HEDGE } });
    expect(AREAS.get(HEDGE)).toMatchObject({ duration: 15, swell: 1.2, fade: 1.5, max: 3, raises: { inner: 1.6, outer: 2.6, height: 0.95, wall: "hedge", hp: 220, profile: "thicket", steps: 5, burn: 0.8 } });
    expect(PROFILES.get("thicket").scale).toMatchObject({ bullet: 0.3, pellet: 0.3, explosive: 1.5 });
    expect(THORN_LIFE).toBe(15);
    expect(ITEMS.get(THORNSEED.id)).toBe(THORNSEED);
  });

  test("thrown, it lands and the hedge is there: the thrower's, round where the seed split", () => {
    const sim = sim0();
    const s = addAt(sim, 10.5, 4.5);
    arm(sim, s, THORNSEED.id);
    s.drawTimer = 0;
    const log = runTicks(sim, ticks(3), (i) => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 9, buttons: i < 12 ? BUTTON.Fire : 0 })]]));
    const [area] = of(log, "area");
    expect(area).toMatchObject({ def: HEDGE, item: THORNSEED.id, owner: s.id });
    expect(Math.abs(area!.x - 19.5)).toBeLessThan(1.5);
    const a = sim.world.all(AREA).find((o) => o.def === HEDGE)!;
    expect(tilesOf(sim, a.id).length).toBeGreaterThanOrEqual(10);
    // Nothing of it under its thrower, 9 m back.
    expect(sim.map.isSolid(10, 4)).toBe(false);
  });
});

describe("an area that raises tiles", () => {
  test("the ring: the tiles 1.6 to 2.6 m from its origin, in order round it from its east side", () => {
    const sim = sim0();
    const a = grow(sim);
    const ring = ringTiles(sim, a, R).map((i) => [i % sim.map.w, Math.floor(i / sim.map.w)]);
    expect(ring).toHaveLength(12);
    expect([...ring].sort((p, q) => p[1]! - q[1]! || p[0]! - q[0]!)).toEqual(ringAt(20, 4));
    // Round it by angle from −π (its west side, just south of west in screen terms) … each next to the last.
    for (let k = 1; k < ring.length; k++) expect(Math.hypot(ring[k]![0]! - ring[k - 1]![0]!, ring[k]![1]! - ring[k - 1]![1]!)).toBeLessThan(1.5);
    // Off the middle of a tile the ring shifts with it.
    const off = startArea(sim, HEDGE, { x: 30.95, y: 4.05, owner: -1, team: -1, item: "world", source: -1 });
    for (const i of ringTiles(sim, off, R)) {
      const d = Math.hypot((i % sim.map.w) + 0.5 - 30.95, Math.floor(i / sim.map.w) + 0.5 - 4.05);
      expect(d >= R.inner && d <= R.outer).toBe(true);
    }
  });

  test("it grows: tile after tile, in steps, to 0.95 m of hedge — low solids, each the area's own with its hit points", () => {
    const sim = sim0();
    const before = picture(sim);
    const a = grow(sim);
    expect(picture(sim)).toBe(before);
    const log = runTicks(sim, ticks(0.3));
    // A moment in: the first of them are up a step or two, the last not yet.
    const early = owned(sim, a);
    expect(early.length).toBeGreaterThan(0);
    expect(early.length).toBeLessThan(12);
    const heights = () => ringAt(20, 4).map(([tx, ty]) => sim.map.heightAt(tx, ty));
    expect(Math.max(...heights())).toBeLessThan(R.height);
    expect(Math.min(...heights())).toBe(0);
    const up = runTicks(sim, ticks(1.0));
    expect(owned(sim, a)).toEqual(ringAt(20, 4));
    for (const [tx, ty] of ringAt(20, 4)) {
      expect(sim.map.heightAt(tx, ty)).toBeCloseTo(R.height, 6);
      expect(sim.map.solidAt(tx, ty)).toBe(SOLID.Low);
      expect(sim.map.wallAt(tx, ty)).toBe(WALL.hedge);
      expect(sim.map.isSolid(tx, ty)).toBe(true);
    }
    expect(sim.state.tiles.filter((c) => c.hp === R.hp)).toHaveLength(12);
    // Inside the ring and outside it the ground is as it was.
    expect([sim.map.isSolid(20, 4), sim.map.isSolid(21, 5), sim.map.isSolid(23, 4), sim.map.isSolid(22, 6)]).toEqual([false, false, false, false]);
    // Each tile came up in five steps: sixty changes said, never more than a tile's whole height at once.
    const changes = [...of(log, "tile"), ...of(up, "tile")];
    expect(changes).toHaveLength(12 * R.steps);
    // And then it stands: nothing changes while it does.
    expect(of(runTicks(sim, ticks(5)), "tile")).toEqual([]);
  });

  test("it withers the same way over its last second and a half, and when it is gone every tile is exactly what it was", () => {
    const sim = sim0();
    // One of the ring's tiles was changed before the hedge came (strewn with rubble): that is what must come back.
    changeTile(sim, 22, 4, { hp: 0, solid: SOLID.Floor, height: 0, wall: sim.map.wallAt(22, 4), flags: sim.map.flagsAt(22, 4) | TILE_FLAG.Rubble });
    const before = picture(sim);
    const a = grow(sim);
    runTicks(sim, ticks(THORN_LIFE - THORN_HEDGE.fade - 0.1));
    expect(owned(sim, a)).toHaveLength(12);
    expect(sim.state.tiles).toHaveLength(12);
    // Sinking: lower now, some of them gone.
    runTicks(sim, ticks(1.0));
    const sinking = owned(sim, a);
    expect(sinking.length).toBeLessThan(12);
    expect(sinking.length).toBeGreaterThan(0);
    const log = runTicks(sim, ticks(0.8));
    expect(sim.world.all(AREA)).toEqual([]);
    expect(of(log, "areaEnd")).toEqual([expect.objectContaining({ def: HEDGE, reason: "expired" })]);
    expect(picture(sim)).toBe(before);
    expect(sim.state.owned).toEqual([]);
    expect(sim.state.tiles).toEqual([expect.objectContaining({ i: sim.map.index(22, 4), flags: expect.any(Number), height: 0 })]);
  });

  test("never through what is there: a wall, another owner's tile, a body — that tile is left out; a body that steps off while it grows lets it up", () => {
    const sim = sim0();
    // Somebody stands on the ring's east tile; another's tile is its north one; the range's own wall would be in a ring further north.
    const s = addAt(sim, 22.5, 4.5, { team: 1 });
    const other = grow(sim, 40);
    expect(raiseTile(sim, other.id, 20, 2, { height: 0.5, wall: "crate", hp: 10 })).toBeNull();
    const a = grow(sim);
    runTicks(sim, ticks(THORN_HEDGE.swell + 0.2));
    const mine = owned(sim, a);
    expect(mine).toHaveLength(10);
    expect(mine).not.toContainEqual([22, 4]);
    expect(mine).not.toContainEqual([20, 2]);
    expect(sim.map.isSolid(22, 4)).toBe(false);
    expect([sim.map.heightAt(20, 2), sim.map.wallAt(20, 2)]).toEqual([0.5, WALL.crate]);
    // The body was not moved, and is not walled in on its own tile.
    expect([s.x, s.y]).toEqual([22.5, 4.5]);
    // Stepping off after the growing: the gap stays.
    s.x = 24.5;
    runTicks(sim, ticks(1));
    expect(sim.map.isSolid(22, 4)).toBe(false);
    // Stepping off while it still grows: it comes up there too.
    const again = sim0();
    const t = addAt(again, 22.5, 4.5, { team: 1 });
    const b = grow(again);
    runTicks(again, ticks(0.5));
    t.x = 24.5;
    runTicks(again, ticks(THORN_HEDGE.swell));
    expect(owned(again, b)).toHaveLength(12);
    // Against the range's north wall (y 0) the ring's tiles in the wall are the wall's still.
    const edge = sim0();
    const wall = picture(edge);
    const c = startArea(edge, HEDGE, { x: 20.5, y: 1.5, owner: -1, team: -1, item: "world", source: -1 });
    runTicks(edge, ticks(2));
    expect(owned(edge, c).every(([, ty]) => ty >= 1)).toBe(true);
    runTicks(edge, ticks(THORN_LIFE));
    expect(picture(edge)).toBe(wall);
  });

  test("fire burns it away fast: something hot on a tile beside it, and in a second and a quarter it is gone, every tile as it was", () => {
    const sim = sim0();
    const before = picture(sim);
    const a = grow(sim);
    runTicks(sim, ticks(2));
    expect(a.strength).toBe(1);
    // A fire well away does nothing.
    startArea(sim, "fire", { x: 30.5, y: 4.5, owner: -1, team: -1, item: "world", source: -1 });
    runTicks(sim, ticks(1));
    expect([a.strength, owned(sim, a).length]).toEqual([1, 12]);
    // One a tile east of its east side.
    startArea(sim, "fire", { x: 24.5, y: 4.5, owner: -1, team: -1, item: "world", source: -1 });
    const log = runTicks(sim, ticks(0.6));
    // It sinks as it burns.
    expect(a.strength).toBeLessThan(0.75);
    expect(sim.map.heightAt(22, 4)).toBeLessThan(R.height);
    const end = runTicks(sim, ticks(1.2));
    expect([...of(log, "areaEnd"), ...of(end, "areaEnd")].filter((e) => e.def === HEDGE)).toEqual([expect.objectContaining({ reason: "burned" })]);
    expect(sim.world.all(AREA).some((o) => o.def === HEDGE)).toBe(false);
    for (const o of sim.world.all(AREA)) sim.world.remove(o, "removed");
    runTicks(sim, 1);
    expect(picture(sim)).toBe(before);
  });

  test("a tile cut down by blows is what it was, and stays down; the rest stand", () => {
    const sim = sim0();
    const a = grow(sim);
    runTicks(sim, ticks(2));
    // (A thicket: 30 % of a round comes off it.)
    expect(damageTile(sim, 22, 4, blow({ damage: 100, type: "bullet" }))).toBe(30);
    expect(sim.state.tiles.find((c) => c.i === sim.map.index(22, 4))!.hp).toBe(R.hp - 30);
    damageTile(sim, 22, 4, blow({ damage: 500, type: "explosive" }));
    expect(sim.map.isSolid(22, 4)).toBe(false);
    expect(owned(sim, a)).toHaveLength(11);
    runTicks(sim, ticks(3));
    expect(sim.map.isSolid(22, 4)).toBe(false);
    // More than its three at once: the oldest is gone, its tiles with it.
    for (const cx of [28, 34, 40]) grow(sim, cx);
    runTicks(sim, 2);
    expect(sim.world.all(AREA).filter((o) => o.def === HEDGE)).toHaveLength(3);
    expect(sim.map.isSolid(18, 4)).toBe(false);
  });

  test("how tall each should stand: growing staggered round the ring, capped by what is left of the area's strength", () => {
    const sim = sim0();
    const a = grow(sim);
    const def = AREAS.get(HEDGE);
    a.age = 0;
    expect(stepsWanted(a, def, R, 0, 12)).toBe(0);
    a.age = THORN_HEDGE.swell * 0.5;
    expect(stepsWanted(a, def, R, 0, 12)).toBe(R.steps);
    expect(stepsWanted(a, def, R, 11, 12)).toBeLessThan(R.steps);
    a.age = 5;
    expect(stepsWanted(a, def, R, 11, 12)).toBe(R.steps);
    a.strength = 0.5;
    expect(stepsWanted(a, def, R, 3, 12)).toBe(3);
    a.strength = 1;
    a.age = THORN_LIFE - 0.01;
    expect(stepsWanted(a, def, R, 0, 12)).toBe(0);
  });
});

describe("what follows the tiles: bodies, paths, sight and rounds", () => {
  /** A hedge full grown round tile (20, 4). */
  function hedged(): Sim {
    const sim = sim0();
    grow(sim);
    runTicks(sim, ticks(2));
    return sim;
  }

  test("nobody walks through it; a bot's way across goes round — and straight again once it is gone", () => {
    const sim = hedged();
    const s = addAt(sim, 16.5, 4.5);
    runTicks(sim, ticks(3), () => new Map([[s.id, cmd({ moveX: 1 })]]));
    // Stopped at its west side (the tile x 18).
    expect(s.x).toBeLessThan(18);
    expect(s.x).toBeGreaterThan(17);
    const across = (): number => findPath(botGrid(sim.map), 16, 4, 20, 4)?.length ?? -1;
    // Into the ring there is no way; past it, a longer one than the straight line.
    expect(across()).toBe(-1);
    const round = findPath(botGrid(sim.map), 16, 4, 24, 4)!;
    expect(round.length).toBeGreaterThan(9);
    for (const p of round) expect(sim.map.isSolid(Math.floor(p.x), Math.floor(p.y))).toBe(false);
    runTicks(sim, ticks(THORN_LIFE));
    expect(across()).toBeGreaterThan(0);
    expect(findPath(botGrid(sim.map), 16, 4, 24, 4)!.length).toBeLessThanOrEqual(9);
  });

  test("low cover: standing, they see and shoot each other over it; crouched behind it, both are out of each other's sight and the round stops in the hedge", () => {
    const sim = hedged();
    const out = addAt(sim, 14.5, 4.5);
    const inside = addAt(sim, 20.5, 4.5, { team: 1, aim: Math.PI });
    arm(sim, out, "carbine");
    out.drawTimer = 0;
    expect(canSee(sim, out, inside)).toBe(true);
    // The floor behind it is out of sight, as behind any low wall — and in sight again where no hedge stands.
    expect(canSeePoint(sim, out, 20.5, 4.5, 0.05)).toBe(false);
    expect(canSeePoint(sim, out, 16.5, 4.5, 0.05)).toBe(true);
    // The line itself: at the height of eyes it passes over, at a crouched body's chest it does not.
    expect(lineOfSight(sim.map, [], 14.5, 4.5, 20.5, 4.5, 1.6, 1.2)).toBe(true);
    expect(lineOfSight(sim.map, [], 14.5, 4.5, 20.5, 4.5, 0.65, 0.65)).toBe(false);
    const over = runTicks(sim, 2, () => new Map([[out.id, cmd({ aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire })], [inside.id, cmd({ aimAngle: Math.PI })]]));
    expect(of(over, "hit").filter((e) => e.targetId === inside.id)).toHaveLength(1);
    // Both down behind it: the shooter crouched too, its round goes into the hedge, which takes it.
    const crouched = (buttons: number) => new Map([[out.id, cmd({ aimAngle: 0, aimDist: 6, buttons: BUTTON.Crouch | buttons })], [inside.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Crouch })]]);
    runTicks(sim, ticks(0.6), () => crouched(0));
    inside.hp = 100;
    // (Eye to eye, under its top: crouch cover, neither sees the other.)
    expect(canSee(sim, out, inside)).toBe(false);
    const log: Logged[] = runTicks(sim, 30, (i) => crouched(i % 30 === 0 ? BUTTON.Fire : 0));
    expect(of(log, "hit").filter((e) => e.targetId === inside.id)).toEqual([]);
    expect(of(log, "impact").some((e) => e.x > 17.9 && e.x < 19.1)).toBe(true);
    expect(sim.state.tiles.find((c) => c.i === sim.map.index(18, 4))!.hp).toBeLessThan(R.hp);
    expect(inside.hp).toBe(100);
  });

  test("the same seed, the same hedge: the growing, the burning and the withering play the same", () => {
    const run = (): string => {
      const sim = sim0();
      const a = grow(sim);
      runTicks(sim, ticks(3));
      startArea(sim, "fire", { x: 24.5, y: 4.5, owner: -1, team: -1, item: "world", source: -1 });
      const log = runTicks(sim, ticks(3));
      return JSON.stringify([of(log, "tile").length, a.strength, sim.stateHash()]);
    };
    expect(run()).toBe(run());
  });

  test("three rings of timed tiles growing at once do not stall a tick", () => {
    const sim = sim0();
    for (const cx of [14, 22, 30]) grow(sim, cx);
    const t0 = performance.now();
    runTicks(sim, ticks(THORN_HEDGE.swell + 0.1));
    const perTick = (performance.now() - t0) / ticks(THORN_HEDGE.swell + 0.1);
    // (A tick has 15.6 ms; the growing takes a small share of one.)
    expect(perTick).toBeLessThan(4);
  });
});
