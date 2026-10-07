/**
 * The Gale Fan (Arcana, batch 2: sim/content/arcana/elements.ts; client/looks/arcana/elements.ts): a sidearm whose
 * Fire beats a cone of wind (the `gust` behaviour, sim/items/gust.ts) that pushes soldiers, grenades and weapons
 * lying loose, and — the push that areas obey, sim/areas/push.ts — blows clouds along and fans fires.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { FrameBuilder } from "../src/client/frame-builder";
import { FIRE_STYLES, ICONS, lookOf } from "../src/client/looks";
import { MODELS } from "../src/client/looks/models";
import { LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { gustFxSystem } from "../src/client/systems/arcana/gust-fx";
import { wetness } from "../src/sim/areas/apply";
import type { AreaEntity } from "../src/sim/areas/area";
import { gripAt } from "../src/sim/areas/ground";
import { PUSH, pushShare } from "../src/sim/areas/push";
import { BUTTON } from "../src/sim/command";
import { AREAS, CATEGORIES, ITEMS } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { statusOf } from "../src/sim/damage/status";
import { hasBehaviour } from "../src/sim/items/behaviours";
import type { GustAction } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import { InertContext, predictSoldier } from "../src/sim/predict";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { heard, soundProblems } from "./arcana-audio-kit";
import { harness } from "./effects-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { addCloud, addGrenade, addPickup } from "./world-fixtures";

const FAN = "gale-fan";
const E = 0;

/** A yard (x 1–30, y 1–9): open sand, a 2.2 m wall standing in it (x 12, y 4–6) and a low block (x 20, y 2). */
const YARD_DEF: MapDef = {
  id: "test-gale-yard",
  name: "Gale yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.............................H",
    "H...................n..........H",
    "H..............................H",
    "H...........#..................H",
    "H...........#..................H",
    "H...........#..................H",
    "H..............................H",
    "H..............................H",
    "H.............................BH",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
const YARD = parseMap(YARD_DEF);

/** Still air: what moves an area in these tests is the fan (the wind's own drift is its own test). */
const make = (rules: Partial<SimRules> = {}, seed = 5): Sim => new Sim(YARD, { seed, rules: { botsAi: false, windX: 0, windY: 0, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const beat = (): GustAction => ITEMS.get(FAN).fire as GustAction;

/** A fanner at (x, y) facing `aim` with the fan drawn. */
function fanner(sim: Sim, x: number, y: number, aim = E): Soldier {
  const s = addAt(sim, x, y, { team: 0, aim });
  arm(sim, s, FAN);
  s.drawTimer = 0;
  return s;
}

/** One beat from `s` (a press, then let go) and `after` s on. */
function fan(sim: Sim, s: Soldier, after = 0, aim = s.aim): Logged[] {
  const c = { aimAngle: aim, aimDist: 5 };
  return [...runTicks(sim, 1, () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })]])), ...runTicks(sim, ticks(after), () => new Map([[s.id, cmd(c)]]))];
}

describe("the Gale Fan's numbers", () => {
  test("an Arcana sidearm whose Fire is a gust: a cone 0.6 rad either side and 8 m long, 75 beats a minute, nothing spent", () => {
    const item = ITEMS.get(FAN);
    expect(item).toMatchObject({ name: "Gale Fan", category: "secondary", droppable: true });
    expect(CATEGORIES.get(item.category).key).toBe("2");
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot).toBeUndefined();
    expect(item.ammo).toBeUndefined();
    expect(beat()).toEqual({ kind: "gust", trigger: { press: "hold", rpm: 75 }, arc: 0.6, length: 8, push: 15, loose: 10, areas: 5 });
    expect(hasBehaviour("gust")).toBe(true);
    // What takes a push is an area's own to say: clouds drift, a Molotov's pool spreads; ice and water do neither.
    expect([AREAS.get("smoke").drift, AREAS.get("gas").drift].every((d) => d !== undefined)).toBe(true);
    expect(AREAS.get("fire").spread).toBeDefined();
    for (const id of ["rime-ice", "tide-pool"]) expect({ id, moves: AREAS.get(id).drift !== undefined || AREAS.get(id).spread !== undefined }).toEqual({ id, moves: false });
  });
});

describe("a beat of the fan", () => {
  test("soldiers in its cone are shoved away, harder the nearer — friend or foe, unhurt; none behind it, beside it or past its reach", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    const near = addAt(sim, 7, 8.5, { team: 1 });
    const mid = addAt(sim, 10, 8.5, { team: 1 });
    const friend = addAt(sim, 8.5, 7.6, { team: 0 });
    const behind = addAt(sim, 3.5, 8.5, { team: 1 });
    const beside = addAt(sim, 6.5, 5.5, { team: 1 });
    const far = addAt(sim, 14.5, 8.5, { team: 1 });
    const all = [near, mid, friend, behind, beside, far];
    const before = all.map((b) => ({ x: b.x, y: b.y }));
    const log = fan(sim, s);
    expect(of(log, "gust")).toHaveLength(1);
    expect(of(log, "gust")[0]).toMatchObject({ soldierId: s.id, item: FAN, x: 5.5, y: 8.5, angle: 0, arc: 0.6, length: 8, soldiers: 3, loose: 0, areas: 0 });
    // At once: a velocity away from the fanner, by its share of the cone.
    expect(near.vx).toBeGreaterThan(10);
    expect(mid.vx).toBeGreaterThan(4);
    expect(mid.vx).toBeLessThan(near.vx);
    expect(friend.vx).toBeGreaterThan(3);
    expect(friend.vy).toBeLessThan(0);
    runTicks(sim, ticks(1));
    const moved = all.map((b, i) => Math.hypot(b.x - before[i]!.x, b.y - before[i]!.y));
    // The nearest two metres or so (15 m/s less its distance's share: the floor brakes it at 52 m/s²), the next half a metre.
    expect(moved[0]!).toBeGreaterThan(1.2);
    expect(moved[0]!).toBeLessThan(2.3);
    expect(moved[1]!).toBeGreaterThan(0.25);
    expect(moved[1]!).toBeLessThan(moved[0]!);
    expect(moved[2]!).toBeGreaterThan(0.1);
    expect(moved.slice(3)).toEqual([0, 0, 0]);
    expect(s.x).toBe(5.5);
    for (const b of all) expect({ id: b.id, hp: b.hp }).toEqual({ id: b.id, hp: 100 });
    expect(of(log, "hit")).toEqual([]);
  });

  test("a wall stops the wind: who stands behind one is not moved", () => {
    const sim = make();
    const s = fanner(sim, 9.5, 5.5);
    const walled = addAt(sim, 14.5, 5.5, { team: 1 });
    const open = addAt(sim, 11.2, 7.6, { team: 1 });
    const log = fan(sim, s, 0, 0.35);
    expect(walled.vx).toBe(0);
    expect(open.vx).toBeGreaterThan(1);
    expect(of(log, "gust")[0]!.soldiers).toBe(1);
  });

  test("held, it beats 75 times a minute: one every 0.8 s", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    const log = runTicks(sim, ticks(2.5), () => new Map([[s.id, cmd({ aimAngle: E, buttons: BUTTON.Fire })]]));
    const beats = of(log, "gust");
    expect(beats).toHaveLength(4);
    // (0.8 s is 51.2 ticks: the beats fall on the tick after.)
    expect(beats[1]!.at - beats[0]!.at).toBe(52);
    expect(beats[3]!.at - beats[0]!.at).toBeLessThanOrEqual(Math.ceil(2.4 / TICK_DT) + 1);
  });

  test("a grenade lying in the cone is thrown along it, one in the air knocked off its way; a weapon on the floor slides off", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    const lying = addGrenade(sim, "he", 7.5, 8.5, { fuse: 3, resting: true });
    const flying = addGrenade(sim, "he", 8.5, 8.2, { fuse: 3, z: 1.2, vx: -6, vy: 0, vz: 1 });
    const out = addGrenade(sim, "he", 7.5, 3.5, { fuse: 3, resting: true });
    const gun = addPickup(sim, "carbine", 8, 9);
    const log = fan(sim, s);
    expect(of(log, "gust")[0]).toMatchObject({ loose: 3 });
    expect(of(log, "push").map((p) => `${p.targetKind} ${p.targetId} ${p.grenadeId}`).sort()).toEqual([`drop ${gun.id} -1`, `grenade ${lying.id} -1`, `grenade ${flying.id} -1`].sort());
    expect(lying.resting).toBe(false);
    expect(lying.vx).toBeGreaterThan(6);
    expect(lying.vz).toBeGreaterThan(1.5);
    // It was coming at the fanner at 6 m/s: now it is going away.
    expect(flying.vx).toBeGreaterThan(0);
    expect(out.resting).toBe(true);
    runTicks(sim, ticks(1.5));
    expect(lying.x).toBeGreaterThan(10.5);
    expect(gun.x).toBeGreaterThan(9);
    expect(out.x).toBe(7.5);
  });
});

describe("a beat predicted", () => {
  test("a client taking its own beat on its replica announces the gust — what it would move — and moves nothing: the shoves are the server's", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    const foe = addAt(sim, 7, 8.5, { team: 1 });
    const smoke = addCloud(sim, { def: "smoke", x: 9, y: 8.5, age: 4 });
    const lying = addGrenade(sim, "he", 7.5, 8.2, { fuse: 3, resting: true });
    const ctx = new InertContext(sim);
    expect(predictSoldier(ctx, s.id, cmd({ aimAngle: E, aimDist: 5, buttons: BUTTON.Fire }), sim.state.tick + 1, true)).toBe(true);
    expect(ctx.events.find((e) => e.type === "gust")).toMatchObject({ soldierId: s.id, soldiers: 1, loose: 1, areas: 1 });
    expect(ctx.events.some((e) => e.type === "push")).toBe(false);
    expect([foe.vx, smoke.vx, lying.vx, lying.resting]).toEqual([0, 0, 0, true]);
    // The wielder's own hands did beat: its cooldown runs.
    expect(s.fireCooldown).toBeGreaterThan(0.7);
  });
});

describe("the push that areas obey", () => {
  /** A cloud of `def` at (x, y), `age` s old. */
  const cloud = (sim: Sim, def: string, x: number, y: number, age = 4): AreaEntity => addCloud(sim, { def, x, y, age });

  test("a smoke cloud is blown along the aim: 2.6 m a beat from its edge, less further off, and it settles there", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    // Its edge at the fanner (3.5 m radius): the whole push.
    const smoke = cloud(sim, "smoke", 9, 8.5);
    const log = fan(sim, s);
    expect(of(log, "gust")[0]).toMatchObject({ areas: 1 });
    // (Its first tick of being carried is behind it already: the areas step after the hands.)
    expect(smoke.vx).toBeCloseTo(5 * PUSH.keep, 6);
    expect(smoke.vy).toBeCloseTo(0, 9);
    runTicks(sim, ticks(3));
    expect(smoke.x - 9).toBeGreaterThan(2.4);
    expect(smoke.x - 9).toBeLessThan(2.7);
    expect(smoke.y).toBe(8.5);
    expect([smoke.vx, smoke.vy]).toEqual([0, 0]);
    // A second beat from further off (its edge is now 2.6 m away): about two thirds of that.
    fan(sim, s);
    const at = smoke.x;
    runTicks(sim, ticks(3));
    expect(smoke.x - at).toBeGreaterThan(1.3);
    expect(smoke.x - at).toBeLessThan(2.2);
  });

  test("blown back the way it came, or aside: the cone's own way, wherever in the cloud the fanner stands", () => {
    const sim = make();
    const s = fanner(sim, 20.5, 6.5, Math.PI / 2);
    // He stands inside it, its heart behind his shoulder: it still goes the way he fans.
    const smoke = cloud(sim, "smoke", 20, 6);
    fan(sim, s, 2);
    expect(smoke.y - 6).toBeGreaterThan(2);
    // (Straight along his facing — a turn on the grid the sim holds an aim to: a hair off the pole, sim/command.ts.)
    expect(Math.abs(smoke.x - 20)).toBeLessThan(1e-4);
  });

  test("never through a wall: a cloud pushed at one stops against it, and one behind a wall is not pushed at all", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 5.5);
    const smoke = cloud(sim, "smoke", 9, 5.5);
    const hidden = cloud(sim, "gas", 16.8, 5.5);
    for (let i = 0; i < 6; i++) fan(sim, s, 0.8);
    runTicks(sim, ticks(2));
    // The wall stands at x 12–13 (y 4–6): the cloud's heart never enters it.
    expect(smoke.x).toBeGreaterThan(10.5);
    expect(smoke.x).toBeLessThan(12);
    expect(hidden.x).toBe(16.8);
    expect(pushShare(sim, hidden, { x: 5.5, y: 5.5, z: 1, angle: 0, arc: 0.6, length: 8, speed: 5 })).toBe(0);
  });

  test("gas and a freezing vapour go with it; ice, water and a flare hold their ground", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    const moving = ["gas", "frost"].map((def, i) => cloud(sim, def, 9, 8.5 - i * 0.01, 3));
    const held = ["rime-ice", "tide-pool", "flare"].map((def) => cloud(sim, def, 8, 8.5, 1));
    const log = fan(sim, s, 2);
    expect(of(log, "gust")[0]!.areas).toBe(2);
    for (const a of moving) expect({ def: a.def, moved: a.x - 9 > 1.5 }).toEqual({ def: a.def, moved: true });
    for (const a of held) expect({ def: a.def, x: a.x, vx: a.vx }).toEqual({ def: a.def, x: 8, vx: 0 });
  });

  test("on top of the wind: a cloud drifting on a breeze drifts on while the push carries it", () => {
    const calm = make();
    const windy = make({ windX: 0, windY: 4 });
    const xs: number[] = [];
    const ys: number[] = [];
    for (const sim of [calm, windy]) {
      const s = fanner(sim, 5.5, 4.5);
      const gas = cloud(sim, "gas", 9, 4.5, 3);
      fan(sim, s, 2);
      xs.push(gas.x);
      ys.push(gas.y);
    }
    // The same push along x; the breeze (toward +y) carries the windy one down as well.
    // (To a few centimetres: the breeze gusts, and a gust has a little of every direction in it.)
    expect(Math.abs(xs[1]! - xs[0]!)).toBeLessThan(0.05);
    expect(ys[0]!).toBe(4.5);
    expect(ys[1]! - 4.5).toBeGreaterThan(0.5);
  });

  test("a burning pool is fanned: it leans downwind, flares up, spreads out to its reach and burns on", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    const fire = addCloud(sim, { def: "fire", x: 8, y: 8.5, age: 2, strength: 0.6 });
    const patch = addCloud(sim, { def: "fire-patch", x: 7, y: 8.9, age: 0.5 });
    const def = AREAS.get("fire");
    const log = fan(sim, s);
    expect(of(log, "gust")[0]!.areas).toBe(1);
    // A full push (its edge is at the fanner): a third of the wind's speed, half a metre wider, its strength back up,
    // 0.6 s of its life given back (less the tick that has passed).
    expect(fire.vx).toBeCloseTo(5 * PUSH.lean * PUSH.keep, 6);
    expect(fire.radius).toBeCloseTo(def.radius + PUSH.grow, 9);
    expect(fire.strength).toBeCloseTo(0.9, 9);
    expect(fire.age).toBeCloseTo(2 - PUSH.feed + TICK_DT, 9);
    runTicks(sim, ticks(2));
    expect(fire.x - 8).toBeGreaterThan(0.8);
    expect(fire.x - 8).toBeLessThan(1);
    // Beat after beat it reaches no further than its spread allows (1.3 × its radius), and each gives it back up to
    // 0.6 s of the 0.8 between two: 7 s on — when it would have burnt out, 2 s old as it was — it still burns.
    for (let i = 0; i < 6; i++) fan(sim, s, 0.8);
    expect(fire.radius).toBeCloseTo(def.radius * def.spread!.reach, 9);
    expect(sim.state.time).toBeGreaterThan(def.duration - 2 + 1.8);
    expect(fire.dead).toBeFalsy();
    expect(fire.age).toBeLessThan(def.duration - 1);
    // One new, fanned: never younger than new.
    const fresh = addCloud(sim, { def: "fire", x: 7.5, y: 8.5, age: 0.1 });
    fan(sim, s);
    expect(fresh.age).toBeCloseTo(TICK_DT, 9);
    // A patch of flames does not spread: it is not fanned.
    expect([patch.vx, patch.x]).toEqual([0, 7]);
  });
});

describe("the elements together", () => {
  test("a fire fanned onto a soldier sets him burning: the fan moves fire", () => {
    const burnt = (fanned: boolean): boolean => {
      const sim = make();
      const s = fanner(sim, 5.5, 8.5);
      addCloud(sim, { def: "fire", x: 8, y: 8.5, age: 1, owner: s.id, team: 0 });
      // He stands 3.4 m past its heart, out of its 2.5 m.
      const foe = addAt(sim, 11.4, 8.5, { team: 1 });
      const log: Logged[] = [];
      for (let i = 0; i < 2; i++) log.push(...(fanned ? fan(sim, s, 0.8) : runTicks(sim, ticks(0.8) + 1)));
      const caught = of(log, "status").some((e) => e.targetId === foe.id && e.status === "burning");
      expect(caught).toBe(statusOf(foe, "burning") !== undefined || !foe.alive);
      return caught;
    };
    expect(burnt(false)).toBe(false);
    expect(burnt(true)).toBe(true);
  });

  test("a soldier shoved onto a sheet of ice slides right across it, where dry ground stops him in two metres", () => {
    const slide = (iced: boolean): number => {
      const sim = make();
      const s = fanner(sim, 5.5, 8.5);
      if (iced) addCloud(sim, { def: "rime-ice", x: 10, y: 8.5, age: 2 });
      const foe = addAt(sim, 7.4, 8.5, { team: 1 });
      if (iced) expect(gripAt(sim, foe.x, foe.y)).toBeLessThan(0.2);
      fan(sim, s, 2.5);
      return foe.x - 7.4;
    };
    const dry = slide(false);
    const ice = slide(true);
    expect(dry).toBeGreaterThan(0.8);
    expect(dry).toBeLessThan(2);
    // The sheet reaches 3.2 m from its heart (x 6.8–13.2): he leaves it at its far rim and stops on the sand past it.
    expect(ice).toBeGreaterThan(5.5);
    expect(ice).toBeGreaterThan(dry * 3.5);
  });

  test("a fire fanned onto a pool of water is damped where it now burns, and goes out in it", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    // The pool lies 5 m downwind of the fire's heart: out of its reach until it is fanned there.
    addCloud(sim, { def: "tide-pool", x: 13.6, y: 8.5, age: 1 });
    const fire = addCloud(sim, { def: "fire", x: 7.6, y: 8.5, age: 0.5 });
    expect(wetness(sim, fire)).toBe(0);
    const log: Logged[] = [];
    for (let i = 0; i < 5 && !fire.dead; i++) log.push(...fan(sim, s, 0.8));
    expect(of(log, "areaEnd").find((e) => e.areaId === fire.id)?.reason).toBe("smothered");
    expect(fire.x).toBeGreaterThan(10.2);
  });

  test("a smoke cloud blown onto a Molotov's pool puts it out: the fan moves clouds", () => {
    const sim = make();
    const s = fanner(sim, 5.5, 8.5);
    const smoke = addCloud(sim, { def: "smoke", x: 9, y: 8.5, age: 4 });
    const fire = addCloud(sim, { def: "fire", x: 14.6, y: 8.5, age: 0.5 });
    runTicks(sim, ticks(0.5));
    expect(fire.dead).toBeFalsy();
    const log: Logged[] = [];
    for (let i = 0; i < 3; i++) log.push(...fan(sim, s, 0.8));
    log.push(...runTicks(sim, ticks(1)));
    expect(smoke.x).toBeGreaterThan(12);
    expect(of(log, "areaEnd").find((e) => e.areaId === fire.id)?.reason).toBe("smothered");
  });
});

describe("bots and the wind", () => {
  test("bots shoved about fight on, and the same beats twice move everything the same way", () => {
    const play = (): string => {
      const sim = new Sim(YARD, { seed: 9, rules: { botsAi: true, botsFire: false, windX: 0, windY: 0 } });
      const s = fanner(sim, 5.5, 8.5);
      const bots = [addAt(sim, 8.5, 8.5, { team: 1, isBot: true }), addAt(sim, 9.5, 7.5, { team: 1, isBot: true })];
      addCloud(sim, { def: "smoke", x: 10, y: 8, age: 4 });
      const log = runTicks(sim, ticks(4), () => new Map([[s.id, cmd({ aimAngle: E, buttons: BUTTON.Fire })]]));
      expect(of(log, "gust").length).toBe(5);
      expect(of(log, "gust").some((g) => g.soldiers > 0)).toBe(true);
      for (const b of bots) expect(Number.isFinite(b.x + b.y + b.vx + b.vy)).toBe(true);
      return JSON.stringify(sim.state.soldiers.map((b) => [b.x, b.y, b.hp]));
    };
    expect(play()).toBe(play());
  });
});

// ------------------------------------------------------------------ its looks

const GUST = { soldierId: -1, item: FAN, x: 5.5, y: 8.5, z: 1.2, angle: 0, arc: 0.6, length: 8, soldiers: 0, loose: 0, areas: 0 } as const;

function setup() {
  const h = harness({ map: YARD_DEF, players: false, glow: 4000, lit: 4000 });
  const systems = [gustFxSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  return { h, build };
}

describe("the Gale Fan's looks", () => {
  test("a look of its own: the fan's model and icon, held and beaten as a blade is, its wind its own", () => {
    const look = lookOf(FAN)!;
    expect(look).toMatchObject({ model: FAN, hold: "blade", fire: "gust", swing: "machete", icon: FAN, reload: "none" });
    expect(look.elements!.gust).toMatchObject({ streaks: 48, dust: 30, wisps: 18, embers: 56 });
    expect(FIRE_STYLES.gust).toEqual({ muzzleSparks: 0, pellets: false, strike: "none" });
    expect(ICONS.has(FAN)).toBe(true);
    // Eight ribs, seven pleats and their band, a rivet, a cord and its tassel: within an item's 32 parts.
    expect(MODELS.get(FAN).parts).toHaveLength(8 + 7 + 7 + 3);
  });

  test("a beat is seen: streaks of air and dust down its cone, a ripple in the air; none for an item without a wind of its own", () => {
    const { h, build } = setup();
    const L = lookOf(FAN)!.elements!.gust!;
    const before = h.ctx.lit.count;
    h.emit("gust", GUST);
    const spawned = h.ctx.lit.count - before;
    // Every streak (the yard is open), and the dust off what open floor the cone covers.
    expect(spawned).toBeGreaterThanOrEqual(L.streaks + L.dust * 0.7);
    expect(spawned).toBeLessThanOrEqual(L.streaks + L.dust);
    // They leave along the cone: forward of the fanner, within its arc.
    for (let i = before; i < h.ctx.lit.count; i++) {
      const p = h.ctx.lit.peek(i)!;
      expect(p.vx).toBeGreaterThan(0);
      expect(Math.abs(Math.atan2(p.vy, p.vx))).toBeLessThan(0.6);
    }
    expect(build().shocks.length).toBe(1);
    const other = setup();
    other.h.emit("gust", { ...GUST, item: "knife" });
    expect(other.h.ctx.lit.count).toBe(0);
    expect(other.build().shocks.length).toBe(0);
  });

  test("what lies in its way goes with it: brass and dust in the cone are shoved along, none beside it, behind it or past a wall", () => {
    const { h } = setup();
    const at = (x: number, y: number, kind: number = LIT_KIND.Casing): number => {
      h.ctx.lit.spawn({ x, y, z: 0.02, life: 30, size: 0.02, color: [1, 1, 1], kind, walls: true });
      return h.ctx.lit.count - 1;
    };
    const near = at(7, 8.5);
    const far = at(11.5, 8.5);
    const puff = at(8, 8, LIT_KIND.Smoke);
    const beside = at(6, 5.5);
    const behind = at(4, 8.5);
    const past = at(14.5, 9.4);
    // (A second fan, north of the wall at x 12: what lies behind the wall from it stays.)
    const walled = at(14.5, 5.5);
    h.emit("gust", GUST);
    h.emit("gust", { ...GUST, x: 9.5, y: 5.5 });
    const vx = (i: number): number => h.ctx.lit.peek(i)!.vx;
    expect(vx(near)).toBeGreaterThan(5);
    expect(vx(far)).toBeGreaterThan(0.5);
    expect(vx(far)).toBeLessThan(vx(near));
    expect(vx(puff)).toBeGreaterThan(1);
    expect([vx(beside), vx(behind), vx(past), vx(walled)]).toEqual([0, 0, 0, 0]);
  });

  test("smoke is torn off the lee of a cloud it blows on and streams away downwind; embers off a fire it fans", () => {
    const { h } = setup();
    addCloud(h.ctx.sim, { def: "smoke", x: 9, y: 8.5, age: 4 });
    const L = lookOf(FAN)!.elements!.gust!;
    const calm = setup();
    calm.h.emit("gust", { ...GUST, areas: 1 });
    const plain = calm.h.ctx.lit.count;
    expect(calm.h.ctx.glow.count).toBe(0);
    h.emit("gust", { ...GUST, areas: 1 });
    expect(h.ctx.lit.count - plain).toBe(L.wisps);
    const wisp = h.ctx.lit.peek(h.ctx.lit.count - 1)!;
    expect(wisp.kind).toBe(LIT_KIND.Smoke);
    expect(wisp.vx).toBeGreaterThan(3);
    // From its lee: past its heart, the way the wind goes.
    expect(wisp.x).toBeGreaterThan(9);
    const fire = setup();
    addCloud(fire.h.ctx.sim, { def: "fire", x: 8, y: 8.5, age: 1 });
    fire.h.emit("gust", { ...GUST, areas: 1 });
    expect(fire.h.ctx.glow.count).toBe(L.embers);
    expect(fire.h.ctx.glow.peek(0)!.vx).toBeGreaterThan(3);
  });

  test("it sounds its leaf and the rush of air, fuller when it moved something", () => {
    const world: CueWorld = { localId: -1, floorSurface: () => "stone", soldierAt: () => null, dummyAt: () => null, random: () => 0.5 };
    const cues: Cue[] = [];
    cuesFor({ type: "gust", ...GUST }, world, cues);
    cuesFor({ type: "gust", ...GUST, soldiers: 1, areas: 1 }, world, cues);
    expect(cues.map((c) => [c.name, c.amount, c.weapon, c.x])).toEqual([
      ["gust", 0, FAN, 5.5],
      ["gust", 1, FAN, 5.5],
    ]);
    for (const amount of [0, 1]) expect({ amount, problems: soundProblems("gust", { gain: 1, amount }) }).toEqual({ amount, problems: [] });
    const sources = heard("gust", { gain: 1, amount: 1 });
    // The snap at once, the rush swelling after it, its flutter trailing off: half a second in all.
    expect(sources.some((x) => x.at === 0 && x.freq > 2000)).toBe(true);
    expect(sources.some((x) => x.at > 0 && x.decay > 0.3)).toBe(true);
    expect(Math.max(...sources.map((x) => x.at + x.decay))).toBeLessThan(0.75);
    const light = heard("gust", { gain: 1, amount: 0 });
    expect(Math.max(...light.map((x) => x.gain))).toBeLessThan(Math.max(...sources.map((x) => x.gain)));
  });
});
