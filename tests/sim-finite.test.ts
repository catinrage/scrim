/**
 * `assertFinite` (docs/plan M3.9; sim/finite.ts): every number in the sim's
 * state is finite — tick after tick in every golden script and in matches
 * with bots, vehicles and weather — and one that is not is named by its path.
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { assertFinite, nonFinite } from "../src/sim/finite";
import { createMatch } from "../src/sim/recipe";
import { Sim, type CommandSet } from "../src/sim/sim";
import { SCRIPTS } from "./golden";

const NONE: CommandSet = new Map();

describe("a number that is none is found and named", () => {
  test("nonFinite says where the first one is; a value without one answers null", () => {
    expect(nonFinite({ a: 1, b: [0, -0, 1e308, -1e-308], c: { d: null, e: "NaN", f: true } })).toBeNull();
    expect(nonFinite({ a: 1, b: [0, Number.NaN] })).toBe("b[1] is NaN");
    expect(nonFinite({ list: [{ id: 7, speed: Number.POSITIVE_INFINITY }] }, "state")).toBe("state.list[0] (id 7).speed is Infinity");
    expect(nonFinite([[Number.NEGATIVE_INFINITY]])).toBe("[0][0] is -Infinity");
    expect(nonFinite(Number.NaN, "x")).toBe("x is NaN");
  });

  test("assertFinite throws with the tick and the path, for a soldier, an entity, a rule and a bot's mind", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 3 });
    for (let t = 0; t < 40; t++) sim.step(NONE);
    assertFinite(sim.state);
    const s = sim.state.soldiers[1]!;
    const plant = (set: () => void, unset: () => void, path: string): void => {
      set();
      expect(() => assertFinite(sim.state)).toThrow(`at tick 40: ${path}`);
      unset();
      assertFinite(sim.state);
    };
    const vx = s.vx;
    plant(() => (s.vx = Number.NaN), () => (s.vx = vx), `soldiers[1] (id ${s.id}).vx is NaN`);
    const e = sim.state.entities[0]!;
    const z = e.z;
    plant(() => (e.z = Number.POSITIVE_INFINITY), () => (e.z = z), `entities[0] (id ${e.id}).z is Infinity`);
    const wind = sim.state.rules.windX;
    plant(() => (sim.state.rules.windX = Number.NEGATIVE_INFINITY), () => (sim.state.rules.windX = wind), "rules.windX is -Infinity");
    const aim = s.bot!.aimError;
    plant(() => (s.bot!.aimError = Number.NaN), () => (s.bot!.aimError = aim), `soldiers[1] (id ${s.id}).bot.aimError is NaN`);
  });
});

describe("the state stays finite", () => {
  test("after every tick of every golden script", () => {
    let ticks = 0;
    for (const script of SCRIPTS) {
      const scene = script.build((map, opts) => new Sim(map, opts));
      assertFinite(scene.sim.state);
      for (let t = 1; t <= script.ticks; t++) {
        scene.sim.step(scene.commands(t));
        assertFinite(scene.sim.state);
      }
      ticks += script.ticks;
    }
    expect(ticks).toBeGreaterThan(20_000);
  }, 60_000);

  test("after every tick of a bot fight with vehicles on Dust Valley, and of a storm deathmatch on Dust Yard", () => {
    const valley = createMatch({ mode: "tdm", map: DUST_VALLEY, bots: [6, 6], seed: 0xd18 }).sim;
    const storm = createMatch({ mode: "dm", map: DUST_YARD, bots: [5], seed: 2, options: { weather: { weather: "blizzard", weatherIntensity: 1, windStrength: 14 }, hour: 1 } }).sim;
    for (let t = 0; t < 640; t++) {
      valley.step(NONE);
      assertFinite(valley.state);
      storm.step(NONE);
      assertFinite(storm.state);
    }
    expect([valley.state.tick, storm.state.tick]).toEqual([640, 640]);
  }, 60_000);
});
