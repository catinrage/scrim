/**
 * The Rime Flask (Arcana, batch 2: sim/content/arcana/elements.ts; client/looks/arcana/elements.ts): a grenade that
 * breaks where it lands and freezes a pool of ground there, spreading as a Molotov's fire does — never past a wall.
 * On it soldiers slide (they cannot stop at once or counter-strafe), grenades skid on, fires go out; a blast breaks
 * half of it up; it chills nobody. Its sheet is stamped into the snow layer (frost stamps, a stamp a flooded tile),
 * rime creeping at its rim, and it sounds its glass and the ground freezing over.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { FrameBuilder } from "../src/client/frame-builder";
import { ICE_STAMP_REACH, iceStamps } from "../src/client/frost-stamps";
import { lookOf } from "../src/client/looks";
import { areaLookOf } from "../src/client/looks/area-looks";
import { createPost } from "../src/client/post";
import { areasSystem } from "../src/client/systems/areas";
import { groundStampsSystem } from "../src/client/systems/arcana/ground-stamps";
import { cryoSystem } from "../src/client/systems/cryo-fx";
import { FROST_FADE, frostLeft, frostStored, stampValue, stepFrostClock, waterLeft } from "../src/render/melt-layout";
import type { MeltStamp } from "../src/render/frame";
import type { AreaEntity } from "../src/sim/areas/area";
import { floodHas } from "../src/sim/areas/flood";
import { gripAt } from "../src/sim/areas/ground";
import { BUTTON, type Command } from "../src/sim/command";
import { AREAS, ITEMS, PROJECTILES } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { heard, soundProblems } from "./arcana-audio-kit";
import { harness } from "./effects-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { addCloud, addGrenade, areas } from "./world-fixtures";

const FLASK = "rime-flask";
const ICE = "rime-ice";

/** An open yard (x 1–24, y 1–6) south of a 2.2 m wall (row 7) with a crate in it, a corridor beyond the wall (y 8–9). */
const YARD_DEF: MapDef = {
  id: "test-rime-yard",
  name: "Rime yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.......................H",
    "H........................H",
    "H...............x........H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H########################H",
    "H.......................BH",
    "H........................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
const YARD = parseMap(YARD_DEF);

const make = (rules: Partial<SimRules> = {}, seed = 5): Sim => new Sim(YARD, { seed, rules: { botsAi: false, infiniteAmmo: true, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const iceOf = (sim: Sim): AreaEntity | undefined => areas(sim).find((a) => a.def === ICE);

/** `s` throws `item` along `aim` at a point `dist` m out: the pin held 0.3 s, then let go. The throw's log. */
function throwAt(sim: Sim, s: Soldier, item: string, aim: number, dist: number): Logged[] {
  arm(sim, s, item);
  const c: Partial<Command> = { aimAngle: aim, aimDist: dist };
  const log = runTicks(sim, ticks(0.3), () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })]]));
  return [...log, ...runTicks(sim, 1, () => new Map([[s.id, cmd(c)]]))];
}

describe("the Rime Flask's numbers", () => {
  test("an Arcana grenade whose flask breaks at its first contact and leaves a pool of ice with 8 % of the floor's grip", () => {
    const item = ITEMS.get(FLASK);
    expect(item).toMatchObject({ name: "Rime Flask", category: "grenade", fire: { kind: "throw", projectile: FLASK } });
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot).toBeUndefined();
    expect(PROJECTILES.get(FLASK)).toMatchObject({ motion: "bounce", fuse: -1, trigger: "impact", payload: { kind: "area", area: ICE } });
    const ice = AREAS.get(ICE);
    expect(ice).toMatchObject({ radius: 3.2, duration: 14, swell: 1.4, fade: 3, pool: true, grip: 0.08, thaw: { blast: 0.5 } });
    expect(ice.smothers).toEqual([{ area: "fire", rate: 6 }, { area: "fire-patch", rate: 8 }]);
    // It freezes the ground, not bodies: no status of its own (the freeze grenade's frost chills).
    expect(ice.apply).toBeUndefined();
    expect(AREAS.get("frost").grip).toBeUndefined();
  });
});

describe("thrown, it freezes the ground where it lands", () => {
  test("it breaks at the cursor and its ice runs out from there over 1.4 s, its thrower's", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const thrown = of(throwAt(sim, s, FLASK, 0, 8), "throw")[0]!;
    const log = runTicks(sim, ticks(1));
    const started = of(log, "area").find((e) => e.def === ICE)!;
    expect(started).toMatchObject({ owner: s.id, item: FLASK, sourceId: thrown.grenadeId, radius: 3.2, duration: 14 });
    expect(Math.hypot(started.x - (s.x + 8), started.y - s.y)).toBeLessThan(0.6);
    expect(of(log, "entityEnd").find((e) => e.entityId === thrown.grenadeId)?.reason).toBe("went-off");
    const ice = iceOf(sim)!;
    // Half way through its spread (0.7 s): the ground at its heart is ice, the ground 2.9 m out not yet.
    runTicks(sim, ticks(0.7) - (sim.state.tick - started.at));
    expect(gripAt(sim, ice.x + 0.3, ice.y)).toBeCloseTo(0.08, 9);
    expect(gripAt(sim, ice.x + 2.9, ice.y)).toBe(1);
    runTicks(sim, ticks(0.8));
    expect(gripAt(sim, ice.x + 2.9, ice.y)).toBeCloseTo(0.08, 9);
    expect(gripAt(sim, ice.x + 3.4, ice.y)).toBe(1);
  });

  test("never past a wall, nor onto a crate: the pool's flood, as a Molotov's", () => {
    const sim = make();
    const ice = addCloud(sim, { def: ICE, x: 10.5, y: 5.6, age: 2 });
    expect(gripAt(sim, 10.5, 6.4)).toBeCloseTo(0.08, 9);
    for (let x = 8; x <= 13; x++) {
      expect(floodHas(ice.flood, x, 7)).toBe(false);
      expect(floodHas(ice.flood, x, 8)).toBe(false);
      expect(gripAt(sim, x + 0.5, 8.4)).toBe(1);
    }
    const onCrate = addCloud(sim, { def: ICE, x: 15.5, y: 3.5, age: 2 });
    expect(floodHas(onCrate.flood, 16, 3)).toBe(false);
    expect(floodHas(onCrate.flood, 15, 3)).toBe(true);
  });

  test("it lies 14 s and its grip comes back over its last 3", () => {
    const sim = make();
    addCloud(sim, { def: ICE, x: 10.5, y: 3.5, age: 2 });
    runTicks(sim, ticks(8.9));
    expect(gripAt(sim, 10.5, 3.5)).toBeCloseTo(0.08, 9);
    runTicks(sim, ticks(1.6));
    const thin = gripAt(sim, 10.5, 3.5);
    expect(thin).toBeGreaterThan(0.4);
    expect(thin).toBeLessThan(0.7);
    const log = runTicks(sim, ticks(1.6));
    expect(of(log, "areaEnd").find((e) => e.def === ICE)?.reason).toBe("expired");
    expect(gripAt(sim, 10.5, 3.5)).toBe(1);
  });
});

describe("on the ice", () => {
  test("a soldier at a run slides on three metres where a dry floor stops it in a quarter of one, and cannot counter-strafe", () => {
    const slide = (iced: boolean, counter: boolean): { dist: number; time: number } => {
      const sim = make();
      if (iced) addCloud(sim, { def: ICE, x: 9.5, y: 3.5, age: 2 });
      const s = addAt(sim, 2.5, 3.5, { primary: null });
      // Up to speed on the dry yard, onto the sheet (its rim at 6.3), then let go — or the opposite key.
      runTicks(sim, ticks(1.1), () => new Map([[s.id, cmd({ moveX: 1 })]]));
      expect(s.x).toBeGreaterThan(6.6);
      expect(s.vx).toBeGreaterThan(4.5);
      const x0 = s.x;
      let n = 0;
      while (s.vx > 0 && n++ < 600) runTicks(sim, 1, () => (counter ? new Map([[s.id, cmd({ moveX: -1 })]]) : new Map()));
      return { dist: s.x - x0, time: n * TICK_DT };
    };
    const dry = slide(false, false);
    const ice = slide(true, false);
    expect(dry.dist).toBeLessThan(0.3);
    expect(ice.dist).toBeGreaterThan(2.5);
    expect(ice.dist).toBeLessThan(3.5);
    expect(ice.time).toBeGreaterThan(1);
    // The opposite key: a dry run is stopped in a twentieth of a second; on ice it takes over half a second and 1.5 m.
    const dryCounter = slide(false, true);
    const iceCounter = slide(true, true);
    expect(dryCounter.time).toBeLessThan(0.08);
    expect(iceCounter.time).toBeGreaterThan(0.5);
    expect(iceCounter.dist).toBeGreaterThan(1.3);
  });

  test("a grenade rolling over it skids on: across the sheet and out, three times as far as on the dry yard", () => {
    const roll = (iced: boolean): number => {
      const sim = make();
      if (iced) addCloud(sim, { def: ICE, x: 8.5, y: 3.5, age: 2 });
      const g = addGrenade(sim, "he", 8.5, 3.5, { vx: 5, fuse: 30 });
      const log = runTicks(sim, ticks(6));
      expect(of(log, "rest")).toHaveLength(1);
      return g.x - 8.5;
    };
    const dry = roll(false);
    const ice = roll(true);
    // Sand stops 5 m/s in 1.6 m; the sheet lets it run its 3.2 m at 8 % of that, and the sand beyond stops what is left.
    expect(dry).toBeGreaterThan(1.3);
    expect(dry).toBeLessThan(1.8);
    expect(ice).toBeGreaterThan(4);
    expect(ice).toBeLessThan(5);
  });

  test("it chills and hurts nobody: a soldier standing on it for its whole life has no status and all its health", () => {
    const sim = make();
    const s = addAt(sim, 10.5, 3.5, { team: 1 });
    addCloud(sim, { def: ICE, x: 10.5, y: 3.5, owner: -1 });
    const log = runTicks(sim, ticks(15));
    expect(of(log, "status").filter((e) => e.targetId === s.id)).toEqual([]);
    expect(s.hp).toBe(100);
  });
});

describe("ice and fire", () => {
  test("a flask thrown onto a Molotov's burning pool puts it out", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    throwAt(sim, s, "molotov", 0, 8);
    runTicks(sim, ticks(1.5));
    const fire = areas(sim).find((a) => a.def === "fire")!;
    expect(fire).toBeDefined();
    throwAt(sim, s, FLASK, 0, 8);
    const log = runTicks(sim, ticks(2));
    expect(of(log, "areaEnd").find((e) => e.areaId === fire.id)?.reason).toBe("smothered");
    expect(iceOf(sim)).toBeDefined();
  });

  test("a Molotov thrown onto the ice does not catch: its pool is out within a moment, the ice all but whole", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const ice = addCloud(sim, { def: ICE, x: 11.5, y: 3.5, age: 2 });
    throwAt(sim, s, "molotov", 0, 8);
    const log = runTicks(sim, ticks(1.5));
    const fire = of(log, "area").find((e) => e.def === "fire")!;
    const out = of(log, "areaEnd").find((e) => e.areaId === fire.areaId)!;
    expect(out.reason).toBe("smothered");
    expect((out.at - fire.at) * TICK_DT).toBeLessThan(0.6);
    expect(ice.strength).toBe(1);
  });

  test("a fire out of its reach burns on; a flamethrower's patch it lies under goes out", () => {
    const sim = make();
    addCloud(sim, { def: ICE, x: 6.5, y: 3.5, age: 2 });
    const far = addCloud(sim, { def: "fire", x: 20.5, y: 3.5, age: 1 });
    const patch = addCloud(sim, { def: "fire-patch", x: 7.5, y: 3.5, age: 0.3 });
    const log = runTicks(sim, ticks(1));
    expect(far.dead).toBe(false);
    expect(far.strength).toBe(1);
    expect(of(log, "areaEnd").find((e) => e.areaId === patch.id)?.reason).toBe("smothered");
  });

  test("a blast in it breaks half of it up: the grip half back; a second one, all of it", () => {
    const sim = make();
    const ice = addCloud(sim, { def: ICE, x: 10.5, y: 3.5, age: 2 });
    addGrenade(sim, "he", 10.8, 3.5, { resting: true });
    runTicks(sim, 5);
    expect(ice.strength).toBeCloseTo(0.5, 1);
    expect(gripAt(sim, 10.5, 3.5)).toBeCloseTo(1 + (0.08 - 1) * ice.strength, 9);
    addGrenade(sim, "he", 10.8, 3.5, { resting: true });
    const log = runTicks(sim, 5);
    expect(of(log, "areaEnd").find((e) => e.areaId === ice.id)?.reason).toBe("melted");
  });
});

describe("the same throws on the same seed", () => {
  test("play out the same, tick for tick", () => {
    const play = (): string[] => {
      const sim = make({}, 21);
      const a = addAt(sim, 3.5, 3.5, { team: 0 });
      const b = addAt(sim, 12.5, 3.5, { team: 1 });
      const hashes: string[] = [];
      throwAt(sim, a, FLASK, 0.02, 8);
      for (let i = 0; i < ticks(6); i++) {
        sim.step(new Map([[b.id, cmd({ moveX: i % 128 < 64 ? 1 : -1, moveY: 0.3 })]]));
        hashes.push(String(sim.stateHash()));
      }
      return hashes;
    };
    expect(play()).toEqual(play());
  });
});

// ------------------------------------------------------------------ its looks

function setup() {
  const h = harness({ map: YARD_DEF, players: false, glow: 4000, lit: 4000 });
  const systems = [areasSystem(), cryoSystem(), groundStampsSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      h.ctx.sim.step(new Map());
      for (const s of systems) s.update?.(h.ctx, h.frame(TICK_DT));
      h.ctx.lit.update(TICK_DT);
      h.ctx.glow.update(TICK_DT);
    }
  };
  return { h, build, run };
}

describe("the Rime Flask's looks", () => {
  test("a look of its own: the flask's model and icon, a crack of cold where it lands, its glass and the sheet setting as its sound", () => {
    const look = lookOf(FLASK)!;
    expect(look).toMatchObject({ model: FLASK, hold: "grenade", fire: "throw", icon: FLASK, sound: { shatter: "ice", bounce: "solid" } });
    expect(look.elements!.crack).toBeDefined();
    expect(look.grenade!.burst).toBeUndefined();
    const area = areaLookOf(ICE);
    expect(area.ice).toEqual({ reach: 1 });
    // The freeze grenade's ground, thinner: its feathers kept to the rim, a mist a third as thick and as high.
    const frost = areaLookOf("frost").frost!;
    expect(area.frost!.fringe).toBe(1);
    expect(area.frost!.opacity).toBeLessThan(frost.opacity / 2);
    expect(area.frost!.top).toBeLessThan(frost.top / 2);
    expect(frost.fringe).toBeUndefined();
    expect(areaLookOf("frost").ice).toBeUndefined();
  });

  test("its sheet is stamped into the snow layer: a stamp a flooded tile within its disc, none past the wall, as whole as it is", () => {
    const sim = make();
    const ice = addCloud(sim, { def: ICE, x: 10.5, y: 5.6, age: 3 });
    const stamps: MeltStamp[] = [];
    const n = iceStamps(ice, 1, stamps);
    expect(n).toBe(stamps.length);
    // The disc's tiles on its own side of the wall (y < 7): about half a disc of 3.2 m and its rim.
    expect(n).toBeGreaterThan(18);
    expect(n).toBeLessThan(40);
    for (const s of stamps) {
      expect(s.melt).toBe(1);
      // Every stamp lies on the flood, ends at the disc's rim, and reaches no further than a wall is thick.
      expect(floodHas(ice.flood, Math.floor(s.x), Math.floor(s.y))).toBe(true);
      expect(Math.hypot(s.x - ice.x, s.y - ice.y) + s.r).toBeLessThanOrEqual(3.2 + 1e-9);
      expect(s.y + s.r).toBeLessThan(8);
      expect(s.r).toBeLessThanOrEqual(ICE_STAMP_REACH);
    }
    // Every flooded tile well inside the disc is whole under its own stamp or a neighbour's (the map's max).
    const at = (x: number, y: number): number => Math.max(...stamps.map((s) => frostLeft(stampValue(0, s.melt, Math.hypot(x - s.x, y - s.y), s.r), 0)));
    for (let ty = 3; ty <= 6; ty++) for (let tx = 9; tx <= 11; tx++) expect({ tx, ty, ice: at(tx + 0.5, ty + 0.5) }).toEqual({ tx, ty, ice: 1 });
    expect(at(10, 5)).toBeGreaterThan(0.95);
    // Half broken up, its stamps are half as whole; spreading, they cover what it has reached.
    ice.strength = 0.5;
    const half: MeltStamp[] = [];
    iceStamps(ice, 1, half);
    expect(half.every((s) => s.melt === 0.5)).toBe(true);
    const young = addCloud(sim, { def: ICE, x: 18.5, y: 3.5, age: 0.35 });
    const few: MeltStamp[] = [];
    expect(iceStamps(young, 1, few)).toBeLessThan(n);
    for (const s of few) expect(Math.hypot(s.x - young.x, s.y - young.y) + s.r).toBeLessThanOrEqual(3.2 * Math.sqrt(0.35 / 1.4) + 1e-9);
  });

  test("the frame carries its stamps and says frost lies, while it lasts and until it has thinned away after", () => {
    const { h, build, run } = setup();
    expect(build().melt).toMatchObject({ frostAny: false, frost: [] });
    const ice = addCloud(h.ctx.sim, { def: ICE, x: 10.5, y: 3.5 });
    run(1.5);
    let view = build();
    expect(view.melt!.frostAny).toBe(true);
    expect(view.melt!.frost!.length).toBeGreaterThan(20);
    expect(view.melt!.frostClock).toBeCloseTo(1.5 / FROST_FADE, 6);
    // Rime creeping round it and a thin mist over it (the frost's ground), and no heat stamp: it melts no snow.
    expect(view.frosts).toHaveLength(1);
    expect(view.frosts![0]!.fringe).toBe(1);
    expect(view.gases).toHaveLength(1);
    expect(view.melt!.stamps).toEqual([]);
    h.ctx.sim.dispatch({ type: "debug", op: "areas.clear", args: [ICE] });
    expect(ice.dead || !areas(h.ctx.sim).includes(ice)).toBe(true);
    // (Twice the fade: the longest anything stamped lasts — a pool of water draining, then drying.)
    run(FROST_FADE * 2 - 0.5);
    view = build();
    expect(view.melt).toMatchObject({ frostAny: true, frost: [], frostWipe: false });
    // Nothing lies any more: the channel is wiped once and the clock starts again.
    run(1);
    expect(build().melt).toMatchObject({ frostAny: false, frostWipe: true });
    const later = build().melt!;
    expect(later.frostWipe).toBe(false);
    expect(later.frostClock!).toBeLessThan(1 / FROST_FADE);
  });

  test("the frost clock: a stamp is whole while it is laid, and gone FROST_FADE s after the last time", () => {
    let clock = 2.5;
    const laid = frostStored(clock, 1);
    expect(laid).toBe(stampValue(clock, 1, 0, 1));
    expect(frostLeft(laid, clock)).toBe(1);
    clock = stepFrostClock(clock, FROST_FADE / 2);
    expect(frostLeft(laid, clock)).toBeCloseTo(0.5, 9);
    clock = stepFrostClock(clock, FROST_FADE / 2);
    expect(frostLeft(laid, clock)).toBe(0);
    // Laid again every frame, it stays whole (the map keeps the larger).
    expect(frostLeft(Math.max(laid, frostStored(clock, 1)), clock)).toBe(1);
    // Frost is stored above zero: it is no water, and a texel nothing was laid on is neither.
    expect(waterLeft(laid, 2.5)).toBe(0);
    expect([frostLeft(0, clock), waterLeft(0, clock)]).toEqual([0, 0]);
  });

  test("where it lands it cracks open — a flash, shards and crystals — and sounds its glass and the ground freezing over", () => {
    const { h, build } = setup();
    const lit0 = h.ctx.lit.count;
    h.ctx.sim.dispatch({ type: "debug", op: "areas.start", args: [ICE, 10.5, 3.5, -1] });
    // (Started by hand it is its own definition's item: no look, no crack.)
    expect(h.ctx.lit.count).toBe(lit0);
    h.emit("area", { areaId: 9999, def: ICE, item: FLASK, sourceId: -1, owner: -1, x: 12.5, y: 3.5, radius: 3.2, duration: 14 });
    const L = lookOf(FLASK)!.elements!.crack!;
    expect(h.ctx.lit.count - lit0).toBe(L.shards + L.puffs);
    expect(build().lights.some((l) => Math.hypot(l.x - 12.5, l.y - 3.5) < 1e-9 && l.color[2] > l.color[0])).toBe(true);
    const world: CueWorld = { localId: -1, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0.5 };
    const cues: Cue[] = [];
    cuesFor({ type: "area", areaId: 1, def: ICE, item: FLASK, sourceId: -1, owner: -1, x: 12.5, y: 3.5, radius: 3.2, duration: 14 }, world, cues);
    expect(cues.map((c) => [c.name, c.variant, c.weapon])).toEqual([["frost", "freeze", FLASK]]);
    // The sound itself (a core that only writes down what is scheduled): the glass, then a run of cracks slowing as
    // the sheet sets — a dozen and more sources over a second and a half.
    expect(soundProblems("frost", { variant: "freeze", gain: 1 })).toEqual([]);
    const sources = heard("frost", { variant: "freeze", gain: 1 });
    expect(sources.length).toBeGreaterThan(40);
    expect(Math.max(...sources.map((x) => x.at))).toBeGreaterThan(0.9);
  });
});
