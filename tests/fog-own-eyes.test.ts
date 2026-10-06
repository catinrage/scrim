/**
 * The world under the fog of war shows what the player's own eyes see (owner, 2026-10-06; Counter-Strike's yardstick):
 *
 * - **the line rule, exactly, both ways**: a body is drawn where the line from the player's eye (1.6 m standing,
 *   0.75 m crouched) to it at its own height clears every solid — the perception service's rule (sim/perception/
 *   player.ts), so a living soldier is judged at its eyes and a fallen one at the height it lies at, not as if it
 *   stood: crouched behind a low wall, a body lying beyond it is not seen;
 * - **an ally as an enemy**: a friend is drawn only where the player sees it (its name tag and health bar with it);
 *   the radar still shows it.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { FALL_TIME } from "../src/client/rig/death";
import { seenByLocal } from "../src/client/seen";
import { soldierSystem } from "../src/client/systems/soldiers";
import { tagOver } from "../src/ui/floaters";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { soldiersSee } from "../src/sim/los";
import { eyeHeight } from "../src/sim/stance";
import { TICK_DT } from "../src/sim/types";
import { harness, type Harness } from "./effects-fixtures";

/** The test yard's low wall (tiles x 11–15, y 13: 0.95 m); the player just south of it, facing north over it. */
const BEHIND_WALL = { x: 13.5, y: 14.45 } as const;
/** Across the wall, in the open: 5 m north of the player. */
const ACROSS = { x: 13.5, y: 9.5 } as const;
/** The test yard's walled room: hidden from the open yard by its 2.2 m walls. */
const ROOM = { x: 30.5, y: 4.5 } as const;

interface Scene {
  h: Harness;
  /** One soldier's command each tick: held down (Crouch) or not. */
  crouched: Set<number>;
  run(seconds: number): void;
  drawnNear(p: { x: number; y: number }, within?: number): boolean;
}

function scene(fog = true): Scene {
  const h = harness({ fog });
  const sys = soldierSystem();
  sys.attach?.(h.ctx);
  const crouched = new Set<number>();
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      const commands = new Map<number, Command>();
      for (const s of h.ctx.sim.state.soldiers) commands.set(s.id, { ...idleCommand(s.aim), buttons: crouched.has(s.id) ? BUTTON.Crouch : 0 });
      h.step(commands);
      sys.update?.(h.ctx, h.frame(TICK_DT));
    }
  };
  const drawnNear = (p: { x: number; y: number }, within = 0.3) =>
    new FrameBuilder(createPost())
      .build(h.ctx, h.frame(0), [sys])
      .entities.filter((e) => e.shader === "soldier")
      .some((e) => Math.hypot(e.params[0]! - p.x, e.params[1]! - p.y) < within);
  return { h, crouched, run, drawnNear };
}

describe("the line rule from the player's eye, exactly", () => {
  for (const stance of ["standing", "crouched"] as const) {
    test(`${stance} behind a low wall, a soldier across it is drawn exactly when the line between their eyes clears it — standing or crouched`, () => {
      const { h, crouched, run, drawnNear } = scene();
      const me = h.ctx.sim.soldier(h.ctx.localId)!;
      const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
      Object.assign(me, { ...BEHIND_WALL, aim: -Math.PI / 2 });
      Object.assign(them, { ...ACROSS, aim: Math.PI / 2 });
      if (stance === "crouched") crouched.add(me.id);
      for (const theirs of [false, true]) {
        if (theirs) crouched.add(them.id);
        // (Down, then the body's fade out of the fog: client/systems/soldiers.ts SEEN_RATE.)
        run(0.7);
        expect(me.crouch).toBe(stance === "crouched" ? 1 : 0);
        expect(them.crouch).toBe(theirs ? 1 : 0);
        // The perception service's line, eye to eye: standing it clears the low wall (0.95 m); crouched against it,
        // the eye (0.75 m) is under its top (crouch cover), whatever the other's stance.
        const line = soldiersSee(h.ctx.sim.map, [], me.x, me.y, them.x, them.y, eyeHeight(me), eyeHeight(them));
        expect(line).toBe(stance === "standing");
        expect(drawnNear(ACROSS)).toBe(line);
      }
    });
  }

  test("a fallen body is judged at the height it lies at: from behind a low wall a crouched eye does not see it on the floor in the wall's shadow, a standing one does", () => {
    const { h, crouched, run, drawnNear } = scene();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    Object.assign(me, { ...BEHIND_WALL, aim: -Math.PI / 2 });
    Object.assign(them, { ...ACROSS, aim: Math.PI / 2 });
    run(0.3);
    Object.assign(them, { alive: false, hp: 0, respawnTimer: 99 });
    h.emit("death", { victimId: them.id, victimKind: "soldier", killerId: me.id, source: "carbine", x: ACROSS.x, y: ACROSS.y, angle: -Math.PI / 2, headshot: false });
    run(FALL_TIME + 0.5);
    // Standing (1.6 m), the wall's shadow on the floor ends before the body: it is seen where it lies.
    expect(drawnNear(ACROSS, 1.6)).toBe(true);
    // Crouched (0.75 m, under the wall's top), the floor beyond and anything low on it are hidden.
    crouched.add(me.id);
    run(0.6);
    expect(me.crouch).toBe(1);
    expect(h.ctx.visibility.canSee(ACROSS.x, ACROSS.y, 0.3)).toBe(false);
    expect(drawnNear(ACROSS, 1.6)).toBe(false);
  });
});

describe("the fog of war does not show allies either", () => {
  test("an ally out of the player's sight is not drawn; one in sight is; with the fog off, both are", () => {
    for (const fog of [true, false]) {
      const { h, run, drawnNear } = scene(fog);
      const me = h.ctx.sim.soldier(h.ctx.localId)!;
      Object.assign(me, { x: 20.5, y: 12.5, aim: 0 });
      const hidden = h.ctx.sim.addSoldier({ name: "behind walls", team: me.team, isBot: true, x: ROOM.x, y: ROOM.y });
      const open = h.ctx.sim.addSoldier({ name: "in the open", team: me.team, isBot: true, x: 24.5, y: 12.5 });
      run(0.6);
      expect(seenByLocal(h.ctx, hidden)).toBe(!fog);
      expect(seenByLocal(h.ctx, open)).toBe(true);
      expect(drawnNear(ROOM)).toBe(!fog);
      expect(drawnNear({ x: 24.5, y: 12.5 })).toBe(true);
      // The player itself always.
      expect(seenByLocal(h.ctx, me)).toBe(true);
    }
  });

  test("an ally's name tag and health bar stand over it only where the player sees it", () => {
    const over = (friend: boolean, seen: boolean): boolean => tagOver({ own: false, friend, foes: false, seen: () => seen });
    expect([over(true, true), over(true, false)]).toEqual([true, false]);
  });
});
