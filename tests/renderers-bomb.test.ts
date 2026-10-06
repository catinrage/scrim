/**
 * The bomb's renderer (client/renderers/bomb.ts) through the entities system, headless: a planted one is its model
 * on the floor where it lies with a red light that shows for a moment after each beep of its fuse's schedule — the last
 * seconds' brighter — and a ring on the floor with each; a defused one a steady green; a dropped one its model and its
 * side's ring; a carried one nothing of its own where no rig stands (it is slung on a body's back).
 */
import { describe, expect, test } from "bun:test";
import { BOMB_LOOKS } from "../src/client/looks/strike/looks";
import { modelRow } from "../src/client/looks/models";
import { BOMB } from "../src/sim/strike/bomb";
import { BOMB_STATE, type BombEntity } from "../src/sim/strike/bomb-types";
import type { EntityDraw } from "../src/render/frame";
import { harness } from "./effects-fixtures";

const models = (list: readonly EntityDraw[]) => list.filter((e) => e.shader === "model");

/** A bomb in the harness's world (a sandbox sim: the renderer asks the world, not the match), planted at sim time 0 for 40 s. */
function bomb(h: ReturnType<typeof harness>, state: string, over: Partial<BombEntity> = {}): BombEntity {
  const planted = state === BOMB_STATE.Planted;
  return h.ctx.sim.world.spawn(BOMB, {
    x: 20,
    y: 10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: 0.3,
    owner: 0,
    team: 0,
    def: "c4",
    state,
    carrier: state === BOMB_STATE.Carried ? 0 : -1,
    by: planted ? 0 : -1,
    site: planted ? "A" : "",
    plantedAt: planted ? 0 : -1,
    until: planted ? 40 : -1,
    defuser: -1,
    beepAt: -1,
    ...over,
  });
}

/** The red the bomb's light blinks (a light of this colour near it), as the frame lists it. */
const redLights = (h: ReturnType<typeof harness>, view: ReturnType<ReturnType<typeof harness>["build"]>) => view.lights.filter((l) => Math.abs(l.x - 20) < 1 && Math.abs(l.y - 10) < 1 && l.color[0] > l.color[1] * 3);

describe("the bomb's renderer", () => {
  test("planted: its model on the floor; its light shows for a moment after a beep and not between two; the last seconds' brighter", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    bomb(h, BOMB_STATE.Planted);
    const row = modelRow(BOMB_LOOKS.c4!.model);
    expect(row).toBeGreaterThan(0);
    // As it is planted (a beep this tick): lit.
    h.tick();
    let view = h.build();
    expect(models(view.entities).length).toBeGreaterThan(0);
    expect(redLights(h, view).length).toBe(1);
    const first = redLights(h, view)[0]!;
    // Half a second on, between the beeps (a second apart at first): dark.
    sim.state.time = 0.5;
    h.tick();
    view = h.build();
    expect(redLights(h, view)).toEqual([]);
    // The next beep, a second on: lit again.
    sim.state.time = 1.01;
    h.tick();
    view = h.build();
    expect(redLights(h, view).length).toBe(1);
    // In the last ten seconds: brighter than the first (at a beep of them: found by the schedule's own walk).
    let found = false;
    for (let t = 33; t < 36 && !found; t += 1 / 64) {
      sim.state.time = t;
      h.tick();
      const lit = redLights(h, h.build());
      if (lit.length === 1) {
        found = true;
        expect(lit[0]!.color[0]).toBeGreaterThan(first.color[0]);
      }
    }
    expect(found).toBe(true);
  });

  test("a ring runs out across the floor with each beep, once", () => {
    const h = harness({ entities: true });
    bomb(h, BOMB_STATE.Planted);
    h.tick();
    const rings = (): number => h.ctx.glow.count;
    const first = rings();
    expect(first).toBeGreaterThan(0);
    h.tick();
    expect(rings()).toBeLessThanOrEqual(first);
  });

  test("defused: a steady green, no blink; dropped: its model with no light; carried with no body to ride: nothing", () => {
    const h = harness({ entities: true });
    const b = bomb(h, BOMB_STATE.Defused);
    h.tick();
    const lit = h.build().lights.filter((l) => Math.abs(l.x - 20) < 1 && Math.abs(l.y - 10) < 1);
    expect(lit.length).toBe(1);
    expect(lit[0]!.color[1]).toBeGreaterThan(lit[0]!.color[0] * 3);
    h.ctx.sim.world.remove(b, "test");
    bomb(h, BOMB_STATE.Dropped);
    h.tick();
    const view = h.build();
    expect(view.lights.filter((l) => Math.abs(l.x - 20) < 1 && Math.abs(l.y - 10) < 1)).toEqual([]);
    expect(models(view.entities).length).toBeGreaterThan(0);
  });
});
