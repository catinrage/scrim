import { describe, expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { tagAnchor, type Projector } from "../src/ui/floaters";

const W = 1280;
const H = 720;

function projector(cam: Camera): Projector {
  return {
    toScreen: (x, y, z) => {
      const p = cam.worldToScreen(x, y, W / H, z);
      return { x: p.x * W, y: p.y * H };
    },
  };
}

/** The drawn soldier's northern edge on screen: its team ring on the floor, shoulders and helmet (CSS px). */
function bodyTop(proj: Projector, x: number, y: number): number {
  const ring = proj.toScreen(x, y - 0.52, 0)!.y;
  const shoulders = proj.toScreen(x, y - 0.3, 1.45)!.y;
  const helmet = proj.toScreen(x, y - 0.18, 1.8)!.y;
  return Math.min(ring, shoulders, helmet);
}

describe("name tags stand clear of the soldier", () => {
  for (const [view, height] of [
    [15, 20.4],
    [9, 12],
    [26, 34],
  ] as const) {
    test(`above the ring and the body anywhere on screen (view ${view} tiles, camera ${height} m)`, () => {
      const cam = new Camera();
      cam.snap(30, 30);
      cam.viewHeight = cam.baseViewHeight = view;
      cam.height = height;
      const proj = projector(cam);
      for (const dy of [-0.45, -0.25, 0, 0.25, 0.46]) {
        for (const dx of [-0.45, 0, 0.45]) {
          const x = 30 + dx * view * (W / H);
          const y = 30 + dy * view;
          const at = tagAnchor(proj, x, y)!;
          const px = H / view;
          expect(bodyTop(proj, x, y) - at.y).toBeGreaterThan(0.08 * px);
          // Not floating far off either: within a metre and a half of the ring's top.
          expect(proj.toScreen(x, y - 0.52, 0)!.y - at.y).toBeLessThan(1.5 * px);
        }
      }
    });
  }

  test("the tag is centred over the drawn body, which leans away from the centre of the screen", () => {
    const cam = new Camera();
    cam.snap(30, 30);
    const proj = projector(cam);
    const at = tagAnchor(proj, 38, 30)!;
    const feet = proj.toScreen(38, 30, 0)!;
    expect(at.x).toBeGreaterThan(feet.x);
  });
});
