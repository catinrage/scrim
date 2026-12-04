/**
 * The one 2.5D line rule (heights track): a line — a bullet, a blade, sight,
 * a blast — is blocked by a solid tile only where its height at that tile is
 * below the tile's top. Bullets fly level at chest height (AIM_HEIGHT 1.2 m),
 * so they pass over crates, sandbags and low walls (0.95 m) and stop at walls
 * (2.2 m) and tall blocks (3 m); soldiers see each other eye to eye
 * (EYE_HEIGHT); HE and flashbangs run in 3D from the grenade. Movement and
 * grenade flight are unchanged.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { TEST_YARD } from "../src/maps/test-yard";
import { FLASHBANG_POP, HE_BLAST } from "../src/sim/content/projectiles";
import { blast } from "../src/sim/projectiles/blast";
import { popFlash } from "../src/sim/projectiles/flash";
import { BUTTON } from "../src/sim/command";
import { MUZZLE_DISTANCE } from "../src/sim/items/wielder";
import { GameMap } from "../src/sim/game-map";
import { TILES_ONLY, traceLine, traceTiles } from "../src/sim/hitscan";
import { clearLine, lineOfSight, soldiersSee } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { SOLID, SOLID_HEIGHT } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { SimRules, SmokeCloud, Soldier } from "../src/sim/state";
import { AIM_HEIGHT, EYE_HEIGHT, TICK_DT, type GrenadeKind, type Team } from "../src/sim/types";
import { addAt, arm, cmd, holdSlot, type Logged, of, runTicks } from "./sim-fixtures";
import { dummies } from "./world-fixtures";
import { DIAG_MAP, LANE, LANES, LANES_MAP, LANES_ROWS } from "./sim-yards";
import { blindness } from "../src/sim/damage/status";

/** A low solid's top as the map stores it (0.95 m, in float32). */
const LOW = LANES_MAP.heightAt(10, LANE.crate);
const LOW_LANES = [LANE.crate, LANE.sandbags, LANE.lowWall] as const;
const HIGH_LANES = [LANE.wall, LANE.tall] as const;
const DUST_MAP = parseMap(DUST_YARD);

/** The lanes with a training dummy behind the low wall (x 15). */
const LANES_WITH_DUMMY = parseMap({
  id: "test-lanes-dummy",
  name: "Lanes with a dummy",
  map: LANES_ROWS.map((row, y) => (y === LANE.lowWall ? `${row.slice(0, 15)}D${row.slice(16)}` : row)),
});

/** 30 × 7: a 7 × 5 crate block (x 21–27, y 1–5) where a scattergun fired from (2.5, 3.5) runs out of range. */
const RANGE_END = parseMap({
  id: "test-range-end",
  name: "Range end",
  map: [
    "H".repeat(30),
    `H${".".repeat(20)}${"x".repeat(7)}.H`,
    `H${".".repeat(20)}${"x".repeat(7)}.H`,
    `HA${".".repeat(19)}${"x".repeat(7)}BH`,
    `H${".".repeat(20)}${"x".repeat(7)}.H`,
    `H${".".repeat(20)}${"x".repeat(7)}.H`,
    "H".repeat(30),
  ],
});
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function lanesSim(rules: Partial<SimRules> = {}, seed = 7): Sim {
  return new Sim(LANES, { seed, rules: { infiniteAmmo: true, ...rules } });
}

/** One trigger pull (a fresh press), then enough ticks for the events. */
const fireOnce = (sim: Sim, s: Soldier, aimAngle = 0): Logged[] =>
  runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle, buttons: i === 0 ? BUTTON.Fire : 0 })]]));

/** A grenade of `kind` lying at (x, y, z), thrown by team `team` (no owner): going off now, never put into the world. */
const grenade = (sim: Sim, kind: GrenadeKind, x: number, y: number, z: number, team: Team = 1): ProjectileEntity => ({
  id: sim.state.nextId++,
  kind: "projectile",
  x,
  y,
  z,
  vx: 0,
  vy: 0,
  vz: 0,
  angle: 0,
  owner: -1,
  team,
  dead: false,
  def: kind,
  item: kind,
  fuse: 0,
  spinRate: 0,
  resting: true,
  bounces: 0,
  travelled: 0,
  armed: true,
  age: 0,
  dudAt: -1,
  strike: -1,
  mirrored: 0,
});

/** A tile query that is solid only for low tiles (tops at or below chest height): which low tiles a segment crosses. */
const lowTiles = (map: GameMap) => ({
  isSolid: (tx: number, ty: number) => map.inBounds(tx, ty) && map.heightAt(tx, ty) > 0 && map.heightAt(tx, ty) <= AIM_HEIGHT,
});
function crossesLow(map: GameMap, x0: number, y0: number, x1: number, y1: number): boolean {
  const len = Math.hypot(x1 - x0, y1 - y0);
  return len > 1e-9 && traceTiles(lowTiles(map), x0, y0, (x1 - x0) / len, (y1 - y0) / len, len) !== null;
}

describe("traceLine: the one line rule", () => {
  test("the heights: low solids sit below chest height, walls and tall blocks above the eyes", () => {
    expect(LOW).toBeCloseTo(SOLID_HEIGHT[SOLID.Low]!, 6);
    expect(LOW).toBeLessThan(AIM_HEIGHT);
    expect(SOLID_HEIGHT[SOLID.Wall]!).toBeGreaterThan(EYE_HEIGHT);
    expect(SOLID_HEIGHT[SOLID.Tall]!).toBeGreaterThan(EYE_HEIGHT);
  });

  test("a level line at chest height passes over every low solid and stops at the first wall, on its face", () => {
    for (const y of LOW_LANES) {
      const hit = traceLine(LANES_MAP, 5.5, y + 0.5, AIM_HEIGHT, 1, 0, 0, 60)!;
      expect(hit).toMatchObject({ tx: 39, ty: y, nx: -1, ny: 0, nz: 0 });
      expect(hit.t).toBeCloseTo(33.5, 9);
      expect(hit.z).toBeCloseTo(AIM_HEIGHT, 12);
    }
    for (const y of HIGH_LANES) {
      const hit = traceLine(LANES_MAP, 5.5, y + 0.5, AIM_HEIGHT, 1, 0, 0, 60)!;
      expect(hit).toMatchObject({ tx: 10, ty: y, nx: -1, ny: 0, nz: 0 });
      expect(hit.t).toBeCloseTo(4.5, 9);
      expect(hit.x).toBeCloseTo(10, 9);
      expect(hit.z).toBeCloseTo(AIM_HEIGHT, 12);
    }
  });

  test("a line that only grazes a low top (exactly at its height) passes; just below it, it strikes the face", () => {
    const y = LANE.crate + 0.5;
    expect(traceLine(LANES_MAP, 5.5, y, LOW, 1, 0, 0, 60)!.tx).toBe(39);
    const face = traceLine(LANES_MAP, 5.5, y, LOW - 0.01, 1, 0, 0, 60)!;
    expect(face).toMatchObject({ tx: 10, nx: -1, nz: 0 });
  });

  test("a line coming down onto a low block hits its top where it reaches the top's height, not its face", () => {
    // From 2 m, falling 0.2 m per metre: 1.1 m over the near face (x = 10), 0.95 m at x = 10.75.
    const hit = traceLine(LANES_MAP, 5.5, LANE.crate + 0.5, 2, 1, 0, -0.2, 60)!;
    expect(hit).toMatchObject({ tx: 10, ty: LANE.crate, nx: 0, ny: 0, nz: 1 });
    expect(hit.t).toBeCloseTo(5.25, 6);
    expect(hit.x).toBeCloseTo(10.75, 6);
    expect(hit.z).toBeCloseTo(LOW, 9);
  });

  test("a line climbing from the floor strikes a low block's face below its top", () => {
    const hit = traceLine(LANES_MAP, 5.5, LANE.lowWall + 0.5, 0.2, 1, 0, 0.1, 60)!;
    expect(hit).toMatchObject({ tx: 10, nx: -1, nz: 0 });
    expect(hit.z).toBeCloseTo(0.65, 9);
  });

  test("the corner rule holds for tall tiles: no level line slips between two walls that touch at a corner", () => {
    // From (3.5, 4.5) toward the corner (4, 4) shared by the diagonal's blocks (3, 3) and (4, 4).
    for (let i = -20; i <= 20; i++) {
      const a = -Math.PI / 4 + i * 1e-3 + (i === 0 ? 0 : 1e-9);
      const hit = traceLine(DIAG_MAP, 3.5, 4.5, AIM_HEIGHT, Math.cos(a), Math.sin(a), 0, 50);
      expect(hit).not.toBeNull();
      expect(hit!.t).toBeLessThanOrEqual(Math.SQRT1_2 + 1e-6);
      expect(hit!.nz).toBe(0);
    }
  });

  test("between two low blocks that touch at a corner, a line below their tops is stopped and one above them passes", () => {
    const lowDiag = new GameMap(
      parseMap({
        id: "test-low-diag",
        name: "Low diagonal",
        map: Array.from({ length: 10 }, (_, y) =>
          Array.from({ length: 10 }, (_, x) => (x === 0 || y === 0 || x === 9 || y === 9 ? "H" : x === y ? "x" : x === 2 && y === 6 ? "A" : ".")).join(""),
        ),
      }),
    );
    const a = -Math.PI / 4;
    expect(traceLine(lowDiag, 3.5, 4.5, 0.5, Math.cos(a), Math.sin(a), 0, 3)!.t).toBeCloseTo(Math.SQRT1_2, 9);
    expect(traceLine(lowDiag, 3.5, 4.5, AIM_HEIGHT, Math.cos(a), Math.sin(a), 0, 3)).toBeNull();
  });

  test("off the map always blocks, however high the line", () => {
    const hit = traceLine(LANES_MAP, 1.5, LANE.crate + 0.5, 10, -1, 0, 0, 60)!;
    expect(hit).toMatchObject({ tx: -1, nx: 1, nz: 0 });
    expect(hit.t).toBeCloseTo(1.5, 9);
  });

  test("along the floor it is the 2D rule: every solid blocks (random segments on the test yard)", () => {
    const yard = new GameMap(parseMap(TEST_YARD));
    const rng = new Rng(9);
    for (let i = 0; i < 600; i++) {
      const [ax, ay, bx, by] = [rng.range(1, 40), rng.range(1, 20), rng.range(1, 40), rng.range(1, 20)];
      const len = Math.hypot(bx - ax, by - ay);
      const flat = traceTiles(yard, ax, ay, (bx - ax) / len, (by - ay) / len, len) === null;
      expect(clearLine(yard, ax, ay, 0, bx, by, 0, TILES_ONLY)).toBe(flat);
      // Sight along the floor also stops at every solid upright prop (tall stems + finite-top props: GameMap.linePosts).
      const stemFree = yard.linePosts.every((p) => {
        const t = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / (len * len)));
        return Math.hypot(ax + (bx - ax) * t - p.x, ay + (by - ay) * t - p.y) >= p.radius;
      });
      expect(lineOfSight(yard, [], ax, ay, bx, by)).toBe(flat && stemFree);
    }
  });
});

describe("bullets over low cover", () => {
  test("a bullet flies over a crate, sandbags and a low wall and hits the soldier behind it", () => {
    for (const y of LOW_LANES) {
      const sim = lanesSim();
      const s = addAt(sim, 5.5, y + 0.5);
      const target = addAt(sim, 15.5, y + 0.5, { team: 1, aim: Math.PI });
      const log = fireOnce(sim, s);
      expect(of(log, "hit")).toEqual([expect.objectContaining({ targetId: target.id, attackerId: s.id, z: AIM_HEIGHT })]);
      expect(of(log, "bullet")[0]!.end).toBe("body");
      expect(of(log, "impact")).toEqual([]);
      expect(target.hp).toBeLessThan(100);
    }
  });

  test("walls and tall blocks still stop it: an impact on the face, with its normal, height and surface", () => {
    for (const y of HIGH_LANES) {
      const sim = lanesSim();
      const s = addAt(sim, 5.5, y + 0.5);
      const target = addAt(sim, 15.5, y + 0.5, { team: 1, aim: Math.PI });
      const log = fireOnce(sim, s);
      expect(of(log, "hit")).toEqual([]);
      const bullet = of(log, "bullet")[0]!;
      expect(bullet.end).toBe("wall");
      expect(bullet.x1).toBeCloseTo(10, 9);
      const imp = of(log, "impact")[0]!;
      expect(imp).toMatchObject({ nx: -1, ny: 0, nz: 0, surface: "stone", ricochet: false });
      expect(imp.x).toBeCloseTo(10, 9);
      expect(imp.z).toBeCloseTo(AIM_HEIGHT, 9);
      expect(target.hp).toBe(100);
    }
  });

  test("dummies behind a low wall take the bullet too", () => {
    const sim = new Sim(LANES_WITH_DUMMY, { seed: 3, rules: { infiniteAmmo: true } });
    const s = addAt(sim, 5.5, LANE.lowWall + 0.5);
    const log = fireOnce(sim, s);
    expect(of(log, "hit")).toEqual([expect.objectContaining({ targetKind: "dummy", targetId: dummies(sim)[0]!.id })]);
  });

  test("a shotgun's pellets all fly over a crate at close range: none strikes it", () => {
    const sim = lanesSim();
    const s = addAt(sim, 8.5, LANE.crate + 0.5);
    arm(sim, s, "scattergun");
    const log = fireOnce(sim, s);
    expect(of(log, "bullet")).toHaveLength(12);
    for (const imp of of(log, "impact")) {
      const behind = LANES_MAP.heightAt(Math.floor(imp.x - imp.nx * 1e-3), Math.floor(imp.y - imp.ny * 1e-3));
      expect(imp.nz === 1 || behind > AIM_HEIGHT).toBe(true);
    }
  });

  test("pellets that run out over a crate block come down on its top: z at the top, its wood, facing up", () => {
    // Scattergun range 22 m from x 2.5: the pellets end over the crate block (x 21–27, y 1–5).
    const sim = new Sim(RANGE_END, { seed: 5, rules: { infiniteAmmo: true } });
    const s = addAt(sim, 2.5, 3.5);
    arm(sim, s, "scattergun");
    const log = fireOnce(sim, s);
    const onTop = of(log, "impact").filter((e) => e.x >= 21 && e.x < 28 && e.y >= 1 && e.y < 6);
    expect(onTop.length).toBeGreaterThan(0);
    for (const e of onTop) expect(e).toMatchObject({ z: LOW, nx: 0, ny: 0, nz: 1, surface: "wood", ricochet: false });
    for (const e of of(log, "impact").filter((i) => i.nz === 1)) expect(e.z).toBe(sim.map.groundAt(e.x, e.y));
  });

  test("a soldier crouched behind a low wall hears the bullets go by over it", () => {
    const sim = lanesSim();
    const s = addAt(sim, 5.5, LANE.lowWall + 0.5);
    const ear = addAt(sim, 12.5, LANE.lowWall + 1.3, { team: 1 });
    const log = fireOnce(sim, s);
    expect(of(log, "hit")).toEqual([]);
    expect(of(log, "whizz")).toEqual([expect.objectContaining({ soldierId: ear.id, shooterId: s.id })]);
  });

  test("a low block right in front does not pull the muzzle in; a wall does", () => {
    for (const [y, muzzle] of [
      [LANE.lowWall, MUZZLE_DISTANCE],
      [LANE.wall, 10 - 9.65 - 0.02],
    ] as const) {
      const sim = lanesSim();
      const s = addAt(sim, 9.65, y + 0.5);
      const shot = of(fireOnce(sim, s), "shot")[0]!;
      expect(shot.x - s.x).toBeCloseTo(muzzle, 3);
    }
  });
});

describe("the knife over low cover", () => {
  test("a slash at a low block passes over it; at a wall it strikes", () => {
    for (const [y, strikes] of [
      [LANE.crate, false],
      [LANE.lowWall, false],
      [LANE.wall, true],
    ] as const) {
      const sim = lanesSim();
      const s = addAt(sim, 9.5, y + 0.5);
      holdSlot(s, 2);
      s.drawTimer = 0;
      const log = fireOnce(sim, s);
      expect(of(log, "melee")).toHaveLength(1);
      expect(of(log, "impact").length > 0).toBe(strikes);
    }
  });
});

describe("sight", () => {
  const cloud = (x: number, y: number): SmokeCloud => ({ id: 1, x, y, age: 5, duration: 16, radius: 3.5, carves: [] });

  test("soldiers see each other eye to eye over every low solid, never through walls or tall blocks", () => {
    for (const y of LOW_LANES) {
      expect(soldiersSee(LANES_MAP, [], 5.5, y + 0.5, 15.5, y + 0.5)).toBe(true);
      expect(soldiersSee(LANES_MAP, [], 15.5, y + 0.5, 5.5, y + 0.5)).toBe(true);
      expect(lineOfSight(LANES_MAP, [], 5.5, y + 0.5, 15.5, y + 0.5, EYE_HEIGHT, EYE_HEIGHT)).toBe(true);
    }
    for (const y of HIGH_LANES) {
      expect(soldiersSee(LANES_MAP, [], 5.5, y + 0.5, 15.5, y + 0.5)).toBe(false);
      expect(soldiersSee(LANES_MAP, [], 15.5, y + 0.5, 5.5, y + 0.5)).toBe(false);
    }
  });

  test("dense smoke still hides a soldier behind a low wall", () => {
    expect(soldiersSee(LANES_MAP, [cloud(12.5, LANE.lowWall + 0.5)], 5.5, LANE.lowWall + 0.5, 15.5, LANE.lowWall + 0.5)).toBe(false);
  });

  test("along the floor (lineOfSight's default heights) every solid blocks", () => {
    for (const y of [...LOW_LANES, ...HIGH_LANES]) expect(lineOfSight(LANES_MAP, [], 5.5, y + 0.5, 15.5, y + 0.5)).toBe(false);
  });

  test("a bot sees and engages a player across a low wall, not across a wall", () => {
    for (const [y, sees] of [
      [LANE.lowWall, true],
      [LANE.crate, true],
      [LANE.wall, false],
    ] as const) {
      const sim = lanesSim({ godMode: true });
      const bot = addAt(sim, 5.5, y + 0.5, { team: 1, isBot: true, aim: 0 });
      const player = addAt(sim, 15.5, y + 0.5, { team: 0, aim: Math.PI });
      runTicks(sim, 1);
      expect(bot.bot!.mode === "engage" && bot.bot!.targetId === player.id).toBe(sees);
    }
    const sim = lanesSim({ godMode: true });
    const bot = addAt(sim, 5.5, LANE.lowWall + 0.5, { team: 1, isBot: true, aim: 0 });
    const player = addAt(sim, 15.5, LANE.lowWall + 0.5, { team: 0, aim: Math.PI });
    const log = runTicks(sim, ticks(1.5));
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id).length).toBeGreaterThan(0);
    expect(of(log, "hit").filter((e) => e.targetId === player.id && e.attackerId === bot.id).length).toBeGreaterThan(0);
  });
});

describe("grenades and low cover (the same rule, in 3D)", () => {
  test("a flashbang behind a low wall blinds someone whose eyes see over it, not someone it is shielded from", () => {
    const y = LANE.lowWall + 0.5;
    // Far behind the wall, eyes just this side of it: the line from the flash to the eyes clears the top.
    const sim = lanesSim();
    const near = addAt(sim, 9.5, y, { aim: 0 });
    popFlash(sim, grenade(sim, "flash", 16.5, y, 0), FLASHBANG_POP);
    expect(blindness(near)).toBeGreaterThan(0.3);
    // At the foot of the wall's far side, eyes 4.5 m back: the line runs into the wall.
    const sim2 = lanesSim();
    const far = addAt(sim2, 5.5, y, { aim: 0 });
    popFlash(sim2, grenade(sim2, "flash", 11.2, y, 0), FLASHBANG_POP);
    expect(blindness(far)).toBe(0);
    // The same flash in the open blinds.
    const sim3 = lanesSim();
    const open = addAt(sim3, 5.5, y - 1, { aim: 0 });
    popFlash(sim3, grenade(sim3, "flash", 11.2, y - 1, 0), FLASHBANG_POP);
    expect(blindness(open)).toBeGreaterThan(0.3);
    // A wall shields the far eyes whatever the geometry.
    const sim4 = lanesSim();
    const walled = addAt(sim4, 9.5, LANE.wall + 0.5, { aim: 0 });
    popFlash(sim4, grenade(sim4, "flash", 16.5, LANE.wall + 0.5, 0), FLASHBANG_POP);
    expect(blindness(walled)).toBe(0);
  });

  test("HE on the floor just behind a low wall is shielded from a torso on the other side; on the wall's top it reaches over", () => {
    const y = LANE.lowWall + 0.5;
    const hurt = (gx: number, gz: number, sy = y): number => {
      const sim = lanesSim();
      const s = addAt(sim, 9.2, sy);
      blast(sim, grenade(sim, "he", gx, sy, gz), HE_BLAST);
      return 100 - s.hp;
    };
    expect(hurt(11.2, 0)).toBe(0);
    expect(hurt(10.5, LOW)).toBeGreaterThan(0);
    expect(hurt(11.2, 0, y - 1)).toBeGreaterThan(0);
  });
});

describe("determinism", () => {
  test("a fight across a low wall is the same tick for tick, and its bullets fly over the wall and hit", () => {
    const fight = () => {
      const sim = lanesSim({ infiniteAmmo: true }, 11);
      addAt(sim, 5.5, LANE.lowWall + 0.5, { team: 0, isBot: true, aim: 0, primary: "carbine" });
      addAt(sim, 15.5, LANE.lowWall + 0.5, { team: 1, isBot: true, aim: Math.PI, primary: "carbine" });
      const hashes: number[] = [];
      const log = runTicks(sim, ticks(20), () => {
        hashes.push(sim.stateHash());
        return new Map();
      });
      return { sim, hashes, log };
    };
    const a = fight();
    const b = fight();
    expect(a.hashes).toEqual(b.hashes);
    expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
    const over = of(a.log, "bullet").filter((e) => e.end === "body" && crossesLow(a.sim.map, e.x0, e.y0, e.x1, e.y1));
    expect(over.length).toBeGreaterThan(0);
    expect(of(a.log, "death").length).toBeGreaterThan(0);
  });
});

describe("Dust Yard", () => {
  test("bots fight over its low cover: bullets cross low solids to hit, and never strike a face below chest height", () => {
    const sim = new Sim(DUST_MAP, { seed: 0x5eed });
    const guns = ["carbine", "scattergun", "longshot"] as const;
    for (let i = 0; i < 3; i++) {
      sim.addSoldier({ name: `a${i}`, team: 0, isBot: true, primary: guns[i]! });
      sim.addSoldier({ name: `b${i}`, team: 1, isBot: true, primary: guns[(i + 1) % 3]! });
    }
    let over = 0;
    let deaths = 0;
    const bad: string[] = [];
    sim.events.on("bullet", (e) => e.end === "body" && crossesLow(sim.map, e.x0, e.y0, e.x1, e.y1) && over++);
    sim.events.on("death", (e) => e.victimKind === "soldier" && deaths++);
    sim.events.on("impact", (e) => {
      if (e.nz === 1) {
        const onPost = sim.map.linePosts.some((p) => Math.hypot(e.x - p.x, e.y - p.y) <= p.radius + 1e-6 && Math.abs(e.z - p.top) < 1e-6);
        if (!onPost && e.z !== sim.map.groundAt(e.x, e.y)) bad.push(`floor impact at z ${e.z} over ground ${sim.map.groundAt(e.x, e.y)}`);
        return;
      }
      // On a solid upright prop (palm trunk, pole, barrel, well, rack, sign: GameMap.linePosts).
      if (sim.map.linePosts.some((p) => Math.abs(Math.hypot(e.x - p.x, e.y - p.y) - p.radius) < 1e-6 && e.z < p.top)) return;
      const tx = Math.floor(e.x - e.nx * 1e-3);
      const ty = Math.floor(e.y - e.ny * 1e-3);
      if (sim.map.inBounds(tx, ty) && sim.map.heightAt(tx, ty) <= e.z) bad.push(`face impact at z ${e.z} on a ${sim.map.heightAt(tx, ty)} m tile (${tx}, ${ty})`);
    });
    runTicks(sim, ticks(120));
    expect(bad).toEqual([]);
    expect(deaths).toBeGreaterThan(10);
    expect(over).toBeGreaterThan(0);
  }, 30_000);
});
