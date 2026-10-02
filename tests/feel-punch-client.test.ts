/**
 * The aim punch as shown (client/shown-punch.ts): the sim's spring replayed
 * from the `hit` events, each blow joining it when its tracer lands, where the
 * sim's spring has taken it by then — so the drawn facing and the crosshair
 * show where the next round goes — through the real Game, headless.
 */
import { describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { livePunch, punchedPoint, ShownPunch } from "../src/client/shown-punch";
import { TRACER_SPEED } from "../src/client/tracer";
import { BUTTON } from "../src/sim/command";
import { PUNCH, settlePunch } from "../src/sim/punch";
import { TICK_DT } from "../src/sim/types";
import { headlessGame } from "./game-fixtures";
import { arm, RANGE_DEF } from "./sim-fixtures";

describe("the shown punch replays the sim's spring", () => {
  test("a blow landing late joins it where the sim's spring is by then, and follows it from there", () => {
    const sim = { punch: 0.04, punchVel: 0 };
    const shown = new ShownPunch();
    for (let i = 0; i < 5; i++) settlePunch(sim, TICK_DT);
    shown.land(7, 0.04, 5 * TICK_DT);
    expect(shown.of(7)).toBeCloseTo(sim.punch, 12);
    for (let i = 0; i < 12; i++) {
      settlePunch(sim, TICK_DT);
      // Frames of another rate: two half ticks.
      shown.step(TICK_DT / 2);
      shown.step(TICK_DT / 2);
      expect(shown.of(7)).toBeCloseTo(sim.punch, 12);
    }
  });

  test("blows add up; at rest a soldier's punch is dropped (0), and one who respawns or leaves shows none", () => {
    const shown = new ShownPunch();
    shown.land(1, 0.02, 0);
    shown.land(1, 0.01, 0);
    expect(shown.of(1)).toBeCloseTo(0.03, 12);
    shown.step(2);
    expect(shown.of(1)).toBe(0);
    shown.land(2, -0.02, 0);
    shown.forget(2);
    expect(shown.of(2)).toBe(0);
    expect(shown.of(99)).toBe(0);
  });

  test("an aim point turns round the soldier by the punch", () => {
    const out = { x: 0, y: 0 };
    punchedPoint(1, 1, 5, 1, Math.PI / 2, out);
    expect(out.x).toBeCloseTo(1, 12);
    expect(out.y).toBeCloseTo(5, 12);
    punchedPoint(1, 1, 5, 1, 0, out);
    expect(out).toEqual({ x: 5, y: 1 });
  });
});

describe("in the game: the local player hit from the side", () => {
  const DT = 1 / 120;

  function stage() {
    const h = headlessGame({ map: RANGE_DEF, settings: { botsAi: false, fogOfWar: false } });
    const { game } = h;
    // (The scene is set by hand: in the sim that is stepped, the server's — `game.sim` is the game's replica of it.)
    const sim = game.authority;
    const me = sim.soldier(game.localId)!;
    const viper = sim.state.soldiers.find((s) => s.isBot)!;
    game.teleport(24.5, 1.5);
    game.teleport(24.5, 6.5, viper.id);
    me.hp = 100000;
    arm(sim, viper, "ak47");
    // The player looks east; Viper, 5 m south, fires north across its facing.
    game.aimOverride = { x: 34.5, y: 1.5 };
    game.advance(0.1);
    return { ...h, me, viper };
  }

  test("the drawn facing turns with the punch when the round lands, then eases back with the sim's", () => {
    const { game, me, viper } = stage();
    const pose = () => DEBUG_EXT.soldier!.pose!(me.id as never) as { aim: number } | null;
    const cursor = Math.atan2(0, 10);
    game.puppets.set(viper.id, { aimAngle: -Math.PI / 2, buttons: BUTTON.Fire });
    let hitAt = -1;
    for (let i = 0; i < 60 && hitAt < 0; i++) {
      game.advance(DT);
      if (me.punch !== 0) hitAt = game.sim.state.time;
    }
    game.puppets.set(viper.id, { aimAngle: -Math.PI / 2 });
    expect(hitAt).toBeGreaterThan(0);
    // The round crossed its facing from its right (travelling −y): the aim turns left (−).
    expect(me.punch).toBeLessThan(0);
    const flight = 5 / TRACER_SPEED;
    if (game.sim.state.time < hitAt + flight * 0.5) expect(livePunch(me.id)).toBe(0);
    while (game.sim.state.time < hitAt + flight + 2 * TICK_DT) game.advance(DT);
    const shown = livePunch(me.id);
    expect(shown).toBeLessThan(0);
    // Within about a tick of the sim's own spring (the frame's time runs up to a tick behind the sim's).
    expect(Math.abs(shown - me.punch)).toBeLessThan(Math.abs(me.punch) * 0.35 + 1e-4);
    expect(pose()!.aim).toBeCloseTo(cursor + shown, 9);
    while (game.sim.state.time < hitAt + 1) game.advance(DT);
    expect(me.punch).toBe(0);
    expect(livePunch(me.id)).toBe(0);
    expect(pose()!.aim).toBeCloseTo(cursor, 9);
  });

  test("the punch never passes the cap on screen either", () => {
    const { game, me, viper } = stage();
    game.puppets.set(viper.id, { aimAngle: -Math.PI / 2, buttons: BUTTON.Fire });
    let most = 0;
    for (let i = 0; i < 240; i++) {
      game.advance(DT);
      most = Math.max(most, Math.abs(livePunch(me.id)));
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(PUNCH.max + 1e-12);
  });
});
