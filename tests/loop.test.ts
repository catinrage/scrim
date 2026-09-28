import { describe, expect, test } from "bun:test";
import { FixedStep } from "../src/client/loop";
import { Interpolator, lerpAngle, type Pose } from "../src/client/interpolate";
import { CommandSampler } from "../src/client/controls";
import type { Action, InputSource } from "../src/core/input";
import { BUTTON } from "../src/sim/command";
import { createState, createSoldier } from "../src/sim/state";
import { TICK_DT, TICK_RATE } from "../src/sim/types";
import { addAt, rangeSim } from "./sim-fixtures";

describe("FixedStep", () => {
  test("runs one tick per 1/64 s and carries the remainder", () => {
    const loop = new FixedStep();
    expect(loop.advance(TICK_DT * 0.5)).toBe(0);
    expect(loop.alpha).toBeCloseTo(0.5, 9);
    expect(loop.advance(TICK_DT * 0.75)).toBe(1);
    expect(loop.alpha).toBeCloseTo(0.25, 9);
    expect(loop.advance(TICK_DT * 3)).toBe(3);
    expect(loop.alpha).toBeCloseTo(0.25, 9);
  });

  test("a second of 60 fps frames runs exactly 64 ticks", () => {
    const loop = new FixedStep();
    let ticks = 0;
    for (let i = 0; i < 60; i++) ticks += loop.advance(1 / 60);
    expect(ticks).toBe(TICK_RATE);
  });

  test("slow motion scales time; zero pauses", () => {
    const loop = new FixedStep();
    loop.timeScale = 0.25;
    let ticks = 0;
    for (let i = 0; i < 60; i++) ticks += loop.advance(1 / 60);
    expect(ticks).toBe(TICK_RATE / 4);
    loop.timeScale = 0;
    expect(loop.advance(1)).toBe(0);
  });

  test("a long hitch is capped and its remainder dropped", () => {
    const loop = new FixedStep(TICK_DT, 8);
    expect(loop.advance(1)).toBe(8);
    expect(loop.alpha).toBe(0);
    expect(loop.advance(0)).toBe(0);
  });
});

describe("Interpolator", () => {
  test("blends previous and current positions by alpha", () => {
    const st = createState(1);
    const s = createSoldier(7, { name: "a", team: 0, x: 1, y: 2, aim: 0 });
    st.soldiers.push(s);
    const interp = new Interpolator();
    interp.capture(st);
    s.x = 3;
    s.y = 6;
    const out: Pose = { x: 0, y: 0, z: 0, angle: 0 };
    interp.pose(s.id, s.x, s.y, 0, 0, 0.25, out);
    expect(out.x).toBeCloseTo(1.5, 9);
    expect(out.y).toBeCloseTo(3, 9);
    interp.pose(s.id, s.x, s.y, 0, 0, 1, out);
    expect(out).toMatchObject({ x: 3, y: 6 });
  });

  test("unknown or reset entities draw at their current pose", () => {
    const interp = new Interpolator();
    const out: Pose = { x: 0, y: 0, z: 0, angle: 0 };
    interp.pose(99, 4, 5, 1, 0.3, 0.5, out);
    expect(out).toEqual({ x: 4, y: 5, z: 1, angle: 0.3 });
  });

  test("a respawn is a jump, not a glide: the frame after it draws the soldier at the spawn", () => {
    // Regression: the interpolator kept the corpse's pose, so for a frame the body, the fog eye and
    // the name tag sat midway between the corpse and the spawn (17 m from both on Dust Yard).
    const sim = rangeSim();
    const s = addAt(sim, 40.5, 4.5);
    const interp = new Interpolator();
    const unfollow = interp.follow(sim.events);
    s.alive = false;
    s.hp = 0;
    s.respawnTimer = TICK_DT / 2;
    interp.capture(sim.state);
    sim.step(new Map());
    expect(s.alive).toBe(true);
    const spawn = { x: s.x, y: s.y };
    expect(Math.hypot(spawn.x - 40.5, spawn.y - 4.5)).toBeGreaterThan(10);
    const out: Pose = { x: 0, y: 0, z: 0, angle: 0 };
    interp.pose(s.id, s.x, s.y, 0, s.aim, 0.5, out);
    expect(out.x).toBeCloseTo(spawn.x, 9);
    expect(out.y).toBeCloseTo(spawn.y, 9);
    // The next tick blends again as usual.
    interp.capture(sim.state);
    sim.step(new Map());
    interp.pose(s.id, s.x, s.y, 0, s.aim, 0.5, out);
    expect(Math.hypot(out.x - spawn.x, out.y - spawn.y)).toBeLessThan(0.2);
    // A soldier who leaves is forgotten too (ids are never reused within a sim, but restarts reuse them).
    interp.capture(sim.state);
    sim.removeSoldier(s.id);
    interp.pose(s.id, 1, 1, 0, 0, 0.5, out);
    expect(out).toMatchObject({ x: 1, y: 1 });
    unfollow();
  });

  test("angles take the short way round", () => {
    expect(lerpAngle(3.0, -3.0, 0.5)).toBeCloseTo(Math.PI, 2);
    expect(lerpAngle(0.1, -0.1, 0.5)).toBeCloseTo(0, 9);
  });
});

/** A scripted InputSource for tests. */
class FakeInput implements InputSource {
  down = new Set<Action>();
  pressedNow = new Set<Action>();
  mouseX = 0;
  mouseY = 0;
  mouseInside = false;
  viewWidth = 100;
  viewHeight = 100;
  move = { x: 0, y: 0 };
  isDown(a: Action) {
    return this.down.has(a);
  }
  pressed(a: Action) {
    return this.pressedNow.has(a);
  }
  released() {
    return false;
  }
  moveVector() {
    return this.move;
  }
  aimStick() {
    return null;
  }
}

describe("CommandSampler", () => {
  const aim = { angle: 0.5, dist: 3 };

  test("a tap between ticks is latched into the next tick only", () => {
    const input = new FakeInput();
    const sampler = new CommandSampler();
    input.pressedNow.add("reload");
    input.pressedNow.add("slot2");
    sampler.latch(input);
    input.pressedNow.clear();
    const first = sampler.next(input, aim);
    expect(first.buttons & BUTTON.Reload).toBe(BUTTON.Reload);
    expect(first.slot).toBe(1);
    const second = sampler.next(input, aim);
    expect(second.buttons).toBe(0);
    expect(second.slot).toBe(-1);
  });

  test("held buttons stay down on every tick", () => {
    const input = new FakeInput();
    const sampler = new CommandSampler();
    input.down.add("fire");
    input.down.add("walk");
    input.move = { x: 0, y: -1 };
    for (let i = 0; i < 3; i++) {
      const c = sampler.next(input, aim);
      expect(c.buttons).toBe(BUTTON.Fire | BUTTON.Walk);
      expect(c.moveY).toBe(-1);
      expect(c.aimAngle).toBe(0.5);
    }
  });

  test("impulse buttons (wheel, Q) come only from presses, never from a held key", () => {
    const input = new FakeInput();
    const sampler = new CommandSampler();
    input.down.add("last");
    input.pressedNow.add("last");
    sampler.latch(input);
    input.pressedNow.clear();
    expect(sampler.next(input, aim).buttons & BUTTON.Last).toBe(BUTTON.Last);
    // Still held: not sent again (the sim acts on every tick the bit is set).
    expect(sampler.next(input, aim).buttons & BUTTON.Last).toBe(0);
    // Two wheel notches on consecutive frames are two impulses.
    for (let i = 0; i < 2; i++) {
      input.pressedNow.add("next");
      sampler.latch(input);
      input.pressedNow.clear();
      expect(sampler.next(input, aim).buttons & BUTTON.Next).toBe(BUTTON.Next);
    }
  });

  test("disabled sampling idles but keeps the aim", () => {
    const input = new FakeInput();
    const sampler = new CommandSampler();
    input.down.add("fire");
    input.move = { x: 1, y: 0 };
    sampler.enabled = false;
    const c = sampler.next(input, aim);
    expect(c).toMatchObject({ moveX: 0, moveY: 0, buttons: 0, aimAngle: 0.5 });
  });
});
