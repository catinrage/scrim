/**
 * Fire drawn as a volume (the fire-look track; client/fire-volume.ts): its quad covers the whole volume as the camera
 * sees it — its top's disc, leaned downwind, and its base's, drawn in toward the view's centre by the perspective —
 * and its uExtra carries a pool's flood, its mode's numbers and the march's span.
 */
import { describe, expect, test } from "bun:test";
import { FIRE_MODE, fireExtra, fireQuad, fireVolume, FireVolumes, solidsNear, type FireQuad } from "../src/client/fire-volume";
import { EntityList } from "../src/client/frame-builder";
import type { CameraView } from "../src/render/frame";

const cam: CameraView = { x: 0, y: 0, viewHeight: 15, height: 20 };

/** Does the quad (at the volume's top) cover the disc of radius r round (x, y) on its plane? */
const covers = (q: FireQuad, x: number, y: number, r: number): boolean => Math.abs(x - q.x) + r <= q.half + 1e-9 && Math.abs(y - q.y) + r <= q.half + 1e-9;

describe("a fire volume's quad", () => {
  test("under the camera: centred on the fire, as wide as its reach", () => {
    const v = fireVolume(FIRE_MODE.Pool);
    Object.assign(v, { x: 0, y: 0, reach: 1.5, top: 2.4 });
    const q = fireQuad(cam, v, { x: 0, y: 0, half: 0 });
    expect(Math.hypot(q.x, q.y)).toBeLessThan(1e-9);
    expect(q.half).toBeGreaterThanOrEqual(1.5);
    expect(q.half).toBeLessThan(1.8);
  });

  test("off to the side: over its top and its base, which the perspective draws in toward the view's centre", () => {
    const v = fireVolume(FIRE_MODE.Pool);
    Object.assign(v, { x: 10, y: -6, ground: 0, reach: 1.2, top: 2.5, bottom: 0 });
    const q = fireQuad(cam, v, { x: 0, y: 0, half: 0 });
    // The base (height 0) seen on the plane of the top (2.5 m): toward the camera by (20 − 2.5) / 20.
    const k = (cam.height - 2.5) / cam.height;
    expect(covers(q, 10, -6, 1.2)).toBe(true);
    expect(covers(q, 10 * k, -6 * k, 1.2 * k)).toBe(true);
    expect(q.x).toBeLessThan(10);
  });

  test("leaning downwind: over its leaned top too", () => {
    const v = fireVolume(FIRE_MODE.Body);
    Object.assign(v, { x: 2, y: 1, ground: 0, reach: 0.5, top: 2.3, bottom: 0, leanX: 0.4, leanY: 0 });
    const q = fireQuad(cam, v, { x: 0, y: 0, half: 0 });
    expect(covers(q, 2 + 0.4 * 2.3, 1, 0.5)).toBe(true);
    expect(covers(q, 2, 1, 0.5)).toBe(true);
  });
});

describe("a fire volume's numbers", () => {
  test("its steps test the walls only when a wall or a block stands within its reach", () => {
    // A 1 m block at tile (5, 5) on a flat floor.
    const map = { heightAt: (tx: number, ty: number) => (tx === 5 && ty === 5 ? 1 : 0) };
    expect(solidsNear(map, 5.5, 3.0, 1.2, 0)).toBe(false);
    expect(solidsNear(map, 5.5, 3.5, 1.6, 0)).toBe(true);
    // On the block's own top it burns on its ground.
    expect(solidsNear(map, 5.5, 5.5, 0.4, 1)).toBe(false);
  });

  test("its uExtra: the flood's window and rows, its mode's numbers, the march from its top to its bottom", () => {
    const v = fireVolume(FIRE_MODE.Pool);
    Object.assign(v, { ground: 0.5, top: 2, bottom: 0, m0: 1.7, m1: 0.6, m2: -0.8 });
    v.flood = { x0: 3, y0: 4, w: 3, h: 2, rows: [0b101, 0b011], cx: 4, cy: 4, reach: 2 };
    const e = fireExtra(v, new Float32Array(64));
    expect([...e.subarray(0, 6)]).toEqual([3, 4, 3, 2, 0b101, 0b011]);
    expect([...e.subarray(20, 23)].map((x) => +x.toFixed(4))).toEqual([1.7, 0.6, -0.8]);
    expect([...e.subarray(24, 27)]).toEqual([2.5, 0.5, 1]);
    // Its reach (a ray passing wider is skipped) and whether its steps test the walls.
    v.reach = 1.5;
    v.walls = false;
    expect([...fireExtra(v, e).subarray(28, 30)]).toEqual([1.5, 0]);
    v.flood = null;
    expect(fireExtra(v, e)[2]).toBe(0);
  });

  test("a system draws at most its cap a frame, and none off the view (they do not count)", () => {
    const list = new EntityList();
    const fires = new FireVolumes(3);
    const v = fireVolume(FIRE_MODE.Pool);
    fires.begin();
    Object.assign(v, { x: 60, y: 0 });
    expect(fires.draw(list, cam, v)).toBe(false);
    Object.assign(v, { x: 1, y: 1 });
    const drawn = [0, 1, 2, 3, 4].map(() => fires.draw(list, cam, v));
    expect(drawn).toEqual([true, true, true, false, false]);
    expect(list.items).toHaveLength(3);
  });

  test("each volume a frame draws keeps a buffer of its own, reused frame after frame", () => {
    const list = new EntityList();
    const fires = new FireVolumes();
    const v = fireVolume(FIRE_MODE.Ball);
    fires.begin();
    fires.draw(list, cam, v);
    fires.draw(list, cam, v);
    expect(list.items).toHaveLength(2);
    expect(list.items[0]!.shader).toBe("fire");
    expect(list.items[0]!.extra).not.toBe(list.items[1]!.extra);
    const first = list.items[0]!.extra;
    list.clear();
    fires.begin();
    fires.draw(list, cam, v);
    expect(list.items[0]!.extra).toBe(first);
    expect(list.items[0]!.params[4]).toBe(FIRE_MODE.Ball);
  });
});
