/**
 * The Flame Sentry (content/buildings/sentries.ts; sim/build/work-sentry.ts): the flamethrower's stream on the
 * Sentry's mount — whom it burns and whose kill it is, the patches it leaves, the rain rule (a shorter reach in the
 * open, none of it under a roof; its patches out sooner), what smoke does to it and to its fires, its tank.
 */
import { describe, expect, test } from "bun:test";
import { AREA } from "../src/sim/areas/area";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { eyeRange } from "../src/sim/build/sentry-senses";
import { SENTRY, type EyeSense, type SentryWork } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { FLAME_NOZZLE, FLAME_SENTRY } from "../src/sim/content/buildings/sentries";
import { statusOf } from "../src/sim/damage/status";
import { debugAction } from "../src/sim/debug-ops";
import type { StreamAction } from "../src/sim/items/types";
import type { Sim } from "../src/sim/sim";
import type { SimRules } from "../src/sim/state";
import { buildSim, putUp, ruins, ticks } from "./build-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

const WORK = FLAME_SENTRY.works[0] as SentryWork;
const EYE = WORK.sense as EyeSense;
const STREAM = FLAME_NOZZLE.fire as StreamAction;
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;
const tank = (e: BuildingEntity) => e.mounts[0]!.item;
const patches = (sim: Sim) => sim.world.all(AREA).filter((a) => a.def === STREAM.patch);

/** A flame sentry of team 0's at (x, y) facing east, its owner far behind it. */
function scene(rules: Partial<SimRules> = {}, x = 20.5, y = 14.5) {
  const sim = buildSim({ rules });
  const owner = addAt(sim, 4.5, 23.5, { team: 0 });
  putUp(sim, "generator", owner, x - 3, y);
  const sentry = putUp(sim, "flame-sentry", owner, x, y);
  return { sim, owner, sentry };
}

describe("the Flame Sentry pours the flamethrower's stream", () => {
  test("it is the Sentry's mechanic with a nozzle for a gun: a short eye, a wide arc for a doorway, a full tank", () => {
    const { sentry } = scene();
    expect(WORK.kind).toBe("sentry");
    expect(STREAM.kind).toBe("stream");
    expect(EYE.range).toBeLessThanOrEqual(STREAM.range);
    expect(tank(sentry)).toMatchObject({ def: "flame-nozzle", mag: FLAME_NOZZLE.ammo!.magazine });
    expect(FLAME_SENTRY.power).toEqual({ needs: true });
  });

  test("an enemy within its reach burns: the stream's blows and the burn are its owner's, by its nozzle — and name the sentry", () => {
    const { sim, owner, sentry } = scene();
    const foe = addAt(sim, 24.5, 14.5, { team: 1 });
    const log = runTicks(sim, ticks(1.2));
    expect(of(log, "building").filter((b) => b.what === "alert")).toHaveLength(1);
    const streams = of(log, "stream");
    expect(streams.length).toBeGreaterThan(8);
    for (const s of streams) expect(s).toMatchObject({ soldierId: owner.id, item: "flame-nozzle", mountId: sentry.id });
    // It reacted first.
    expect(streams[0]!.at).toBeGreaterThanOrEqual(ticks(WORK.react));
    const hits = of(log, "hit").filter((h) => h.targetId === foe.id);
    expect(hits.length).toBeGreaterThan(4);
    expect(hits[0]).toMatchObject({ attackerId: owner.id, source: "flame-nozzle", damageType: "fire" });
    expect(statusOf(foe, "burning")).toBeDefined();
    expect(foe.hp).toBeLessThan(100);
    // Its own box is nothing to its stream.
    expect(of(log, "buildingHit")).toHaveLength(0);
    // It burns him down, and the kill is its owner's.
    const end = runTicks(sim, ticks(2.5));
    expect(of(end, "death")[0]).toMatchObject({ victimId: foe.id, killerId: owner.id });
    expect(owner.kills).toBe(1);
  });

  test("nobody out of its reach, nobody outside its arc, nobody of its own side", () => {
    const { sim, sentry } = scene();
    const far = addAt(sim, 20.5 + EYE.range + 1.5, 14.5, { team: 1 });
    const behind = addAt(sim, 17.5, 14.5, { team: 1 });
    const mate = addAt(sim, 23.5, 15.5, { team: 0 });
    const log = runTicks(sim, ticks(2));
    expect(of(log, "stream")).toHaveLength(0);
    expect([far.hp, behind.hp, mate.hp]).toEqual([100, 100, 100]);
    expect(brain(sentry).mode).toBe(SENTRY.rest);
  });
});

describe("it leaves burning patches", () => {
  test("where its stream comes down: patches of burning fuel, its owner's, that burn whoever walks into them", () => {
    const { sim, owner } = scene({ godMode: true });
    addAt(sim, 25.5, 14.5, { team: 1 });
    const log = runTicks(sim, ticks(1.5));
    const lit = patches(sim);
    expect(lit.length).toBeGreaterThan(0);
    expect(of(log, "stream").some((s) => s.patch)).toBe(true);
    for (const p of lit) {
      expect(p).toMatchObject({ owner: owner.id, team: 0, item: "flame-nozzle" });
      // Down the stream, round where its target stands.
      expect(Math.hypot(p.x - 25.5, p.y - 14.5)).toBeLessThan(2.5);
    }
    // The fire outlasts the stream: a second enemy who steps onto a patch a moment later burns.
    const [p] = lit;
    const walker = addAt(sim, p!.x, p!.y, { team: 1, isBot: true });
    runTicks(sim, ticks(0.6));
    expect(statusOf(walker, "burning")).toBeDefined();
  });
});

describe("the rain rule", () => {
  test("rain takes its share of its reach in the open: what it would burn dry, it leaves alone in a downpour", () => {
    const at = { x: 20.5, y: 14.5, work: WORK };
    const dry = buildSim();
    const wet = buildSim({ rules: { rain: 1 } });
    const drizzle = buildSim({ rules: { rain: 0.5 } });
    expect(eyeRange(dry, at, EYE)).toBe(EYE.range);
    expect(eyeRange(wet, at, EYE)).toBeCloseTo(EYE.range * (1 - WORK.rain!), 9);
    expect(eyeRange(drizzle, at, EYE)).toBeCloseTo(EYE.range * (1 - WORK.rain! / 2), 9);
    // 5 m out: inside its reach dry, outside it in the rain.
    for (const [rain, burns] of [[0, true], [1, false]] as const) {
      const { sim } = scene({ rain });
      const foe = addAt(sim, 25.5, 14.5, { team: 1 });
      const log = runTicks(sim, ticks(1.5));
      expect({ rain, streams: of(log, "stream").length > 0, hurt: foe.hp < 100 }).toEqual({ rain, streams: burns, hurt: burns });
    }
    // Closer than what the rain leaves it, it burns in any weather.
    const { sim } = scene({ rain: 1 });
    const close = addAt(sim, 23.5, 14.5, { team: 1 });
    runTicks(sim, ticks(1.5));
    expect(close.hp).toBeLessThan(100);
  });

  test("under a roof the rain takes nothing", () => {
    // The yard's roofed strip (x 4–11, y 16–19): the sentry under it, looking east along it.
    const { sim } = scene({ rain: 1 }, 5.5, 17.5);
    expect(eyeRange(sim, { x: 5.5, y: 17.5, work: WORK }, EYE)).toBe(EYE.range);
    const foe = addAt(sim, 10.5, 17.5, { team: 1 });
    runTicks(sim, ticks(1.5));
    expect(foe.hp).toBeLessThan(100);
  });

  test("its patches burn out sooner in the rain", () => {
    const life = (rain: number): number => {
      const { sim } = scene({ rain, godMode: true });
      const foe = addAt(sim, 23.5, 14.5, { team: 1 });
      runTicks(sim, ticks(1));
      expect(patches(sim).length).toBeGreaterThan(0);
      // The enemy gone, the stream stops: how long until the last patch is out?
      sim.removeSoldier(foe.id);
      let t = 0;
      for (; t < ticks(12) && patches(sim).length > 0; t++) runTicks(sim, 1);
      return t;
    };
    expect(life(1)).toBeLessThan(life(0) * 0.75);
  });
});

describe("smoke", () => {
  test("blinds it, and puts its fires out", () => {
    const { sim, sentry } = scene({ godMode: true });
    const foe = addAt(sim, 24.5, 14.5, { team: 1 });
    runTicks(sim, ticks(1.2));
    expect(brain(sentry).mode).toBe(SENTRY.track);
    const burning = patches(sim).length;
    expect(burning).toBeGreaterThan(0);
    // A smoke grenade's cloud over the doorway.
    addCloud(sim, { x: 23.5, y: 14.5, age: 3 });
    const log = runTicks(sim, ticks(2));
    expect(brain(sentry).mode).not.toBe(SENTRY.track);
    expect(of(log, "stream").filter((s) => s.at > log[0]!.at + 4)).toHaveLength(0);
    expect(patches(sim)).toHaveLength(0);
    expect(of(log, "areaEnd").filter((a) => a.reason === "smothered").length).toBeGreaterThanOrEqual(burning);
    expect(foe.alive).toBe(true);
  });
});

describe("its tank", () => {
  test("runs dry after its 240 units, and a depot fills it again", () => {
    const { sim, owner, sentry } = scene({ godMode: true });
    addAt(sim, 24.5, 14.5, { team: 1 });
    tank(sentry).mag = 12;
    const log = runTicks(sim, ticks(2));
    expect(of(log, "stream")).toHaveLength(12);
    expect(tank(sentry).mag).toBe(0);
    expect(of(log, "building").filter((b) => b.what === "empty")).toHaveLength(1);
    expect(of(log, "dryfire")).toHaveLength(0);
    putUp(sim, "supply-depot", owner, 20, 17.5);
    const restocked = runTicks(sim, ticks(10) + 4);
    expect(of(restocked, "supply").some((s) => s.to === sentry.id && s.stock === "mounts")).toBe(true);
    expect(of(restocked, "building").filter((b) => b.what === "loaded")).toHaveLength(1);
  });

  test("wrecked whole, it bursts: a blast where it stood, for whoever stands near", () => {
    const { sim, sentry } = scene();
    const near = addAt(sim, 21.9, 14.5, { team: 0 });
    const far = addAt(sim, 26.5, 14.5, { team: 0 });
    runTicks(sim, 1);
    sim.dispatch(debugAction("build.hurt", sentry.id, 100000));
    const log = sim.log;
    expect(log.filter((e) => e.type === "buildingWrecked")).toHaveLength(1);
    expect(log.filter((e) => e.type === "explode")).toMatchObject([{ item: "flame-sentry", def: "flame-sentry", x: 20.5, y: 14.5 }]);
    expect(ruins(sim)).toHaveLength(1);
    expect(near.hp).toBeLessThan(100);
    expect(far.hp).toBe(100);
  });
});
