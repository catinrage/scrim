/**
 * The feedback round's effects (client): a smoke cloud's puffs shouldered out
 * of the holes carved through it and cut there by the shader (CarvedSmoke),
 * smoke thrown out of a new hole.
 */
import { describe, expect, test } from "bun:test";
import { LIT_KIND } from "../src/client/particles";
import { carveAside } from "../src/client/systems/effects-carve";
import type { CarveView } from "../src/render/frame";
import { harness, kinds } from "./effects-fixtures";

const tunnel: CarveView = { ax: 10, ay: 5, bx: 16, by: 5, radius: 0.45, fill: 0 };
const blast: CarveView = { ax: 12, ay: 5, bx: 12, by: 5, radius: 3, fill: 0 };

describe("a cloud's puffs and its holes", () => {
  test("a puff in a tunnel is shouldered out sideways, away from its axis; one clear of it stays", () => {
    const out = { x: 0, y: 0 };
    carveAside([tunnel], 13, 5.2, 1.4, out);
    expect(out.x).toBeCloseTo(13, 9);
    expect(out.y).toBeGreaterThan(5.2);
    carveAside([tunnel], 13, 4.8, 1.4, out);
    expect(out.y).toBeLessThan(4.8);
    carveAside([tunnel], 13, 7, 1.4, out);
    expect(out).toEqual({ x: 13, y: 7 });
    // A closed hole moves nothing.
    carveAside([{ ...tunnel, radius: 0 }], 13, 5.2, 1.4, out);
    expect(out).toEqual({ x: 13, y: 5.2 });
  });

  test("a blast's hole shoves its puffs out toward its rim", () => {
    const out = { x: 0, y: 0 };
    carveAside([blast], 13, 5, 1.2, out);
    expect(out.y).toBeCloseTo(5, 9);
    expect(out.x).toBeGreaterThan(14.5);
  });

  test("a bullet's tunnel throws wisps off its walls; a blast's hole a ring of smoke racing out", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.ctx.sim.state.smokes.push({ id: 90, x: me.x + 6, y: me.y, age: 5, duration: 15, radius: 3.5, carves: [] });
    h.emit("smokeCarve", { smokeId: 90, source: "bullet", ax: me.x + 2.5, ay: me.y, bx: me.x + 9.5, by: me.y, radius: 0.45, refill: 1.75 });
    const wisps = kinds(h.ctx.lit).get(LIT_KIND.Smoke) ?? 0;
    expect(wisps).toBeGreaterThan(8);
    h.emit("smokeCarve", { smokeId: 90, source: "blast", ax: me.x + 6, ay: me.y, bx: me.x + 6, by: me.y, radius: 4.5, refill: 3 });
    expect((kinds(h.ctx.lit).get(LIT_KIND.Smoke) ?? 0) - wisps).toBeGreaterThan(12);
  });

  test("the cloud's own puffs are drawn as carved smoke", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.ctx.sim.state.smokes.push({ id: 91, x: me.x + 5, y: me.y, age: 5, duration: 15, radius: 3.5, carves: [] });
    const view = h.build();
    let carved = 0;
    for (let i = 0; i < view.lit.count; i++) if (Math.floor(view.lit.data[i * 12 + 11]! + 0.001) === LIT_KIND.CarvedSmoke) carved++;
    expect(carved).toBeGreaterThanOrEqual(20);
  });
});
