/**
 * Hands up (the owner, 2026-10-16; sim/hands-up.ts): a press of its key with nothing in hand raises both hands, the
 * next lowers them; with something in hand it does nothing; raising anything puts them down, and so do a stun and a
 * seat. Up, it walks at most. Whoever sees the body is told (presence) — and of a cuffed soldier, that it is cuffed,
 * and freed.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON, sanitizeCommand, type Command } from "../src/sim/command";
import { CATEGORIES } from "../src/sim/content";
import { applyStatus } from "../src/sim/damage/status";
import { SOLDIER_GROUPS } from "../src/sim/field-groups";
import { createKnowledge, stateFor } from "../src/sim/interest";
import { held } from "../src/sim/items/inventory";
import { playerView } from "../src/sim/perception";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, rangeSim, runTicks } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** One tick of `s` under `c` (aiming as it aims). */
const step = (sim: Sim, s: Soldier, c: Partial<Command> = {}) => runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: s.aim, ...c })]]));
/** A press of a button: down a tick, up a tick. */
const press = (sim: Sim, s: Soldier, b: number) => (step(sim, s, { buttons: b }), step(sim, s));

/** A soldier with a pistol in hand, holstered (0) when `empty`. */
function scene(empty = true): { sim: Sim; me: Soldier } {
  const sim = rangeSim();
  const me = addAt(sim, 10.5, 4.5, { aim: 0 });
  runTicks(sim, ticks(1), () => new Map([[me.id, cmd({ aimAngle: 0 })]]));
  if (empty) press(sim, me, BUTTON.Holster);
  expect(held(me) === null).toBe(empty);
  return { sim, me };
}

describe("hands up", () => {
  test("is a button of its own, kept through a command's sanitising, and a presence field", () => {
    expect(sanitizeCommand(cmd({ buttons: BUTTON.HandsUp })).buttons).toBe(BUTTON.HandsUp);
    expect(SOLDIER_GROUPS.handsUp).toBe("presence");
  });

  test("with empty hands its key raises them, and lowers them again", () => {
    const { sim, me } = scene();
    expect(me.handsUp).toBe(false);
    step(sim, me, { buttons: BUTTON.HandsUp });
    expect(me.handsUp).toBe(true);
    // Held down, nothing more happens.
    runTicks(sim, 10, () => new Map([[me.id, cmd({ buttons: BUTTON.HandsUp })]]));
    expect(me.handsUp).toBe(true);
    step(sim, me);
    press(sim, me, BUTTON.HandsUp);
    expect(me.handsUp).toBe(false);
  });

  test("with something in hand it does nothing", () => {
    const { sim, me } = scene(false);
    press(sim, me, BUTTON.HandsUp);
    expect(me.handsUp).toBe(false);
  });

  test("raising anything puts them down: a slot's key, Q", () => {
    const { sim, me } = scene();
    press(sim, me, BUTTON.HandsUp);
    step(sim, me, { slot: CATEGORIES.get("secondary").index });
    expect(held(me)).not.toBeNull();
    expect(me.handsUp).toBe(false);
    press(sim, me, BUTTON.Holster);
    press(sim, me, BUTTON.HandsUp);
    expect(me.handsUp).toBe(true);
    press(sim, me, BUTTON.Last);
    expect(held(me)).not.toBeNull();
    expect(me.handsUp).toBe(false);
  });

  test("up, it walks at most; a stun puts them down", () => {
    const { sim, me } = scene();
    runTicks(sim, ticks(1), () => new Map([[me.id, cmd({ moveX: 1 })]]));
    const run = Math.hypot(me.vx, me.vy);
    press(sim, me, BUTTON.HandsUp);
    runTicks(sim, ticks(1), () => new Map([[me.id, cmd({ moveX: 1 })]]));
    expect(me.handsUp).toBe(true);
    expect(me.walking).toBe(true);
    expect(Math.hypot(me.vx, me.vy)).toBeLessThan(run * 0.75);
    applyStatus(sim, me, "stunned", 1, { source: "taser", by: -1, hold: 1 });
    step(sim, me);
    expect(me.handsUp).toBe(false);
  });

  test("an enemy who sees the body is told", () => {
    const { sim, me } = scene();
    const foe = addAt(sim, 14.5, 4.5, { team: 1, aim: Math.PI });
    press(sim, me, BUTTON.HandsUp);
    const told = stateFor(sim, playerView(sim, foe.id), createKnowledge(sim)).state.soldiers.find((o) => o.id === me.id)!;
    expect(told.handsUp).toBe(true);
  });
});
