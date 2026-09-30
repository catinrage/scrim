/**
 * The Molotov and the gas grenade, end to end (ROADMAP Phase 5; content/fire-gas.ts): thrown by a soldier at the
 * cursor, the Molotov breaks at its first contact — the floor on the cursor, a wall, a body — and spills a burning
 * pool there, its thrower's, flooding round the floor and never past a wall; a smoke grenade thrown onto it puts it
 * out; the gas grenade comes to rest and vents a toxic cloud that gasses and hurts whoever breathes it — not through
 * a gas mask — and drifts on the wind; and the same throws on the same seed play out the same, tick for tick.
 */
import { describe, expect, test } from "bun:test";
import type { AreaEntity } from "../src/sim/areas/area";
import { floodHas } from "../src/sim/areas/flood";
import { BUTTON, type Command } from "../src/sim/command";
import { statusAmount, statusOf } from "../src/sim/damage/status";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { areas } from "./world-fixtures";

/**
 * An open yard (x 1–24, y 1–6) south of a 2.2 m wall (row 7), a corridor beyond it (y 8–9); a low crate at (20, 3).
 */
const YARD = parseMap({
  id: "test-fire-gas-yard",
  name: "Fire and gas yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.......................H",
    "H........................H",
    "H...................x....H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H########################H",
    "H.......................BH",
    "H........................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});

const make = (rules: Partial<SimRules> = {}, seed = 5): Sim => new Sim(YARD, { seed, rules: { botsAi: false, infiniteAmmo: true, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);

/** `s` throws `item` along `aim` at a point `dist` m out: the pin held 0.3 s, then let go. The throw's log. */
function throwAt(sim: Sim, s: Soldier, item: string, aim: number, dist: number): Logged[] {
  arm(sim, s, item);
  const c: Partial<Command> = { aimAngle: aim, aimDist: dist };
  const log = runTicks(sim, ticks(0.3), () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })]]));
  return [...log, ...runTicks(sim, 1, () => new Map([[s.id, cmd(c)]]))];
}

/** Run until an area of `def` starts (at most `seconds`): its `area` event, and the log. */
function untilArea(sim: Sim, def: string, seconds = 4): { started: Extract<Logged, { type: "area" }> | undefined; log: Logged[] } {
  const log: Logged[] = [];
  for (let i = 0; i < ticks(seconds); i++) {
    log.push(...runTicks(sim, 1));
    const started = of(log, "area").find((e) => e.def === def);
    if (started) return { started, log };
  }
  return { started: undefined, log };
}

const areaOf = (sim: Sim, id: number): AreaEntity => areas(sim).find((a) => a.id === id)!;

describe("the Molotov", () => {
  test("thrown at the cursor on open ground it breaks where it lands, at its first contact, and spills its thrower's burning pool there", () => {
    for (const [aim, dist] of [[0, 8], [0.4, 4], [-0.3, 11]] as const) {
      const sim = make();
      const s = addAt(sim, 3.5, 4.5, { team: 0 });
      const thrown = of(throwAt(sim, s, "molotov", aim, dist), "throw")[0]!;
      const { started, log } = untilArea(sim, "fire");
      expect(started).toMatchObject({ def: "fire", item: "molotov", owner: s.id, sourceId: thrown.grenadeId });
      // It broke: gone at its first contact, not a bounce before it.
      expect(of(log, "entityEnd").find((e) => e.entityId === thrown.grenadeId)?.reason).toBe("went-off");
      expect(of(log, "bounce").filter((b) => b.grenadeId === thrown.grenadeId)).toHaveLength(0);
      const cx = s.x + Math.cos(aim) * dist;
      const cy = s.y + Math.sin(aim) * dist;
      expect(Math.hypot(started!.x - cx, started!.y - cy)).toBeLessThan(0.1);
    }
  });

  test("thrown at a wall it breaks on the wall, and its pool stays on the thrower's side: flooded round the floor, never past it", () => {
    const sim = make();
    const s = addAt(sim, 12.5, 5.5, { team: 0 });
    const past = addAt(sim, 12.5, 8.5, { team: 1 });
    const near = addAt(sim, 12.5, 6.5, { team: 1 });
    near.hp = 1000; // lives through 2 s of the pool (60 a second) to show it burns
    // The cursor beyond the wall: the bottle meets the wall first.
    throwAt(sim, s, "molotov", Math.PI / 2, 4);
    const { started } = untilArea(sim, "fire");
    expect(started).toBeDefined();
    expect(started!.y).toBeLessThan(7);
    const pool = areaOf(sim, started!.areaId);
    runTicks(sim, ticks(2));
    // Its flood holds the floor in front of the wall, and not one tile past it.
    expect(floodHas(pool.flood, 12, 6)).toBe(true);
    for (let x = 8; x <= 17; x++) expect(floodHas(pool.flood, x, 8)).toBe(false);
    expect(statusOf(near, "burning")).toBeDefined();
    expect(statusOf(past, "burning")).toBeUndefined();
    expect(past.hp).toBe(100);
  });

  test("a soldier in its path takes the bottle: it breaks on him, and he burns", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const victim = addAt(sim, 6.5, 3.5, { team: 1 });
    throwAt(sim, s, "molotov", 0, 10);
    const { started } = untilArea(sim, "fire");
    expect(started).toBeDefined();
    expect(Math.hypot(started!.x - victim.x, started!.y - victim.y)).toBeLessThan(0.6);
    runTicks(sim, ticks(1));
    expect(statusAmount(victim, "burning")).toBeGreaterThan(0);
    expect(victim.hp).toBeLessThan(100);
  });

  test("a smoke grenade thrown onto the burning pool puts it out", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    throwAt(sim, s, "molotov", 0, 9);
    const { started } = untilArea(sim, "fire");
    expect(started).toBeDefined();
    runTicks(sim, ticks(0.8));
    throwAt(sim, s, "smoke", 0, 9);
    const log = runTicks(sim, ticks(4));
    const ended = of(log, "areaEnd").find((e) => e.areaId === started!.areaId);
    expect(ended?.reason).toBe("smothered");
    // Well before it would have burnt out (7 s).
    expect(ended!.at * TICK_DT).toBeLessThan(started!.duration + 1);
  });
});

describe("the gas grenade", () => {
  test("it comes to rest and vents a toxic cloud: whoever breathes it is gassed and hurt; a gas mask on keeps it off", () => {
    const sim = make();
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    const bare = addAt(sim, 10.5, 3.5, { team: 1 });
    const masked = addAt(sim, 10.5, 4.5, { team: 1 });
    sim.give(masked.id, "gas-mask");
    runTicks(sim, ticks(1.2), (i) => new Map([[masked.id, cmd(i === 0 ? { equip: 0 } : {})]]));
    const thrown = of(throwAt(sim, s, "gas-grenade", 0, 7), "throw")[0]!;
    const { started, log } = untilArea(sim, "gas");
    expect(started).toMatchObject({ def: "gas", item: "gas-grenade", owner: s.id, sourceId: thrown.grenadeId });
    // At rest (it rolled to a stop), within its fuse.
    expect(of(log, "rest").some((e) => e.grenadeId === thrown.grenadeId) || started!.at * TICK_DT <= 1.6 + 0.3 + 1).toBe(true);
    const later = runTicks(sim, ticks(3));
    expect(statusAmount(bare, "gassed")).toBeGreaterThan(0);
    expect(bare.hp).toBeLessThan(100);
    const gasBlows = of(later, "hit").filter((h) => h.targetId === bare.id);
    expect(gasBlows.every((h) => h.damageType === "gas" && h.attackerId === s.id)).toBe(true);
    expect(statusOf(masked, "gassed")).toBeUndefined();
    expect(masked.hp).toBe(100);
  });

  test("the cloud drifts downwind", () => {
    const sim = make({ windX: 2.5, windY: 0 });
    const s = addAt(sim, 3.5, 3.5, { team: 0 });
    throwAt(sim, s, "gas-grenade", 0, 6);
    const { started } = untilArea(sim, "gas");
    expect(started).toBeDefined();
    runTicks(sim, ticks(5));
    const cloud = areaOf(sim, started!.areaId);
    expect(cloud.x - cloud.originX).toBeGreaterThan(1);
    expect(Math.abs(cloud.y - cloud.originY)).toBeLessThan(0.5);
  });
});

describe("fire and gas are deterministic", () => {
  test("the same throws on the same seed: the same state, tick for tick", () => {
    const play = (): string[] => {
      const sim = make({ windX: 1, windY: 0.5 }, 21);
      const a = addAt(sim, 3.5, 3.5, { team: 0 });
      const b = addAt(sim, 3.5, 5.5, { team: 1 });
      addAt(sim, 12.5, 4.5, { team: 1 });
      const hashes: string[] = [];
      throwAt(sim, a, "molotov", 0.1, 9);
      throwAt(sim, b, "gas-grenade", -0.2, 8);
      for (let i = 0; i < ticks(6); i++) {
        sim.step(new Map());
        hashes.push(String(sim.stateHash()));
      }
      return hashes;
    };
    expect(play()).toEqual(play());
  });
});
