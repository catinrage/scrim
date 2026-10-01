/**
 * The missing-command policy (sim/sim.ts `CommandSet`, sim/command.ts
 * `holdCommand`; docs/plan M3.5, defect H3): a tick that brings a human
 * soldier no command holds its last one — what was held stays held, no
 * impulse is repeated, no button is let go — for `rules.commandHold` ticks in
 * a row, after which it idles. Before, a missing command meant "every button
 * released": a lost packet threw the grenade in the player's hand.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON, COMMAND_HOLD_TICKS, holdCommand, idleCommand, IMPULSE_BUTTONS, type Command } from "../src/sim/command";
import { categoryIndex, held } from "../src/sim/items/inventory";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import { DEFAULT_RULES, type Soldier } from "../src/sim/state";
import { addAt, arm, cmd, of, rangeSim, type Logged } from "./sim-fixtures";

/** Step `n` ticks with the commands `at(i)` gives (none: a tick that brings nobody a command), logging the events. */
function step(sim: Sim, n: number, at: (i: number) => ReadonlyMap<number, Command> = () => new Map()): Logged[] {
  const out: Logged[] = [];
  for (let i = 0; i < n; i++) {
    sim.step(at(i));
    for (const e of sim.log) out.push({ ...e, at: sim.state.tick });
  }
  return out;
}

const one = (s: Soldier, c: Command) => () => new Map([[s.id, c]]);

function scene(rules: Partial<typeof DEFAULT_RULES> = {}): { sim: Sim; s: Soldier } {
  const sim = rangeSim({ rules: { infiniteAmmo: true, ...rules } });
  const s = addAt(sim, 10.5, 4.5, { team: 0, aim: 0 });
  return { sim, s };
}

describe("a command held over ticks that bring none", () => {
  test("the hold is a rule, a quarter of a second by default", () => {
    expect(COMMAND_HOLD_TICKS).toBe(16);
    expect(DEFAULT_RULES.commandHold).toBe(COMMAND_HOLD_TICKS);
  });

  test("holdCommand keeps what was held and drops every impulse", () => {
    const last: Command = { moveX: 0.6, moveY: -0.8, aimAngle: 1.1, aimDist: 9, aimZ: 3, buttons: BUTTON.Fire | BUTTON.Crouch | BUTTON.Next | BUTTON.Last, slot: 2, item: 7, equip: 1, seat: 0, ping: { kind: 0, x: 1, y: 2, target: -1 } };
    expect(holdCommand(last)).toEqual({ moveX: 0.6, moveY: -0.8, aimAngle: 1.1, aimDist: 9, aimZ: 3, buttons: BUTTON.Fire | BUTTON.Crouch, slot: -1 });
    expect(holdCommand(idleCommand(2)).buttons & IMPULSE_BUTTONS).toBe(0);
  });

  test("the soldier runs on and keeps firing for the hold, then idles", () => {
    const { sim, s } = scene();
    arm(sim, s, "carbine");
    const run = cmd({ moveX: 1, aimAngle: 0, buttons: BUTTON.Fire });
    step(sim, 8, one(s, run));
    const x0 = s.x;
    const held16 = step(sim, COMMAND_HOLD_TICKS);
    // Held: still running, still firing, the trigger never let go.
    expect(s.x).toBeGreaterThan(x0 + 0.8);
    expect(of(held16, "shot").length).toBeGreaterThan(1);
    expect(s.buttons & BUTTON.Fire).toBe(BUTTON.Fire);
    expect(s.missed).toBe(COMMAND_HOLD_TICKS);
    // Past the hold: nothing pressed, nothing kept of the command, and it comes to a stop.
    const after = step(sim, 40);
    expect(s.buttons).toBe(0);
    expect([s.lastCommand, s.missed]).toEqual([null, 0]);
    expect(of(after, "shot").filter((e) => e.at > sim.state.tick - 30)).toHaveLength(0);
    expect(Math.hypot(s.vx, s.vy)).toBe(0);
  });

  test("a grenade with its pin out stays in the hand: no release is invented; it is thrown when the hold runs out", () => {
    const { sim, s } = scene();
    arm(sim, s, "he");
    step(sim, 20, one(s, cmd({ aimAngle: 0, aimDist: 8, buttons: BUTTON.Fire })));
    expect(s.grenadeHold).toBeGreaterThan(0);
    // A lost command or ten: the pin stays out, nothing flies.
    const lost = step(sim, COMMAND_HOLD_TICKS);
    expect(of(lost, "throw")).toHaveLength(0);
    expect(s.grenadeHold).toBeGreaterThan(0);
    expect(sim.world.all(PROJECTILE)).toHaveLength(0);
    // The player is back within the hold: it carries on as if nothing was lost.
    step(sim, 4, one(s, cmd({ aimAngle: 0, aimDist: 8, buttons: BUTTON.Fire })));
    expect(s.missed).toBe(0);
    expect(s.grenadeHold).toBeGreaterThan(0);
    // Gone for good: once the hold runs out the hand opens (it idles), no sooner.
    const gone = step(sim, COMMAND_HOLD_TICKS + 2);
    const thrown = of(gone, "throw");
    expect(thrown).toHaveLength(1);
    expect(thrown[0]!.at).toBe(sim.state.tick - 1);
  });

  test("no impulse is repeated: one press of a slot key switches once, a wheel notch once", () => {
    const { sim, s } = scene();
    const knife = categoryIndex("knife");
    const log = [...step(sim, 1, one(s, cmd({ slot: knife }))), ...step(sim, COMMAND_HOLD_TICKS)];
    expect(of(log, "switch")).toHaveLength(1);
    expect(categoryIndex(held(s)!.def)).toBe(knife);
    const wheel = [...step(sim, 1, one(s, cmd({ buttons: BUTTON.Next }))), ...step(sim, COMMAND_HOLD_TICKS)];
    expect(of(wheel, "switch")).toHaveLength(1);
  });

  test("no press is made twice: a toggle held over the gap toggles once", () => {
    const { sim, s } = scene();
    const log = [...step(sim, 1, one(s, cmd({ buttons: BUTTON.Flashlight }))), ...step(sim, COMMAND_HOLD_TICKS + 4)];
    expect(of(log, "flashlight")).toHaveLength(1);
    expect(s.flashlight).toBe(true);
  });

  test("a soldier never given a command idles, and a bot thinks for itself as ever", () => {
    const { sim, s } = scene({ botsAi: false });
    const bot = addAt(sim, 30.5, 4.5, { team: 1, isBot: true });
    step(sim, 40);
    expect([s.lastCommand, s.missed, s.buttons]).toEqual([null, 0, 0]);
    expect([bot.lastCommand, bot.missed]).toEqual([null, 0]);
    // A puppet bot's command is not held: the tick it gets none, its own mind (off here) is back.
    step(sim, 3, one(bot, cmd({ moveX: -1, buttons: BUTTON.Fire })));
    const x = bot.x;
    step(sim, 10);
    expect(bot.lastCommand).toBeNull();
    expect(bot.buttons & BUTTON.Fire).toBe(0);
    expect(Math.abs(bot.x - x)).toBeLessThan(0.2);
  });

  test("with the hold at 0 a missing command is idle at once, and nothing is kept in the state", () => {
    const { sim, s } = scene({ commandHold: 0 });
    arm(sim, s, "he");
    step(sim, 20, one(s, cmd({ aimAngle: 0, aimDist: 8, buttons: BUTTON.Fire })));
    expect(s.lastCommand).toBeNull();
    expect(of(step(sim, 2), "throw")).toHaveLength(1);
  });

  test("the hold is the rule's: a setRules action changes it, checked and rounded", () => {
    const { sim, s } = scene();
    sim.dispatch({ type: "setRules", rules: { commandHold: 3.4 } });
    expect(sim.rules.commandHold).toBe(3);
    sim.dispatch({ type: "setRules", rules: { commandHold: -5 } });
    expect(sim.rules.commandHold).toBe(0);
    sim.dispatch({ type: "setRules", rules: { commandHold: 4 } });
    step(sim, 2, one(s, cmd({ moveX: 1 })));
    step(sim, 4);
    expect(s.missed).toBe(4);
    const x = s.x;
    step(sim, 30);
    expect(s.x - x).toBeLessThan(0.5);
  });

  test("the body a player leaves is the AI's: nothing of its last command is held on it", () => {
    const { sim, s } = scene({ botsAi: false });
    const bot = addAt(sim, 30.5, 4.5, { team: 0, isBot: true });
    step(sim, 4, one(s, cmd({ moveX: 1, buttons: BUTTON.Fire })));
    expect(s.lastCommand).not.toBeNull();
    expect(sim.takeControl(s.id, bot.id)).toBe(true);
    expect([s.lastCommand, s.missed]).toEqual([null, 0]);
    step(sim, 6);
    expect(s.buttons & BUTTON.Fire).toBe(0);
  });

  test("two sims given the same commands with the same gaps agree, tick for tick", () => {
    const play = (): number[] => {
      const { sim, s } = scene();
      addAt(sim, 30.5, 4.5, { team: 1, isBot: true });
      const hashes: number[] = [];
      for (let t = 0; t < 300; t++) {
        const lost = t % 37 < 9 || (t > 200 && t < 240);
        sim.step(lost ? new Map() : new Map([[s.id, cmd({ moveX: Math.sign((t % 120) - 60), aimAngle: t / 50, buttons: t % 50 < 20 ? BUTTON.Fire : 0 })]]));
        hashes.push(sim.stateHash());
      }
      return hashes;
    };
    expect(play()).toEqual(play());
  });
});
