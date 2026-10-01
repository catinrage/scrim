/**
 * Surfaces (sim/areas/ground.ts): the grip an area gives the ground it lies on (`AreaDef.grip`) — what movement and
 * the bounce motion ask of it —, and an area that puts out another without that one knowing (`AreaDef.smothers`).
 * On ice a soldier cannot stop at once, counter-strafe or turn on the spot; a grenade and a loose weapon skid on; a
 * grip of 1 changes nothing, to the bit.
 */
import { describe, expect, test } from "bun:test";
import type { AreaDef } from "../src/sim/areas/types";
import { gripAt, groundGrip, wetAt } from "../src/sim/areas/ground";
import { AREAS } from "../src/sim/content";
import { GRENADE_BOUNCE } from "../src/sim/content/projectiles";
import { predictArc } from "../src/sim/projectiles/motion-bounce";
import { MOVE } from "../src/sim/soldiers";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, RANGE, rangeSim, runTicks, setRules } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { addCloud, addGrenade, addPickup, areas } from "./world-fixtures";

/** A sheet of ice: whole at once, a tenth of the floor's grip. */
const ICE: AreaDef = { id: "test-ice", radius: 5, duration: 60, swell: 0, fade: 4, pool: true, grip: 0.1, max: 8 };
/** The same sheet with the floor's own grip: it must change nothing. */
const GRIPPY: AreaDef = { ...ICE, id: "test-grippy", grip: 1 };
/** A pool that puts fire out, and wets the ground it lies on. */
const DOUSE: AreaDef = { id: "test-douse", radius: 3, duration: 30, swell: 0, fade: 0, pool: true, wet: 0.8, smothers: [{ area: "fire", rate: 6 }], max: 8 };
withTestDefs(AREAS, ICE, GRIPPY, DOUSE);

const ticks = (s: number): number => Math.round(s / TICK_DT);
const make = (): Sim => rangeSim({ rules: { botsAi: false, infiniteAmmo: true } });
const speedOf = (s: Soldier): number => Math.hypot(s.vx, s.vy);

/** The sheet over the range's west half: 6.4 m round (12.5, 4.5) — the widest a pool floods (sim/areas/flood.ts FLOOD_SIDE). */
const iceSheet = (sim: Sim) => addCloud(sim, { def: "test-ice", x: 12.5, y: 4.5, radius: 6.4 });

/** A soldier at a run eastward along y = 4.5 from x: up to speed over a second (on whatever lies there). */
function runner(sim: Sim, x: number): Soldier {
  const s = addAt(sim, x, 4.5, { primary: null });
  runTicks(sim, ticks(1.5), () => new Map([[s.id, cmd({ moveX: 1 })]]));
  return s;
}

describe("the grip of the ground", () => {
  test("1 on a bare floor, an area's own where it lies, and back toward 1 as it thins out", () => {
    const sim = make();
    expect(gripAt(sim, 10.5, 4.5)).toBe(1);
    expect(groundGrip(sim)).toBeNull();
    const ice = addCloud(sim, { def: "test-ice", x: 20.5, y: 4.5 });
    expect(groundGrip(sim)).not.toBeNull();
    expect(gripAt(sim, 20.5, 4.5)).toBeCloseTo(0.1, 12);
    expect(gripAt(sim, 24.9, 4.5)).toBeCloseTo(0.1, 12);
    expect(gripAt(sim, 26, 4.5)).toBe(1);
    // (Above and below it on the range, to its walls.)
    expect(gripAt(sim, 20.5, 1.5)).toBeCloseTo(0.1, 12);
    // A surface over it (a crate's top, a hull's roof) is not on it.
    expect(gripAt(sim, 20.5, 4.5, 0.95)).toBe(1);
    expect(gripAt(sim, 20.5, 4.5, 0)).toBeCloseTo(0.1, 12);
    // Half melted, it grips half as badly; through its last seconds the grip comes back.
    ice.strength = 0.5;
    expect(gripAt(sim, 20.5, 4.5)).toBeCloseTo(0.55, 12);
    ice.strength = 1;
    ice.age = ICE.duration - ICE.fade / 2;
    expect(gripAt(sim, 20.5, 4.5)).toBeCloseTo(0.55, 12);
  });

  test("never past a wall: the pool's flood decides, as for everything an area does", () => {
    const sim = make();
    addCloud(sim, { def: "test-ice", x: 3.5, y: 1.6 });
    expect(gripAt(sim, 3.5, 1.5)).toBeLessThan(1);
    // The range's wall (row 0) and the ground beyond it are not iced.
    expect(gripAt(sim, 3.5, 0.5)).toBe(1);
    expect(gripAt(sim, 3.5, -0.5)).toBe(1);
  });
});

describe("a soldier on ice", () => {
  test("it cannot stop at once: letting go, it slides ten times as far as on a dry floor", () => {
    const stop = (iced: boolean): { dist: number; time: number } => {
      const sim = make();
      if (iced) iceSheet(sim);
      const s = runner(sim, 3.5);
      const x0 = s.x;
      let n = 0;
      while (speedOf(s) > 0 && n < 1000) {
        runTicks(sim, 1);
        n++;
      }
      return { dist: s.x - x0, time: n * TICK_DT };
    };
    const dry = stop(false);
    const ice = stop(true);
    // v² / 2a: 4.9 m/s against 52 m/s² is a quarter of a metre; against a tenth of it, two and a half.
    expect(dry.dist).toBeLessThan(0.3);
    expect(ice.dist).toBeGreaterThan(2);
    expect(ice.dist / dry.dist).toBeGreaterThan(8);
    expect(ice.time / dry.time).toBeGreaterThan(8);
  });

  test("no counter-strafe: the opposite key that stops a run dead on a dry floor barely slows it on ice", () => {
    const after = (iced: boolean): { v0: number; v: number } => {
      const sim = make();
      if (iced) iceSheet(sim);
      const s = runner(sim, 3.5);
      const v0 = s.vx;
      // The time a counter-strafe takes to stop a dry run, and a tick.
      const n = Math.ceil(v0 / ((MOVE.friction + MOVE.accel) * TICK_DT)) + 1;
      runTicks(sim, n, () => new Map([[s.id, cmd({ moveX: -1 })]]));
      return { v0, v: s.vx };
    };
    const dry = after(false);
    expect(dry.v).toBeLessThanOrEqual(0);
    const ice = after(true);
    expect(ice.v0).toBeCloseTo(dry.v0, 6);
    expect(ice.v / ice.v0).toBeGreaterThan(0.85);
  });

  test("it turns wide: a run turned square keeps drifting the old way", () => {
    const drift = (iced: boolean): number => {
      const sim = make();
      if (iced) iceSheet(sim);
      const s = runner(sim, 3.5);
      runTicks(sim, ticks(0.25), () => new Map([[s.id, cmd({ moveY: -1 })]]));
      return s.vx;
    };
    expect(drift(false)).toBe(0);
    expect(drift(true)).toBeGreaterThan(2.5);
  });

  test("it gets going as slowly as it stops, and reaches its full speed all the same", () => {
    const sim = make();
    iceSheet(sim);
    const s = addAt(sim, 8.5, 4.5, { primary: null });
    runTicks(sim, 3, () => new Map([[s.id, cmd({ moveX: 1 })]]));
    expect(speedOf(s)).toBeCloseTo(MOVE.accel * 0.1 * 3 * TICK_DT, 9);
    const dry = runner(make(), 3.5);
    runTicks(sim, ticks(3), () => new Map([[s.id, cmd({ moveX: 1 })]]));
    expect(speedOf(s)).toBeCloseTo(speedOf(dry), 9);
  });

  test("a bot on ice still gets where it is going, and nothing in the world breaks", () => {
    const sim = rangeSim({ rules: { botsAi: true, botsFire: false, infiniteAmmo: true } });
    for (const x of [8.5, 20.5, 32.5]) addCloud(sim, { def: "test-ice", x, y: 4.5, radius: 6.4 });
    const bot = addAt(sim, 3.5, 4.5, { isBot: true, team: 0 });
    addAt(sim, 46.5, 4.5, { team: 1 });
    const x0 = bot.x;
    runTicks(sim, ticks(8));
    expect(Number.isFinite(bot.x + bot.y + bot.vx + bot.vy)).toBe(true);
    expect(Math.abs(bot.x - x0)).toBeGreaterThan(2);
    expect(sim.world.verify()).toEqual([]);
  });
});

describe("a grip of 1 changes nothing", () => {
  test("the same run, turn and stop over an area that grips as the floor does: the same state, bit for bit", () => {
    const play = (area: boolean): number[] => {
      const sim = make();
      if (area) addCloud(sim, { def: "test-grippy", x: 12.5, y: 4.5, radius: 12 });
      const s = addAt(sim, 3.5, 4.5);
      const g = addGrenade(sim, "he", 6.5, 3.5, { vx: 5, vy: 1, vz: 2, fuse: 30 });
      const d = addPickup(sim, "carbine", 6.5, 5.5);
      d.vx = 4;
      const out: number[] = [];
      const moves = [cmd({ moveX: 1 }), cmd({ moveX: 1, moveY: 1 }), cmd({ moveX: -1 }), cmd(), cmd({ moveY: -1 })];
      for (let i = 0; i < ticks(3); i++) {
        sim.step(new Map([[s.id, moves[Math.floor(i / 40) % moves.length]!]]));
        out.push(s.x, s.y, s.vx, s.vy, g.x, g.y, g.z, g.vx, g.vy, d.x, d.vx);
      }
      return out;
    };
    expect(play(true)).toEqual(play(false));
  });
});

describe("what rolls and slides on ice", () => {
  test("a grenade rolling onto ice rests several times as far on", () => {
    const rest = (iced: boolean): number => {
      const sim = make();
      if (iced) iceSheet(sim);
      const g = addGrenade(sim, "he", 8.5, 4.5, { vx: 5, fuse: 30 });
      const log = runTicks(sim, ticks(10));
      expect(of(log, "rest").length).toBe(1);
      return g.x - 8.5;
    };
    const dry = rest(false);
    const ice = rest(true);
    // Sand's rolling friction is 8 m/s²: 5 m/s rolls 1.6 m; on a tenth of it, right across the sheet (10 m) and out.
    expect(dry).toBeGreaterThan(1.2);
    expect(dry).toBeLessThan(2);
    expect(ice / dry).toBeGreaterThan(5);
  });

  test("a thrown grenade keeps its speed where it lands on ice: its first bounce costs it a fraction of the friction", () => {
    const afterLanding = (iced: boolean): number => {
      const sim = make();
      if (iced) iceSheet(sim);
      const g = addGrenade(sim, "he", 8.5, 4.5, { z: 1.2, vx: 6, vz: 1, fuse: 30 });
      const log = runTicks(sim, ticks(1));
      expect(of(log, "bounce").length).toBeGreaterThan(0);
      return Math.hypot(g.vx, g.vy);
    };
    expect(afterLanding(true)).toBeGreaterThan(afterLanding(false) + 0.5);
  });

  test("the predicted arc skids as the throw will (the client's arc: predictArc with the sim's ground)", () => {
    const sim = make();
    addCloud(sim, { def: "test-ice", x: 18.5, y: 4.5, radius: 6.4 });
    const body = { radius: 0.05, gravity: 9.8, bounce: GRENADE_BOUNCE };
    const launch = { x: 8.5, y: 4.5, z: 1.2, vx: 6, vy: 0, vz: 2, resting: false };
    const dry = predictArc(RANGE_MAP(sim), launch, body, 8);
    const iced = predictArc(RANGE_MAP(sim), launch, body, 8, false, null, groundGrip(sim));
    expect(iced.end.x - dry.end.x).toBeGreaterThan(3);
    // And the grenade thrown so does exactly that.
    const g = addGrenade(sim, "he", launch.x, launch.y, { z: launch.z, vx: launch.vx, vz: launch.vz, fuse: 30 });
    runTicks(sim, ticks(8));
    expect(g.x).toBeCloseTo(iced.end.x, 9);
  });

  test("a weapon on the floor slides on over ice", () => {
    const slide = (iced: boolean): number => {
      const sim = make();
      if (iced) iceSheet(sim);
      const d = addPickup(sim, "carbine", 8.5, 4.5);
      d.vx = 5;
      runTicks(sim, ticks(12));
      expect(d.vx).toBe(0);
      return d.x - 8.5;
    };
    expect(slide(true) / slide(false)).toBeGreaterThan(5);
  });
});

describe("an area that puts out another without that one knowing it (`smothers`)", () => {
  test("a fire whose heart it reaches goes out, fast; one out of its reach burns on", () => {
    const sim = make();
    const near = addCloud(sim, { def: "fire", x: 20.5, y: 4.5, age: 1 });
    const far = addCloud(sim, { def: "fire", x: 40.5, y: 4.5, age: 1 });
    addCloud(sim, { def: "test-douse", x: 21.5, y: 4.5 });
    const log = runTicks(sim, ticks(1));
    expect(of(log, "areaEnd").find((e) => e.areaId === near.id)?.reason).toBe("smothered");
    expect(far.dead).toBe(false);
    expect(far.strength).toBe(1);
    expect(areas(sim).some((a) => a.id === far.id)).toBe(true);
  });

  test("it wets the ground it lies on: as wet as the rain would make it, there and nowhere else", () => {
    const sim = make();
    expect(wetAt(sim, 20.5, 4.5)).toBe(0);
    const pool = addCloud(sim, { def: "test-douse", x: 20.5, y: 4.5 });
    expect(wetAt(sim, 21.5, 4.5)).toBeCloseTo(0.8, 12);
    expect(wetAt(sim, 30.5, 4.5)).toBe(0);
    pool.strength = 0.5;
    expect(wetAt(sim, 21.5, 4.5)).toBeCloseTo(0.4, 12);
    // The weather's wet ground everywhere, the larger of the two where the pool lies.
    setRules(sim, { wet: 0.6 });
    expect(wetAt(sim, 30.5, 4.5)).toBeCloseTo(0.6, 12);
    expect(wetAt(sim, 21.5, 4.5)).toBeCloseTo(0.6, 12);
    pool.strength = 1;
    expect(wetAt(sim, 21.5, 4.5)).toBeCloseTo(0.8, 12);
  });

  test("a fire on ground an area wetted burns lower and shorter, as on the rain's wet ground", () => {
    const strength = (wet: boolean): number => {
      const sim = make();
      // (Not one that puts it out: only the wet.)
      if (wet) addCloud(sim, { def: "test-douse", x: 20.5, y: 4.5 }).strength = 0.5;
      const fire = addCloud(sim, { def: "fire", x: 34.5, y: 4.5, age: 1 });
      const soaked = addCloud(sim, { def: "fire", x: 20.5, y: 4.5, age: 1 });
      if (!wet) return soaked.strength;
      // (It also smothers the one it reaches: read the one tick before that takes all of it.)
      runTicks(sim, 1);
      expect(fire.strength).toBe(1);
      return soaked.strength;
    };
    expect(strength(false)).toBe(1);
    expect(strength(true)).toBeLessThan(0.9);
  });
});

/** The sim's map as the bounce motion's (its physics queries). */
function RANGE_MAP(sim: Sim): typeof sim.map {
  expect(sim.map.w).toBe(RANGE.w);
  return sim.map;
}
