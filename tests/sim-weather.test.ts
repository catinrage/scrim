/**
 * The weather's sim rules (sim/weather.ts, weather round): one wind with
 * deterministic gusts that the smoke drifts on, the visibility that limits
 * everyone's sight alike, and the hearing of footsteps that rain and wind
 * mask. All of it pure and in the state, so two sims agree to the bit.
 */
import { describe, expect, test } from "bun:test";
import { SENSES, visibleEnemy } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES, type SimRules, type Soldier } from "../src/sim/state";
import { TICK_DT, type Team } from "../src/sim/types";
import { CLEAR_VISIBILITY, DEFAULT_WIND, DEFAULT_WIND_SPEED, gustAt, simNoise, WIND, windAt, withinVisibility } from "../src/sim/weather";
import { addAt, cmd, runTicks, setRules } from "./sim-fixtures";
import { addCloud, clouds } from "./world-fixtures";
import { ARENA, ROOMS } from "./sim-yards";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

describe("the wind", () => {
  test("defaults to a light breeze blowing east-south-east, the way the sand's ripples lie", () => {
    expect(DEFAULT_RULES.windX).toBeCloseTo(DEFAULT_WIND.x, 12);
    expect(Math.hypot(DEFAULT_RULES.windX, DEFAULT_RULES.windY)).toBeCloseTo(DEFAULT_WIND_SPEED, 9);
    expect(Math.atan2(DEFAULT_RULES.windY, DEFAULT_RULES.windX)).toBeCloseTo(Math.atan2(0.37, 0.93), 9);
  });

  test("is a pure function of the rules and the sim time: the same numbers every call", () => {
    const rules = { windX: 6, windY: -2 };
    for (const t of [0, 0.37, 12.25, 400.5, 9999.9]) {
      const a = windAt(rules, t);
      const b = windAt({ ...rules }, t);
      expect(a).toEqual(b);
      expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
    }
  });

  test("gusts swing the speed round its base, within the gustiness, and the direction veers only a little", () => {
    const rules = { windX: 8, windY: 0 };
    let sum = 0;
    let lo = Infinity;
    let hi = -Infinity;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const w = windAt(rules, i * 0.05);
      sum += w.speed;
      lo = Math.min(lo, w.speed);
      hi = Math.max(hi, w.speed);
      expect(Math.abs(Math.atan2(w.y, w.x))).toBeLessThanOrEqual(WIND.veer + 1e-9);
      expect(Math.abs(w.gust)).toBeLessThanOrEqual(1);
    }
    expect(lo).toBeGreaterThanOrEqual(8 * (1 - WIND.gustiness) - 1e-9);
    expect(hi).toBeLessThanOrEqual(8 * (1 + WIND.gustiness) + 1e-9);
    // It really gusts (not a constant), and averages near its base.
    expect(hi - lo).toBeGreaterThan(8 * WIND.gustiness);
    expect(sum / n).toBeGreaterThan(8 * 0.85);
    expect(sum / n).toBeLessThan(8 * 1.2);
  });

  test("changes smoothly from tick to tick (no jumps a palm or a raindrop would show)", () => {
    const rules = { windX: 10, windY: 5 };
    let prev = windAt(rules, 0);
    for (let i = 1; i < 64 * 120; i++) {
      const w = windAt(rules, i * TICK_DT);
      expect(Math.hypot(w.x - prev.x, w.y - prev.y)).toBeLessThan(0.25);
      prev = w;
    }
  });

  test("no wind is no wind, and the noise stays in [-1, 1]", () => {
    const w = windAt({ windX: 0, windY: 0 }, 3.3);
    expect([w.x, w.y, w.speed]).toEqual([0, 0, 0]);
    for (let i = 0; i < 5000; i++) {
      const v = simNoise(i * 0.173, 5);
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
      expect(Math.abs(gustAt(i * 0.31))).toBeLessThanOrEqual(1);
    }
  });

  test("a gale is part of the state: two sims with the same rules drift their smoke identically", () => {
    const make = () => {
      const sim = new Sim(ARENA, { seed: 4, rules: { windX: 11, windY: 3, botsAi: false } });
      addCloud(sim, { x: 20.5, y: 10.5, originX: 20.5, originY: 10.5, age: 3, duration: 16, radius: 3.5 });
      return sim;
    };
    const a = make();
    const b = make();
    for (let i = 0; i < ticks(6); i++) {
      a.step(new Map());
      b.step(new Map());
    }
    expect(a.stateHash()).toBe(b.stateHash());
    expect(clouds(a)[0]!.x).toBeGreaterThan(20.5 + 0.5);
  });
});

describe("visibility", () => {
  test("clear air limits nothing; mist limits every direction alike", () => {
    expect(DEFAULT_RULES.visibility).toBe(CLEAR_VISIBILITY);
    expect(withinVisibility({ visibility: CLEAR_VISIBILITY }, 900, 900)).toBe(true);
    expect(withinVisibility({ visibility: 12 }, 11.9, 0)).toBe(true);
    expect(withinVisibility({ visibility: 12 }, 0, -12.1)).toBe(false);
    expect(withinVisibility({ visibility: 12 }, 8.4, 8.4)).toBe(true);
    expect(withinVisibility({ visibility: 12 }, 8.6, 8.6)).toBe(false);
  });

  const face = (sim: Sim, dist: number, rules: Partial<SimRules>): { bot: Soldier; target: Soldier } => {
    setRules(sim, rules);
    const b = addAt(sim, 10.5, 10.5, { team: 1 as Team, isBot: true, aim: 0, name: "bot" });
    const t = addAt(sim, 10.5 + dist, 10.5, { team: 0 as Team, aim: Math.PI });
    return { bot: b, target: t };
  };

  test("a bot sees no enemy beyond it, and sees him again as the mist lifts", () => {
    for (const [dist, vis, seen] of [
      [9, CLEAR_VISIBILITY, true],
      [9, 12, true],
      [9, 8, false],
      [5, 8, true],
    ] as const) {
      const sim = new Sim(ARENA, { seed: 2, rules: { godMode: true } });
      const { bot } = face(sim, dist, { visibility: vis });
      expect({ dist, vis, seen: visibleEnemy(sim, bot) !== null }).toEqual({ dist, vis, seen });
    }
  });

  test("in thick mist a player walking in across the yard is seen only once he is within it", () => {
    const sim = new Sim(ARENA, { seed: 2, rules: { godMode: true, botsAi: false, visibility: 7 } });
    const { bot, target } = face(sim, 10, {});
    let firstSeen = -1;
    for (let i = 0; i < ticks(2); i++) {
      runTicks(sim, 1, () => new Map([[target.id, cmd({ moveX: -0.5, aimAngle: Math.PI })]]));
      const d = Math.hypot(target.x - bot.x, target.y - bot.y);
      const seen = visibleEnemy(sim, bot) !== null;
      expect({ d: d.toFixed(3), seen }).toEqual({ d: d.toFixed(3), seen: d <= 7 });
      if (seen && firstSeen < 0) firstSeen = d;
    }
    expect(firstSeen).toBeGreaterThan(6.8);
  });
});

describe("step hearing", () => {
  test("rain masks running footsteps: a bot 3–4 m away behind a wall hears them dry, not in a downpour", () => {
    for (const [hearing, heard] of [
      [1, true],
      [0.35, false],
    ] as const) {
      const sim = new Sim(ROOMS, { seed: 3, rules: { godMode: true, stepHearing: hearing } });
      const b = addAt(sim, 11.5, 2.5, { team: 1, isBot: true, aim: 0, name: "bot" });
      const h = addAt(sim, 9.5, 2.5, { team: 0 });
      const modes = new Set<string>();
      for (let i = 0; i < ticks(1.2); i++) {
        runTicks(sim, 1, () => new Map([[h.id, cmd({ moveX: -1 })]]));
        modes.add(b.bot!.mode);
      }
      expect({ hearing, heard: modes.has("search") }).toEqual({ hearing, heard });
    }
  });

  test("close by, even a downpour does not hide a runner behind its back; walking stays silent whatever the weather", () => {
    const listen = (hearing: number, buttons: number): boolean => {
      // In one room, nothing between them: the bot looks west, the runner sets off 3.2 m behind it — out of its view,
      // past the 3 m it would sense him at, and inside the 3.15 m a downpour leaves a running step.
      const sim = new Sim(ROOMS, { seed: 3, rules: { godMode: true, stepHearing: hearing, botsFire: false } });
      const b = addAt(sim, 3.5, 2.5, { team: 1, isBot: true, aim: Math.PI, name: "bot" });
      const h = addAt(sim, 6.6, 1.5, { team: 0 });
      let heard = false;
      for (let i = 0; i < ticks(0.7); i++) {
        runTicks(sim, 1, () => new Map([[h.id, cmd({ moveY: 1, buttons })]]));
        heard ||= b.bot!.memory.heard?.kind === "step";
      }
      return heard;
    };
    expect(SENSES.hearStep * 0.35).toBeGreaterThan(3.1);
    expect(listen(0.35, 0)).toBe(true);
    expect(listen(1, BUTTON.Walk)).toBe(false);
  });
});
