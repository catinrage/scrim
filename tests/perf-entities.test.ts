import { describe, expect, test } from "bun:test";
import type { CameraView, EntityDraw } from "../src/render/frame";
import { ENTITY_GROUP, entityOnScreen, visibleEntities } from "../src/render/entity-list";

const cam: CameraView = { x: 20, y: 10, viewHeight: 15, height: 20.4 };
const halfH = 7.5;
const halfW = halfH * (16 / 9);

function ent(x: number, y: number, over: Partial<EntityDraw> = {}): EntityDraw {
  return { shader: "prop", x, y, z: 0, rot: 0, hw: 0.5, hh: 0.5, order: 1, params: new Float32Array(16), ...over } as EntityDraw;
}

/** Where a floor-plane point at height z lands in NDC (as projectWorld does). */
function ndc(x: number, y: number, z: number): [number, number] {
  const k = cam.height / (cam.height - z);
  return [((x - cam.x) * k) / halfW, ((y - cam.y) * k) / halfH];
}

describe("entity culling (the renderer's draw list)", () => {
  test("keeps quads in or overlapping the view, drops those that cannot reach it", () => {
    expect(entityOnScreen(ent(20, 10), cam, halfW, halfH)).toBe(true);
    // Just past the right edge, but its half width reaches back in.
    expect(entityOnScreen(ent(20 + halfW + 0.4, 10), cam, halfW, halfH)).toBe(true);
    expect(entityOnScreen(ent(20 + halfW + 1, 10), cam, halfW, halfH)).toBe(false);
    // A training dummy across the map.
    expect(entityOnScreen(ent(9.5, 39.5), cam, halfW, halfH)).toBe(false);
  });

  test("a raised quad is judged where it projects (it leans away from the centre)", () => {
    // A lamp quad at 1.8 m, placed just outside the floor view: projected it lands further out still.
    const lamp = ent(20 + halfW + 0.6, 10, { z: 1.8, hw: 0.3, hh: 0.3 });
    expect(ndc(lamp.x - lamp.hw, lamp.y, lamp.z)[0]).toBeGreaterThan(1);
    expect(entityOnScreen(lamp, cam, halfW, halfH)).toBe(false);
    // The same lamp a metre inside the edge at floor level: its centre projects outside, but its near corner shows.
    const inside = ent(20 + halfW - 1, 10, { z: 1.8, hw: 0.3, hh: 0.3 });
    expect(ndc(inside.x, inside.y, inside.z)[0]).toBeGreaterThan(1);
    expect(ndc(inside.x - inside.hw, inside.y, inside.z)[0]).toBeLessThan(1);
    expect(entityOnScreen(inside, cam, halfW, halfH)).toBe(true);
  });

  test("never drops a quad any of whose corners is on screen (sampled)", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 4000; i++) {
      const e = ent(cam.x + (rnd() * 2 - 1) * 30, cam.y + (rnd() * 2 - 1) * 20, { z: rnd() * 3, rot: rnd() * 6.3, hw: 0.2 + rnd() * 3, hh: 0.2 + rnd() * 3 });
      const c = Math.cos(e.rot);
      const s = Math.sin(e.rot);
      let seen = false;
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]] as const) {
        const [nx, ny] = ndc(e.x + c * u * e.hw - s * v * e.hh, e.y + s * u * e.hw + c * v * e.hh, e.z);
        if (Math.abs(nx) <= 1 && Math.abs(ny) <= 1) seen = true;
      }
      if (seen) expect(entityOnScreen(e, cam, halfW, halfH)).toBe(true);
    }
  });

  test("the list keeps one blend kind, stable by order, and reuses its array", () => {
    const a = ent(20, 10, { order: 6 });
    const b = ent(21, 10, { order: 2 });
    const c = ent(22, 10, { order: 6, additive: true });
    const d = ent(19, 10, { order: 2 });
    const far = ent(90, 90, { order: 1 });
    const out: EntityDraw[] = [];
    const list = visibleEntities([a, b, c, d, far], ENTITY_GROUP.alpha, cam, halfW, halfH, out);
    expect(list).toBe(out);
    expect(list).toEqual([b, d, a]);
    expect(visibleEntities([a, b, c, d, far], ENTITY_GROUP.additive, cam, halfW, halfH, out)).toEqual([c]);
  });
});
