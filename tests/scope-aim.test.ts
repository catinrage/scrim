import { describe, expect, test } from "bun:test";
import { Camera, type Point } from "../src/client/camera";
import { SCOPE_HOLD, SCOPE_MIN_DIST, ScopeAim } from "../src/client/scope-aim";
import { AIM_HEIGHT } from "../src/sim/types";

const ASPECT = 16 / 9;
const DT = 1 / 60;
const ME: Point = { x: 40, y: 30 };
/** Scope push per level, as effects-post pushes the camera. */
const PUSH = [0, 7, 12];

const along = (aim: Point, angle: number): number => (aim.x - ME.x) * Math.cos(angle) + (aim.y - ME.y) * Math.sin(angle);
const turned = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/**
 * The game's scoped loop (client/game.ts updateAim + camera): the cursor, read through the pushed camera, is
 * clamped by ScopeAim, whose axis the camera is pushed along. `cursor(t)` is in normalised screen coordinates.
 */
function scoped(level: number, cursor: (t: number) => Point, seconds: number, facing = 0) {
  const camera = new Camera();
  camera.shakeScale = 0;
  camera.snap(ME.x, ME.y);
  const scope = new ScopeAim();
  const axes: number[] = [];
  const aims: Point[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    camera.scopePush += (PUSH[level]! - camera.scopePush) * (1 - Math.exp(-6 * DT));
    const c = cursor(i * DT);
    const aim = camera.screenToWorld(c.x, c.y, ASPECT, AIM_HEIGHT);
    scope.update(DT, level, ME, facing, aim);
    camera.scopeAngle = scope.angle;
    camera.update(DT, ME, aim);
    axes.push(scope.angle);
    aims.push(aim);
  }
  return { axes, aims };
}

describe("sniper scope aim (client/scope-aim.ts)", () => {
  test("unscoped, the aim is left alone", () => {
    const scope = new ScopeAim();
    const aim = { x: ME.x + 1, y: ME.y };
    scope.update(DT, 0, ME, 0, aim);
    expect(aim).toEqual({ x: ME.x + 1, y: ME.y });
  });

  test("scoping in with the cursor on the player starts along the facing and pushes the aim out", () => {
    const scope = new ScopeAim();
    const aim = { x: ME.x + 0.2, y: ME.y + 0.1 };
    scope.update(DT, 1, ME, Math.PI / 2, aim);
    expect(scope.angle).toBeCloseTo(Math.PI / 2, 5);
    expect(along(aim, scope.angle)).toBeCloseTo(SCOPE_MIN_DIST[1], 5);
  });

  test("dragging the cursor back toward the player never flips the view, and the aim stays out", () => {
    for (const level of [1, 2]) {
      // Scoped in aiming right, then dragged left across the screen to the player's side and past it.
      const { axes, aims } = scoped(level, (t) => ({ x: Math.max(0.01, 0.8 - t * 0.35), y: 0.5 }), 4);
      for (let i = 0; i < axes.length; i++) {
        expect(turned(axes[i]!, 0)).toBeLessThan(0.01);
        expect(along(aims[i]!, axes[i]!)).toBeGreaterThanOrEqual(SCOPE_MIN_DIST[level]! - 1e-9);
      }
    }
  });

  test("small mouse moves near the scope's centre do not turn the view", () => {
    let seed = 7;
    const jitter = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * (4 / 720);
    const { axes } = scoped(2, (t) => (t < 0.5 ? { x: 0.75, y: 0.5 } : { x: 0.5 + jitter(), y: 0.52 + jitter() }), 4);
    const settled = axes[90]!;
    for (const a of axes.slice(90)) expect(turned(a, settled)).toBeLessThan(0.001);
  });

  test("holding the cursor toward a side turns the view smoothly until the aim is back within the hold", () => {
    const { axes, aims } = scoped(2, (t) => (t < 0.5 ? { x: 0.75, y: 0.5 } : { x: 0.6, y: 0.1 }), 5);
    let worst = 0;
    for (let i = 1; i < axes.length; i++) worst = Math.max(worst, turned(axes[i]!, axes[i - 1]!));
    expect(worst).toBeLessThan((1 * Math.PI) / 180);
    const last = axes.length - 1;
    expect(turned(axes[last]!, axes[0]!)).toBeGreaterThan(0.2); // it did pan
    const end = aims[last]!;
    const aimAngle = Math.atan2(end.y - ME.y, end.x - ME.x);
    expect(turned(aimAngle, axes[last]!)).toBeLessThanOrEqual(SCOPE_HOLD + 0.01); // and settled
  });

  test("a debug aim override is kept as given while the axis still follows it", () => {
    const scope = new ScopeAim();
    const aim = { x: ME.x + 12, y: ME.y };
    scope.update(DT, 2, ME, 0, aim);
    const close = { x: ME.x + 2, y: ME.y };
    scope.update(DT, 2, ME, 0, close, false);
    expect(close).toEqual({ x: ME.x + 2, y: ME.y });
  });

  test("the camera is pushed along the scope's axis, not re-read from the aim", () => {
    const camera = new Camera();
    camera.shakeScale = 0;
    camera.snap(ME.x, ME.y);
    camera.scopePush = 12;
    camera.scopeAngle = Math.PI / 2;
    for (let i = 0; i < 240; i++) camera.update(DT, ME, { x: ME.x + 0.001, y: ME.y }); // an aim that points right
    expect(camera.y - ME.y).toBeGreaterThan(11);
    expect(Math.abs(camera.x - ME.x)).toBeLessThan(0.1);
  });
});
