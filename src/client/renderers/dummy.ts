/**
 * The `dummy` kind's renderer (P7c): a training dummy (the soldier track's
 * rig/dummy.ts, drawn by the `dummy` shader with the soldiers' sun and
 * contact shadows: rig/draw.ts drawDummy) that wobbles on its foot when hit,
 * topples along the blow when its hp runs out and swings back up when it
 * resets. A blow is felt when its tracer arrives (client/tracer.ts), as a
 * soldier's flinch is. Dummies belong to nobody: always drawn (the GPU's fog
 * of war dims them where the eye does not reach).
 */
import { DUMMY, type DummyEntity } from "../../sim/dummies";
import { DummyRig } from "../rig/dummy";
import { drawDummy } from "../rig/draw";
import { TracerClock } from "../tracer";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

interface Rigged {
  rig: DummyRig;
  /** Its shadow's capsules (rig/draw.ts drawDummy). */
  buf: Float32Array;
  seed: number;
}

export function dummyRenderer(): EntityRenderer<Known<DummyEntity>> {
  const rigs = new Map<number, Rigged>();
  /** Wobbles and falls wait for the tracer (key: the dummy's id). */
  const tracers = new TracerClock();
  const offs: (() => void)[] = [];

  const rigOf = (id: number): Rigged => {
    let d = rigs.get(id);
    if (!d) {
      d = { rig: new DummyRig(), buf: new Float32Array(64), seed: (((id * 0.618034) % 1) + 1) % 1 };
      rigs.set(id, d);
    }
    return d;
  };

  return {
    kind: DUMMY.id,
    attach(ctx) {
      const ev = ctx.sim.events;
      const t = () => ctx.sim.state.time;
      offs.push(
        tracers.follow(ev),
        ev.on("hit", (e) => {
          if (e.targetKind !== "dummy") return;
          tracers.when(`d${e.targetId}`, e.attackerId, e.source, e.x, e.y, () => rigOf(e.targetId).rig.onHit(e.angle, e.damage + e.armourDamage));
        }),
        ev.on("death", (e) => {
          if (e.victimKind !== "dummy") return;
          tracers.when(`d${e.victimId}`, e.killerId, e.source, e.x, e.y, (at) => rigOf(e.victimId).rig.onDeath(at, e.angle));
        }),
        ev.on("dummyReset", (e) => rigOf(e.dummyId).rig.onReset(t())),
      );
    },
    update(ctx, frame) {
      tracers.advance(frame.dt, frame.time);
      for (const d of ctx.sim.world.all(DUMMY)) rigOf(d.id).rig.update(frame.time, frame.dt, d.resetTimer <= 0);
    },
    draw(_ctx, frame, d, pose, out, cam) {
      const r = rigOf(d.id);
      drawDummy(out, cam, r.rig, pose.x, pose.y, d.facing, r.seed, frame.time, r.buf);
    },
    forget(id) {
      rigs.delete(id);
      tracers.cancel(`d${id}`);
    },
    reset() {
      rigs.clear();
    },
    held: () => rigs.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
