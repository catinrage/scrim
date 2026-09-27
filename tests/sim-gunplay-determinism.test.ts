import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { TEST_YARD } from "../src/maps/test-yard";
import { BUTTON, type Command } from "../src/sim/command";
import { hashValue } from "../src/sim/hash";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Slot } from "../src/sim/types";

const MAP = parseMap(TEST_YARD);
/** Held buttons and the chance each is down in a new command. */
const BUTTONS: readonly (readonly [number, number])[] = [
  [BUTTON.Fire, 0.6],
  [BUTTON.Alt, 0.1],
  [BUTTON.Reload, 0.1],
  [BUTTON.Use, 0.1],
  [BUTTON.Walk, 0.2],
  [BUTTON.Drop, 0.01],
  [BUTTON.Respawn, 0.3],
];
const IMPULSES = [BUTTON.Next, BUTTON.Prev, BUTTON.Last];

function newSim(seed = 11): { sim: Sim; ids: number[] } {
  const sim = new Sim(MAP, { seed, rules: { infiniteAmmo: false, armour: true } });
  const ids = [
    sim.addSoldier({ name: "p", team: 0 }).id,
    sim.addSoldier({ name: "q", team: 0, primary: "scattergun" }).id,
    sim.addSoldier({ name: "b", team: 1, isBot: true, primary: "longshot" }).id,
    sim.addSoldier({ name: "c", team: 1, isBot: true }).id,
  ];
  return { sim, ids };
}

/**
 * A scripted firefight: everyone moves, aims roughly at the other team,
 * fires, scopes, reloads, switches, picks up and drops, at random but
 * reproducibly.
 */
function script(ticks: number, ids: number[], seed: number): (i: number) => Map<number, Command> {
  const rng = new Rng(seed);
  const plan: Map<number, Command>[] = [];
  const held = new Map<number, Command>();
  for (let t = 0; t < ticks; t++) {
    const frame = new Map<number, Command>();
    for (const id of ids) {
      let c = held.get(id) ?? { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 5, buttons: 0, slot: -1 };
      if (rng.chance(0.1)) {
        const a = rng.range(-Math.PI, Math.PI);
        let buttons = 0;
        for (const [b, p] of BUTTONS) if (rng.chance(p)) buttons |= b;
        c = {
          moveX: rng.chance(0.3) ? 0 : Math.cos(a),
          moveY: rng.chance(0.3) ? 0 : Math.sin(a),
          aimAngle: rng.range(-Math.PI, Math.PI),
          aimDist: rng.range(1, 12),
          buttons,
          slot: -1,
        };
        held.set(id, c);
      }
      const once = { ...c };
      if (rng.chance(0.004)) once.buttons |= rng.pick(IMPULSES);
      if (rng.chance(0.004)) once.slot = rng.int(0, 4) as Slot;
      frame.set(id, once);
    }
    plan.push(frame);
  }
  return (i) => plan[i]!;
}

describe("determinism with gunplay", () => {
  test("the same commands give the same state hash on every tick, and plenty happens", () => {
    const a = newSim();
    const b = newSim();
    const ticks = 64 * 30;
    const cmds = script(ticks, a.ids, 5);
    const counts = new Map<string, number>();
    a.sim.events.on("shot", () => counts.set("shot", (counts.get("shot") ?? 0) + 1));
    a.sim.events.on("hit", () => counts.set("hit", (counts.get("hit") ?? 0) + 1));
    a.sim.events.on("reload", () => counts.set("reload", (counts.get("reload") ?? 0) + 1));
    a.sim.events.on("switch", () => counts.set("switch", (counts.get("switch") ?? 0) + 1));
    a.sim.events.on("impact", () => counts.set("impact", (counts.get("impact") ?? 0) + 1));
    for (let i = 0; i < ticks; i++) {
      a.sim.step(cmds(i));
      b.sim.step(cmds(i));
      expect(a.sim.stateHash()).toBe(b.sim.stateHash());
      expect(JSON.stringify(a.sim.log)).toBe(JSON.stringify(b.sim.log));
    }
    for (const k of ["shot", "reload", "switch", "impact"]) expect(counts.get(k) ?? 0).toBeGreaterThan(5);
    for (const s of a.sim.state.soldiers) {
      expect(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.spread) && Number.isFinite(s.recoil)).toBe(true);
    }
  });

  test("the state stays plain data through gunplay (JSON round trip keeps the hash)", () => {
    const { sim, ids } = newSim();
    const cmds = script(64 * 10, ids, 9);
    for (let i = 0; i < 64 * 10; i++) sim.step(cmds(i));
    expect(hashValue(JSON.parse(JSON.stringify(sim.state)))).toBe(sim.stateHash());
  });

  test("reset after a firefight gives back a fresh sim exactly (racks, drops, dummies, loadouts)", () => {
    const { sim, ids } = newSim();
    const fresh = newSim();
    const cmds = script(64 * 10, ids, 13);
    for (let i = 0; i < 64 * 10; i++) sim.step(cmds(i));
    sim.reset();
    expect(sim.stateHash()).toBe(fresh.sim.stateHash());
    expect(sim.state.soldiers.map((s) => s.slots[0]?.id ?? null)).toEqual(["carbine", "scattergun", "longshot", "carbine"]);
  });

  test("a replay of the recorded commands reproduces every event", () => {
    const a = newSim();
    const cmds = script(64 * 8, a.ids, 21);
    const first: string[] = [];
    for (let i = 0; i < 64 * 8; i++) {
      a.sim.step(cmds(i));
      first.push(JSON.stringify(a.sim.log));
    }
    a.sim.reset();
    for (let i = 0; i < 64 * 8; i++) {
      a.sim.step(cmds(i));
      expect(JSON.stringify(a.sim.log)).toBe(first[i]!);
    }
  });
});
