/**
 * A body left behind by a soldier that is back early (client/systems/soldiers.ts): the corpse owns its fall — its rig
 * plays it on to the ground however soon the soldier respawned — and the soldier stands up at its spawn on a rig of
 * its own. Before, the corpse was a copy of the pose at the respawn: a body still on its feet, or half way down, for
 * the half minute a corpse stays.
 */
import { describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import type { RigPose } from "../src/client/rig/body";
import { FALL_TIME } from "../src/client/rig/death";
import { DRAW_SCALE } from "../src/client/rig/space";
import { soldierSystem } from "../src/client/systems/soldiers";
import { TICK_DT } from "../src/sim/types";
import { harness, type Harness } from "./effects-fixtures";

/** Where the enemy stands and dies (the test yard's open east side), and where it respawns. */
const STOOD = { x: 24.5, y: 12.5 } as const;
const SPAWN = { x: 34.5, y: 17.5 } as const;

interface Drawn {
  x: number;
  y: number;
  /** How far down the body is drawn (the soldier shader's uP[1].w: 0 standing .. 1 lying). */
  fallen: number;
}

/** The soldier system over the effects harness; `run` steps the sim so time moves; `drawn` the bodies in the frame. */
function yard(): { h: Harness; run(seconds: number): void; drawn(): Drawn[] } {
  const h = harness();
  const sys = soldierSystem();
  sys.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      h.step();
      sys.update?.(h.ctx, h.frame(TICK_DT));
    }
  };
  const drawn = () =>
    builder
      .build(h.ctx, h.frame(0), [sys])
      .entities.filter((e) => e.shader === "soldier")
      .map((e) => ({ x: e.params[0]!, y: e.params[1]!, fallen: e.params[7]! }));
  return { h, run, drawn };
}

const near = (p: { x: number; y: number }, at: { x: number; y: number }, r: number): boolean => Math.hypot(p.x - at.x, p.y - at.y) < r;

/** The enemy is shot where it stands, and is back at its spawn `after` seconds later. */
function killedAndBack(after: number) {
  const y = yard();
  const { h, run } = y;
  const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
  Object.assign(them, { ...STOOD, aim: Math.PI });
  run(0.3);
  Object.assign(them, { alive: false, hp: 0, respawnTimer: 99 });
  h.emit("death", { victimId: them.id, victimKind: "soldier", killerId: h.ctx.localId, source: "carbine", x: STOOD.x, y: STOOD.y, angle: 0, headshot: false });
  run(after);
  Object.assign(them, { alive: true, hp: 100, ...SPAWN });
  h.emit("spawn", { soldierId: them.id, team: them.team, x: SPAWN.x, y: SPAWN.y, angle: 0 });
  return { ...y, them };
}

describe("a body left behind by an early respawn", () => {
  for (const [label, after] of [
    ["in the very frame it died", 0],
    ["a tenth of a second into its fall", 0.1],
  ] as const) {
    test(`back ${label}: the body falls on to the ground, and the soldier stands at its spawn`, () => {
      const { h, run, drawn, them } = killedAndBack(after);
      run(2 * TICK_DT);
      expect((DEBUG_EXT.soldier!.corpses as () => number)()).toBe(1);
      // The body it left: where it stood, still on its way down.
      const falling = drawn().filter((p) => near(p, STOOD, 2));
      expect(falling).toHaveLength(1);
      expect(falling[0]!.fallen).toBeLessThan(0.5);
      run(FALL_TIME + 0.3);
      // Down for good: lying where the blow laid it, east of where it stood.
      const lying = drawn().filter((p) => near(p, STOOD, 2));
      expect(lying).toHaveLength(1);
      expect(lying[0]!.fallen).toBeGreaterThan(0.99);
      expect(lying[0]!.x).toBeGreaterThan(STOOD.x + 0.3);
      // The soldier itself: on its feet at its spawn, on a rig that never fell.
      const back = drawn().filter((p) => near(p, SPAWN, 0.3));
      expect(back).toHaveLength(1);
      expect(back[0]!.fallen).toBe(0);
      expect((DEBUG_EXT.soldier!.fallen as (id: number) => boolean)(them.id)).toBe(false);
      const pose = (DEBUG_EXT.soldier!.pose as (id: number) => RigPose)(them.id);
      expect(pose.x * DRAW_SCALE.xy).toBeCloseTo(SPAWN.x, 6);
      expect(pose.pelvis.z).toBeGreaterThan(0.6);
      // And the body stays down.
      run(1);
      expect(drawn().filter((p) => near(p, STOOD, 2))[0]!.fallen).toBeGreaterThan(0.99);
      void h;
    });
  }
});
