import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { TEST_YARD } from "../src/maps/test-yard";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { hashValue } from "../src/sim/hash";
import { parseMap } from "../src/sim/map-parser";
import { nextRandom } from "../src/sim/random";
import { Sim } from "../src/sim/sim";
import type { SimEvent } from "../src/sim/events";
import { TICK_DT } from "../src/sim/types";
import { dummies } from "./world-fixtures";
import { setRules } from "./sim-fixtures";
import { onAim } from "./grid-fixtures";

const MAP = parseMap(TEST_YARD);

function newSim(seed = 42): { sim: Sim; ids: number[] } {
  const sim = new Sim(MAP, { seed });
  const ids = [
    sim.addSoldier({ name: "p", team: 0 }).id,
    sim.addSoldier({ name: "b", team: 1, isBot: true }).id,
    sim.addSoldier({ name: "c", team: 1, isBot: true }).id,
  ];
  return { sim, ids };
}

/** Pseudo-random but reproducible commands (a scripted "player"). */
function scriptedCommands(ticks: number, ids: number[], seed: number): Map<number, Command>[] {
  const rng = new Rng(seed);
  const out: Map<number, Command>[] = [];
  const held = new Map<number, Command>();
  for (let t = 0; t < ticks; t++) {
    const frame = new Map<number, Command>();
    for (const id of ids) {
      let c = held.get(id) ?? idleCommand();
      if (rng.chance(0.08)) {
        const a = rng.range(-Math.PI, Math.PI);
        c = {
          moveX: rng.chance(0.2) ? 0 : Math.cos(a),
          moveY: rng.chance(0.2) ? 0 : Math.sin(a),
          aimAngle: rng.range(-Math.PI, Math.PI),
          aimDist: rng.range(1, 10),
          buttons: (rng.chance(0.3) ? BUTTON.Walk : 0) | (rng.chance(0.1) ? BUTTON.Flashlight : 0),
          slot: -1,
        };
        held.set(id, c);
      }
      frame.set(id, c);
    }
    out.push(frame);
  }
  return out;
}

describe("Sim determinism", () => {
  test("the same seed and commands give the same state hash on every tick", () => {
    const a = newSim();
    const b = newSim();
    const cmds = scriptedCommands(64 * 20, a.ids, 7);
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    for (const frame of cmds) {
      a.sim.step(frame);
      b.sim.step(frame);
      expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    }
    expect(a.sim.state.tick).toBe(64 * 20);
  });

  test("different commands give a different hash", () => {
    const a = newSim();
    const b = newSim();
    const cmdsA = scriptedCommands(200, a.ids, 7);
    const cmdsB = scriptedCommands(200, b.ids, 8);
    for (let i = 0; i < 200; i++) {
      a.sim.step(cmdsA[i]!);
      b.sim.step(cmdsB[i]!);
    }
    expect(a.sim.stateHash()).not.toBe(b.sim.stateHash());
  });

  test("the RNG lives in the state: a different seed changes the hash", () => {
    expect(newSim(1).sim.stateHash()).not.toBe(newSim(2).sim.stateHash());
  });

  test("the state is plain data and survives a JSON round trip", () => {
    const { sim, ids } = newSim();
    for (const frame of scriptedCommands(300, ids, 3)) sim.step(frame);
    const copy = JSON.parse(JSON.stringify(sim.state));
    expect(hashValue(copy)).toBe(sim.stateHash());
  });

  test("sim RNG draws are reproducible", () => {
    const h1 = { rng: 5 };
    const h2 = { rng: 5 };
    const r = new Rng(5);
    for (let i = 0; i < 10; i++) {
      const v = nextRandom(h1);
      expect(v).toBe(nextRandom(h2));
      expect(v).toBe(r.next());
    }
  });
});

describe("Sim behaviour", () => {
  test("time advances by exactly one tick per step", () => {
    const { sim } = newSim();
    for (let i = 0; i < 64; i++) sim.step(new Map());
    expect(sim.state.tick).toBe(64);
    expect(sim.state.time).toBeCloseTo(1, 12);
    expect(sim.state.time).toBe(64 * TICK_DT);
  });

  test("a command moves and aims its soldier; others idle (bots too, with their AI off)", () => {
    const { sim, ids } = newSim();
    setRules(sim, { botsAi: false });
    const me = sim.soldier(ids[0]!)!;
    const other = sim.soldier(ids[1]!)!;
    const x0 = me.x;
    const ox = other.x;
    const cmd: Command = { ...idleCommand(), moveX: 1, aimAngle: 1.2 };
    for (let i = 0; i < 32; i++) sim.step(new Map([[me.id, cmd]]));
    expect(me.x).toBeGreaterThan(x0 + 1);
    expect(me.aim).toBe(onAim(1.2));
    expect(other.x).toBe(ox);
  });

  test("footsteps and the flashlight toggle are announced as events", () => {
    const { sim, ids } = newSim();
    const log: SimEvent[] = [];
    sim.events.on("step", (e) => log.push({ type: "step", ...e }));
    sim.events.on("flashlight", (e) => log.push({ type: "flashlight", ...e }));
    const walk: Command = { ...idleCommand(), moveX: 1 };
    const light: Command = { ...walk, buttons: BUTTON.Flashlight };
    for (let i = 0; i < 64; i++) sim.step(new Map([[ids[0]!, i < 10 ? light : walk]]));
    // The bots walk too (they patrol); only the player's steps matter here.
    const steps = log.filter((e) => e.type === "step" && e.soldierId === ids[0]);
    const toggles = log.filter((e) => e.type === "flashlight");
    expect(steps.length).toBeGreaterThan(2);
    expect(steps[0]).toMatchObject({ soldierId: ids[0], surface: expect.any(String), loud: true });
    // Held for 10 ticks: toggles once, on the press edge.
    expect(toggles).toHaveLength(1);
    expect(sim.soldier(ids[0]!)!.flashlight).toBe(true);
  });

  test("the per-step log holds only the last step's events", () => {
    const { sim, ids } = newSim();
    // Only the player's steps: the bots, who see over the test yard's crates, would open fire.
    setRules(sim, { botsAi: false });
    const walk: Command = { ...idleCommand(), moveX: 1 };
    let sawStep = false;
    for (let i = 0; i < 64; i++) {
      sim.step(new Map([[ids[0]!, walk]]));
      for (const e of sim.log) expect(e.type).toBe("step");
      sawStep ||= sim.log.length > 0;
    }
    expect(sawStep).toBe(true);
    sim.step(new Map());
    expect(sim.log.filter((e) => e.type === "step")).toHaveLength(0);
  });

  test("bad commands are sanitised, never crash the sim", () => {
    const { sim, ids } = newSim();
    const bad = { moveX: NaN, moveY: 50, aimAngle: Infinity, aimDist: -3, buttons: 0.5, slot: 9 } as unknown as Command;
    sim.step(new Map([[ids[0]!, bad]]));
    const s = sim.soldier(ids[0]!)!;
    expect(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.aim)).toBe(true);
  });

  test("rules live in the state: changing one changes the hash", () => {
    const a = newSim();
    const b = newSim();
    setRules(b.sim, { godMode: true });
    expect(b.sim.state.rules.godMode).toBe(true);
    expect(a.sim.stateHash()).not.toBe(b.sim.stateHash());
  });

  test("bots carry a brain in the state; humans do not", () => {
    const { sim, ids } = newSim();
    expect(sim.soldier(ids[0]!)!.bot).toBeNull();
    expect(sim.soldier(ids[1]!)!.bot).toMatchObject({ mode: "patrol", targetId: -1 });
  });

  test("removeSoldier drops the soldier and announces it", () => {
    const { sim, ids } = newSim();
    const left: number[] = [];
    sim.events.on("leave", (e) => left.push(e.soldierId));
    expect(sim.removeSoldier(ids[2]!)).toBe(true);
    expect(sim.removeSoldier(ids[2]!)).toBe(false);
    expect(left).toEqual([ids[2]!]);
    expect(sim.state.soldiers.map((s) => s.id)).toEqual([ids[0]!, ids[1]!]);
    sim.step(new Map());
  });

  test("reset returns to a fresh sim's exact state (same ids), keeping the rules", () => {
    const { sim, ids } = newSim();
    const fresh = newSim();
    const events: string[] = [];
    sim.events.on("reset", () => events.push("reset"));
    sim.events.on("spawn", () => events.push("spawn"));
    for (const frame of scriptedCommands(200, ids, 5)) sim.step(frame);
    expect(sim.stateHash()).not.toBe(fresh.sim.stateHash());
    sim.reset();
    expect(sim.stateHash()).toBe(fresh.sim.stateHash());
    expect(sim.state.soldiers.map((s) => s.id)).toEqual(ids);
    expect(events).toEqual(["reset", "spawn", "spawn", "spawn"]);
    // And it runs on identically.
    const cmds = scriptedCommands(100, ids, 9);
    for (const frame of cmds) {
      sim.step(frame);
      fresh.sim.step(frame);
    }
    expect(sim.stateHash()).toBe(fresh.sim.stateHash());
  });

  test("dummies from the map are in the world", () => {
    const { sim } = newSim();
    expect(dummies(sim).length).toBe(MAP.dummies.length);
  });
});
