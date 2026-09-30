/**
 * Bodies flung the right way (playtest: "when killed by an explosion, the body should be thrown away in the correct
 * direction"): a soldier a blast kills goes over along the killing blow — straight away from the blast (the sim's
 * angle: from its centre to the body) — and is flung that way, harder the nearer it was, turning little, so it lies
 * along its flight with its head away from the blast (client/systems/soldiers.ts `flingBlown`, rig/corpse-push.ts
 * CORPSE.fling). Before, the shove's spin could turn a body round to lie head toward the blast.
 */
import { describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { RigPose } from "../src/client/rig/body";
import { DRAW_SCALE } from "../src/client/rig/space";
import { soldierSystem } from "../src/client/systems/soldiers";
import { TICK_DT } from "../src/sim/types";
import { harness } from "./effects-fixtures";
import { addGrenade } from "./world-fixtures";

const SX = DRAW_SCALE.xy;

/** An enemy at (12.5, 12.5) killed by an HE `dist` m east of it: where its pelvis and head lie 2.5 s on (world m). */
function blownAt(dist: number): { pelvis: { x: number; y: number }; head: { x: number; y: number }; angle: number } {
  const h = harness({});
  const sys = soldierSystem();
  sys.attach?.(h.ctx);
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      h.step();
      sys.update?.(h.ctx, h.frame(TICK_DT));
    }
  };
  const me = h.ctx.sim.soldier(h.ctx.localId)!;
  const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
  Object.assign(them, { x: 12.5, y: 12.5, aim: 0, hp: 10, armour: 0 });
  run(0.3);
  let angle = NaN;
  h.ctx.sim.events.on("death", (e) => (angle = e.angle));
  addGrenade(h.ctx.sim, "he", 12.5 + dist, 12.5, { fuse: TICK_DT / 2, resting: true, team: me.team, owner: me.id });
  run(2.5);
  const pose = (DEBUG_EXT.soldier!.shown as (id: number) => RigPose)(them.id);
  return { pelvis: { x: pose.pelvis.x * SX, y: pose.pelvis.y * SX }, head: { x: pose.head.x * SX, y: pose.head.y * SX }, angle };
}

describe("a body a blast kills", () => {
  test("a blast east of a soldier flings the body west, lying along its flight, head away from the blast; nearer, farther", () => {
    const near = blownAt(1);
    const far = blownAt(3);
    for (const b of [near, far]) {
      // The blow went west (from the blast to the body), and the body with it.
      expect(Math.abs(Math.abs(b.angle) - Math.PI)).toBeLessThan(1e-6);
      expect(b.pelvis.x).toBeLessThan(12.5 - 0.9);
      expect(Math.abs(b.pelvis.y - 12.5)).toBeLessThan(0.3);
      // Lying along it, its head the far side of its pelvis from the blast.
      expect(b.head.x).toBeLessThan(b.pelvis.x - 0.4);
      expect(Math.abs(b.head.y - b.pelvis.y)).toBeLessThan(0.35);
    }
    // Flung, not just fallen: thrown well past a shot body's fall at 1 m, and farther than at 3 m.
    expect(near.pelvis.x).toBeLessThan(12.5 - 2.5);
    expect(near.pelvis.x).toBeLessThan(far.pelvis.x - 1);
  });
});
