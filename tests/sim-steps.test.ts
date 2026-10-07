/**
 * A command that carries steps (sim/command.ts `Command.steps`; sim/sim.ts): a player's own commands that came late
 * to its server are run as they come (server/command-buffer.ts), several in a tick — or none, while the soldier waits
 * for them. Each step is a tick of the soldier's own: its move, its hands, its buttons, the sim's rule for a missing
 * command where one never came. What the soldier does over its steps is what it does over as many ticks, one a
 * tick; a match that carries them replays to its hashes.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { BUTTON, idleCommand, STEPS_MOST, stepsOf, type Command } from "../src/sim/command";
import { createMatch } from "../src/sim/recipe";
import { playReplay, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import type { CommandSet, Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { addAt, arm, cmd, rangeSim } from "./sim-fixtures";

/** A player who runs a curve, turns, fires in bursts and reloads, by its own step. */
function busy(t: number): Command {
  const c = cmd({ moveX: Math.cos(t * 0.05), moveY: Math.sin(t * 0.031), aimAngle: t * 0.04, aimDist: 7 });
  c.buttons = (t % 30 < 12 ? BUTTON.Fire : 0) | (t % 200 === 150 ? BUTTON.Reload : 0) | (t % 90 < 20 ? BUTTON.Crouch : 0);
  return c;
}

/** The soldier as its own step leaves it: its body and its hands. */
const own = (s: Readonly<Soldier>) => ({ x: s.x, y: s.y, vx: s.vx, vy: s.vy, aim: s.aim, crouch: s.crouch, buttons: s.buttons, hand: s.hand, fireCooldown: s.fireCooldown, reloadStage: s.reloadStage, reloadTimer: s.reloadTimer, items: s.items.map((it) => ({ ...it })) });

function scene(): { sim: Sim; s: Soldier } {
  const sim = rangeSim({ rules: { infiniteAmmo: true } });
  const s = addAt(sim, 20.5, 8.5, { team: 0, aim: 0 });
  arm(sim, s, "carbine");
  return { sim, s };
}

const carrier = (steps: readonly (Command | null)[]): Command => ({ ...idleCommand(), steps });

describe("a command that carries steps", () => {
  test("its steps are the soldier's ticks: waited for, then run several a tick, it ends where one a tick puts it, with the same hands", () => {
    const a = scene();
    const b = scene();
    const ticks = 240;
    // One a tick, on the one; on the other the same commands come in bursts: three ticks of waiting, then four in one.
    for (let t = 0; t < ticks; t++) a.sim.step(new Map([[a.s.id, busy(t)]]));
    for (let t = 0; t < ticks; t += 4) {
      for (let w = 0; w < 3; w++) b.sim.step(new Map([[b.s.id, carrier([])]]));
      b.sim.step(new Map([[b.s.id, carrier([busy(t), busy(t + 1), busy(t + 2), busy(t + 3)])]]));
    }
    expect(b.sim.state.tick).toBe(a.sim.state.tick);
    expect(own(b.s)).toEqual(own(a.s));
  });

  test("none: the soldier takes no step at all — it waits where it is, its hands and buttons as they were, nothing held for it", () => {
    const { sim, s } = scene();
    for (let t = 0; t < 20; t++) sim.step(new Map([[s.id, busy(t)]]));
    const before = { ...own(s), missed: s.missed, lastCommand: s.lastCommand };
    for (let t = 0; t < 10; t++) sim.step(new Map([[s.id, carrier([])]]));
    expect({ ...own(s), missed: s.missed, lastCommand: s.lastCommand }).toEqual(before);
  });

  test("a step that brought no command is the sim's rule for one: the last held, then idle", () => {
    const a = scene();
    const b = scene();
    const run = cmd({ moveX: 1, buttons: BUTTON.Fire });
    a.sim.step(new Map([[a.s.id, run]]));
    b.sim.step(new Map([[b.s.id, run]]));
    for (let t = 0; t < 3; t++) a.sim.step(new Map());
    b.sim.step(new Map([[b.s.id, carrier([null, null, null])]]));
    b.sim.step(new Map([[b.s.id, carrier([])]]));
    b.sim.step(new Map([[b.s.id, carrier([])]]));
    expect([b.s.missed, b.s.x]).toEqual([a.s.missed, a.s.x]);
    expect(b.s.missed).toBe(3);
  });

  test("no more than STEPS_MOST a tick, each made safe; anything that is no command is a step that brought none", () => {
    const many = Array.from({ length: 20 }, (_, i) => cmd({ moveX: 1, aimAngle: i }));
    expect(stepsOf(carrier(many))).toHaveLength(STEPS_MOST);
    const junk = stepsOf({ ...idleCommand(), steps: [{ ...cmd(), moveX: 9, steps: [cmd()] } as Command, 7 as unknown as Command, null] })!;
    expect(junk[0]).toMatchObject({ moveX: 1 });
    expect("steps" in junk[0]!).toBe(false);
    expect(junk.slice(1)).toEqual([null, null]);
    expect(stepsOf(cmd())).toBeUndefined();
    expect(stepsOf({ ...cmd(), steps: "no" as unknown as Command[] })).toBeUndefined();
    // A soldier given twenty steps in one tick takes eight.
    const { sim, s } = scene();
    const x = s.x;
    sim.step(new Map([[s.id, carrier(many.map(() => cmd({ moveX: 1 })))]]));
    const one = scene();
    for (let t = 0; t < STEPS_MOST; t++) one.sim.step(new Map([[one.s.id, cmd({ moveX: 1 })]]));
    expect(s.x).toBe(one.s.x);
    expect(s.x).toBeGreaterThan(x);
  });

  test("a match whose player's commands come in bursts and pauses records and replays to its hashes", () => {
    const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 0x51e9, options: { players: [{ name: "P", team: 0 }] } };
    const { sim, players } = createMatch({ ...recipe, map: mapById(recipe.map) });
    const recorder = new ReplayRecorder(sim, recipe);
    const me = players[0]!;
    let next = 0;
    for (let step = 1; step <= 64 * 12; step++) {
      // A stall of five ticks every second, its commands run four at a time after it; on time otherwise.
      const at = step % 64;
      let given: Command;
      if (at >= 10 && at < 15) given = carrier([]);
      else if (at >= 15 && at < 17) given = carrier([busy(next++), busy(next++), busy(next++), busy(next++)]);
      else if (at === 17) given = carrier([busy(next++), null, busy(next++)]);
      else given = busy(next++);
      const commands: CommandSet = new Map([[me, given]]);
      sim.step(commands);
      recorder.record(commands);
    }
    const replay = recorder.replay();
    expect(replay.commands.some(([, , c]) => c !== null && Array.isArray(c.steps))).toBe(true);
    expect(playReplay(replay, mapById)).toEqual({ ok: true, differsAt: -1, steps: 64 * 12, final: sim.stateHash() });
  }, 60_000);
});
