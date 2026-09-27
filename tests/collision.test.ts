import { describe, expect, test } from "bun:test";
import { moveCircle } from "../src/sim/collision";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { SOLID } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { MOVE, moveSoldier } from "../src/sim/soldiers";
import { createSoldier } from "../src/sim/state";
import { idleCommand, BUTTON, type Command } from "../src/sim/command";
import { TICK_DT } from "../src/sim/types";
import { WEAPONS } from "../src/sim/weapons-data";

// 9 x 7 room: walls of each height inside.
const ROOM = new GameMap(
  parseMap({
    id: "room",
    name: "Room",
    map: [
      "HHHHHHHHH", //
      "H.......H",
      "H.A..#..H",
      "H....#..H",
      "H....n..H",
      "H....x..H",
      "HHHHHHHHH",
    ],
  }),
);

describe("GameMap", () => {
  test("outside the map counts as a tall wall", () => {
    expect(ROOM.isBlocked(-1, 3)).toBe(true);
    expect(ROOM.solidAt(100, 100)).toBe(SOLID.Tall);
    expect(ROOM.heightAt(-5, 0)).toBeCloseTo(3.0, 5);
  });

  test("every solid height blocks bodies; floors do not", () => {
    expect(ROOM.isBlocked(5, 2)).toBe(true); // wall
    expect(ROOM.isBlocked(5, 4)).toBe(true); // low
    expect(ROOM.isBlocked(5, 5)).toBe(true); // crate
    expect(ROOM.isBlocked(3, 3)).toBe(false);
    expect(ROOM.floorSurface(3, 3)).toBe("sand");
    expect(ROOM.wallSurface(5, 5)).toBe("wood");
  });
});

describe("moveCircle", () => {
  test("stops a circle at a wall face", () => {
    const r = moveCircle(ROOM, [], 4.0, 2.5, 0.3, 2, 0);
    expect(r.hit).toBe(true);
    expect(r.x).toBeCloseTo(5 - 0.3, 5);
    expect(r.y).toBeCloseTo(2.5, 5);
  });

  test("slides along a wall when moving diagonally into it", () => {
    const r = moveCircle(ROOM, [], 4.5, 3.5, 0.3, 1, 0.6);
    expect(r.x).toBeCloseTo(4.7, 5);
    expect(r.y).toBeGreaterThan(3.5);
  });

  test("never tunnels through a one-tile wall at high speed", () => {
    for (const dx of [1, 2, 4, 8]) {
      const r = moveCircle(ROOM, [], 4.2, 3.5, 0.3, dx, 0);
      expect(r.x).toBeLessThanOrEqual(5 - 0.3 + 1e-9);
    }
  });

  test("pushes out of round obstacles", () => {
    const r = moveCircle(ROOM, [{ x: 3, y: 1.5, r: 0.3 }], 2.0, 1.5, 0.3, 0.5, 0);
    expect(Math.hypot(r.x - 3, r.y - 1.5)).toBeGreaterThanOrEqual(0.6 - 1e-9);
  });
});

describe("soldier movement", () => {
  const cmd = (moveX: number, moveY: number, buttons = 0): Command => ({ ...idleCommand(), moveX, moveY, buttons });

  test("accelerates to the weapon's run speed and no further", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 2.5, y: 1.5 });
    const top = WEAPONS.carbine.runSpeed;
    moveSoldier(s, cmd(1, 0), ROOM, [], TICK_DT);
    expect(s.vx).toBeCloseTo(MOVE.accel * TICK_DT, 6);
    for (let i = 0; i < 20; i++) moveSoldier(s, cmd(1, 0), ROOM, [], TICK_DT);
    expect(s.vx).toBeCloseTo(top, 6);
  });

  test("walking halves the speed", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 1.5, y: 1.5 });
    for (let i = 0; i < 40; i++) moveSoldier(s, cmd(0, 1, BUTTON.Walk), ROOM, [], TICK_DT);
    expect(s.walking).toBe(true);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(WEAPONS.carbine.runSpeed * MOVE.walkFactor, 6);
  });

  test("stops within a short distance when input is released", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 1.5, y: 1.5 });
    for (let i = 0; i < 30; i++) moveSoldier(s, cmd(0, 1), ROOM, [], TICK_DT);
    const y0 = s.y;
    let ticks = 0;
    while (Math.hypot(s.vx, s.vy) > 0 && ticks < 64) {
      moveSoldier(s, cmd(0, 0), ROOM, [], TICK_DT);
      ticks++;
    }
    expect(ticks).toBeLessThan(10);
    expect(s.y - y0).toBeLessThan(0.3);
  });

  test("footsteps land once per stride", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 1.5, y: 1.5 });
    let steps = 0;
    for (let i = 0; i < 64; i++) if (moveSoldier(s, cmd(0, 1), ROOM, [], TICK_DT).step) steps++;
    expect(steps).toBeGreaterThan(0);
    // Only stride-length pieces were walked (the rest remains in s.stride).
    expect(steps).toBeLessThanOrEqual(Math.ceil((s.y - 1.5) / MOVE.stride));
  });

  test("sliding into a wall keeps only the along-wall velocity", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 4.6, y: 3.5 });
    for (let i = 0; i < 30; i++) moveSoldier(s, cmd(0.7071, 0.7071), ROOM, [], TICK_DT);
    expect(s.x).toBeLessThanOrEqual(4.7 + 1e-9);
    expect(Math.abs(s.vx)).toBeLessThan(0.5);
  });
});

describe("pathfinding", () => {
  test("routes around the wall", () => {
    const path = findPath(ROOM, 3, 3, 7, 3);
    expect(path).not.toBeNull();
    expect(path!.at(-1)).toEqual({ x: 7.5, y: 3.5 });
    for (const p of path!) expect(ROOM.isWalkable(Math.floor(p.x), Math.floor(p.y))).toBe(true);
  });
});
