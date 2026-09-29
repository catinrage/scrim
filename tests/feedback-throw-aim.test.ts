/**
 * One throw, aimed at the cursor — on the screen (feedback round): the cursor
 * aims a gun at chest height (shots land where the crosshair is drawn), but a
 * grenade at the floor under it, so the landing ring and the grenade sit on
 * the crosshair, not a few per cent of its distance from the screen's centre
 * short of it.
 */
import { describe, expect, test } from "bun:test";
import { cursorAimHeight } from "../src/client/aim";
import { Camera } from "../src/client/camera";
import { ITEMS } from "../src/sim/content";
import { GameMap } from "../src/sim/game-map";
import { throwArc } from "../src/sim/projectiles/projectile";
import { parseMap } from "../src/sim/map-parser";
import { AIM_HEIGHT } from "../src/sim/types";

/** Open sand, 60 × 40. */
const SAND = new GameMap(parseMap({ id: "sand", name: "Sand", map: Array.from({ length: 40 }, (_, y) => (y === 20 ? "A" + ".".repeat(59) : ".".repeat(60))) }));
const ASPECT = 16 / 9;

/** Where the cursor's throw lands, on the screen (0..1), with the camera where it settles for that aim, `item` in hand. */
function landingOnScreen(u: number, v: number, item: string): { x: number; y: number } {
  const held = ITEMS.get(item);
  const me = { x: 20.5, y: 20.5 };
  const cam = new Camera();
  // The camera leans toward the aim; let it settle for this cursor (the aim moves with it).
  cam.snap(me.x, me.y);
  let aim = cam.screenToWorld(u, v, ASPECT, cursorAimHeight(held));
  for (let i = 0; i < 200; i++) {
    cam.update(1 / 60, me, aim);
    aim = cam.screenToWorld(u, v, ASPECT, cursorAimHeight(held));
  }
  const arc = throwArc(SAND, { x: me.x, y: me.y, aim: Math.atan2(aim.y - me.y, aim.x - me.x), aimDist: Math.hypot(aim.x - me.x, aim.y - me.y) }, "he");
  return cam.worldToScreen(arc.end.x, arc.end.y, ASPECT, arc.end.z);
}

describe("a grenade aimed with the mouse", () => {
  test("aims at the floor; a gun at chest height (the item's `aim`); nothing in hand at chest height", () => {
    for (const id of ["he", "flash", "smoke"]) expect(cursorAimHeight(ITEMS.get(id))).toBe(0);
    for (const id of ["carbine", "scattergun", "longshot", "sidearm", "knife"]) expect(cursorAimHeight(ITEMS.get(id))).toBe(AIM_HEIGHT);
    expect(cursorAimHeight(null)).toBe(AIM_HEIGHT);
  });

  test("lands under the cursor, near or far, in any direction", () => {
    for (const [u, v] of [
      [0.7, 0.5],
      [0.92, 0.5],
      [0.5, 0.1],
      [0.2, 0.85],
      [0.85, 0.2],
    ] as const) {
      const p = landingOnScreen(u, v, "he");
      // Within a pixel or two of 1280 × 720.
      expect(Math.abs(p.x - u) * 1280).toBeLessThan(2);
      expect(Math.abs(p.y - v) * 720).toBeLessThan(2);
    }
  });

  test("aimed at chest height instead, it would land short of the cursor, toward the screen's centre", () => {
    const p = landingOnScreen(0.92, 0.5, "carbine");
    expect((0.92 - p.x) * 1280).toBeGreaterThan(10);
  });
});
