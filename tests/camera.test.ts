import { describe, expect, test } from "bun:test";
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT, Camera, LOOK_AHEAD, LOOK_AHEAD_MAX, lookAheadTarget } from "../src/client/camera";

describe("look-ahead", () => {
  test("leans 30% of the way toward the aim point", () => {
    const t = lookAheadTarget({ x: 10, y: 10 }, { x: 14, y: 7 });
    expect(t.x).toBeCloseTo(10 + 4 * LOOK_AHEAD, 9);
    expect(t.y).toBeCloseTo(10 - 3 * LOOK_AHEAD, 9);
  });

  test("is capped at about 5 tiles", () => {
    const t = lookAheadTarget({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(t.x).toBeCloseTo(LOOK_AHEAD_MAX, 9);
    expect(t.y).toBe(0);
    const d = lookAheadTarget({ x: 0, y: 0 }, { x: -60, y: 80 });
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(LOOK_AHEAD_MAX, 9);
  });

  test("the camera settles on the leaned target", () => {
    const cam = new Camera();
    cam.snap(0, 0);
    for (let i = 0; i < 240; i++) cam.update(1 / 60, { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(cam.x).toBeCloseTo(3, 3);
    expect(cam.y).toBeCloseTo(0, 6);
  });

  test("default view: ~15 tiles tall from ~20.4 m, a ~40° field of view like Sonic Sense", () => {
    expect(BASE_VIEW_HEIGHT).toBe(15);
    expect(CAMERA_HEIGHT).toBeCloseTo(20.4, 6);
    const fov = 2 * Math.atan(BASE_VIEW_HEIGHT / 2 / CAMERA_HEIGHT);
    const sonic = 2 * Math.atan(12.5 / 2 / 17);
    expect(Math.abs(fov - sonic)).toBeLessThan(0.02);
  });
});

describe("screen ↔ world", () => {
  test("the screen centre is the camera; edges are half a view away on the floor", () => {
    const cam = new Camera();
    cam.snap(20, 10);
    const c = cam.screenToWorld(0.5, 0.5, 16 / 9);
    expect(c.x).toBeCloseTo(20, 9);
    expect(c.y).toBeCloseTo(10, 9);
    const top = cam.screenToWorld(0.5, 0, 16 / 9);
    expect(top.y).toBeCloseTo(10 - BASE_VIEW_HEIGHT / 2, 9);
  });

  test("unprojecting at chest height pulls the point toward the camera", () => {
    const cam = new Camera();
    cam.snap(0, 0);
    const floor = cam.screenToWorld(1, 0.5, 1);
    const chest = cam.screenToWorld(1, 0.5, 1, 1.2);
    expect(chest.x).toBeLessThan(floor.x);
    expect(chest.x).toBeCloseTo(floor.x * (1 - 1.2 / CAMERA_HEIGHT), 9);
  });

  test("worldToScreen inverts screenToWorld at any height", () => {
    const cam = new Camera();
    cam.snap(5, -3);
    for (const z of [0, 1.2, 2.2]) {
      const w = cam.screenToWorld(0.8, 0.3, 16 / 9, z);
      const s = cam.worldToScreen(w.x, w.y, 16 / 9, z);
      expect(s.x).toBeCloseTo(0.8, 9);
      expect(s.y).toBeCloseTo(0.3, 9);
    }
  });

  test("shake stays off when disabled, and decays when on", () => {
    const cam = new Camera();
    cam.shakeScale = 0;
    cam.shake(1);
    cam.update(1 / 60, { x: 0, y: 0 }, { x: 0, y: 0 });
    expect(cam.view().x).toBeCloseTo(cam.x, 12);
    const on = new Camera();
    on.shake(1);
    for (let i = 0; i < 120; i++) on.update(1 / 60, { x: 0, y: 0 }, { x: 0, y: 0 });
    expect(Math.abs(on.view().x - on.x)).toBeLessThan(1e-6);
  });
});
