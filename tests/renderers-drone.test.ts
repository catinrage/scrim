/**
 * The drone renderer (client/renderers/drone.ts) through the `entities` client system, headless: its own pilot sees
 * the quad on its feed once it is up (the playtest: the model was not drawn in flight); an enemy's quad — its airframe
 * and its shadow — only where the local eye sees it, and an enemy pilot's controller only with the pilot seen.
 */
import { describe, expect, test } from "bun:test";
import { modelRow } from "../src/client/looks/models";
import { DRONE_LOOKS } from "../src/client/looks/drone-looks";
import type { EntityDraw } from "../src/render/frame";
import { KIT } from "../src/sim/drone/drone";
import { feedShows } from "../src/client/systems/drone-view";
import { DRONE_FIELD_DEF, drone, fly, flyFor, launchKit } from "./drone-fixtures";
import { harness } from "./effects-fixtures";
import { arm } from "./sim-fixtures";

const LOOK = DRONE_LOOKS.get("quad");

/** Model draws of atlas row `row` (uP[1].x). */
const modelsOf = (list: readonly EntityDraw[], row: number): EntityDraw[] => list.filter((e) => e.shader === "model" && e.params[4] === row);
/** The drone shader's draws (its shadow, its lights' halos). */
const droneDraws = (list: readonly EntityDraw[]): EntityDraw[] => list.filter((e) => e.shader === "drone");

/** The drone field with the local player at (x, y) holding the kit, fog of war on. */
function field(x: number, y: number) {
  const h = harness({ entities: true, fog: true, map: DRONE_FIELD_DEF });
  const sim = h.ctx.sim;
  const me = sim.soldier(h.ctx.localId)!;
  me.x = x;
  me.y = y;
  me.aim = 0;
  const them = sim.state.soldiers.find((s) => s.team === 1)!;
  them.x = 100.5;
  them.y = 30.5;
  return { h, sim, me, them };
}

describe("the drone renderer", () => {
  test("its own pilot sees the quad on its feed once it is up: the airframe, spinning, over its shadow", () => {
    const { h, sim, me } = field(30.5, 20.5);
    arm(sim, me, KIT);
    const e = launchKit(sim, me);
    flyFor(sim, me, fly(me, 0, 0), 4);
    expect(e.mode).toBe("fly");
    expect(feedShows(e)).toBe(true);
    h.ctx.camera.snap(e.x, e.y);
    h.tick();
    const view = h.build();
    expect(modelsOf(view.entities, modelRow(LOOK.model))).toHaveLength(1);
    expect(droneDraws(view.entities).length).toBeGreaterThan(0);
  });

  test("an enemy's quad out of the eye's sight is not drawn — nor its shadow, nor its pilot's controller", () => {
    const { h, sim, me, them } = field(30.5, 20.5);
    // The enemy flies from beyond the thick wall; the local player stands far off on this side.
    them.x = 70.5;
    them.y = 20.5;
    arm(sim, them, KIT);
    const e = launchKit(sim, them);
    flyFor(sim, them, fly(them, 0, 0), 4);
    expect(drone(sim).mode).toBe("fly");
    me.x = 5.5;
    me.y = 20.5;
    h.ctx.camera.snap(e.x, e.y);
    h.tick();
    let view = h.build();
    expect(modelsOf(view.entities, modelRow(LOOK.model))).toHaveLength(0);
    expect(modelsOf(view.entities, modelRow(LOOK.controller))).toHaveLength(0);
    expect(droneDraws(view.entities)).toHaveLength(0);
    // In sight (the eye by it): drawn.
    me.x = e.x - 4;
    me.y = e.y;
    h.tick();
    view = h.build();
    expect(modelsOf(view.entities, modelRow(LOOK.model))).toHaveLength(1);
    expect(droneDraws(view.entities).length).toBeGreaterThan(0);
  });
});
