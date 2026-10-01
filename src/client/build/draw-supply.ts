/**
 * How a `supply` work is drawn (sim/build/work-supply.ts: the Supply Depot's store): each time it hands something
 * out the loose lid on its stack is knocked up and falls shut (the model's `action`), and a spark of brass flies
 * from it to whoever was restocked — seen only where the eye sees the depot, or by its own side.
 */
import { damp } from "../../core/math";
import { BUILDING } from "../../sim/build/building";
import type { BuildingEntity, SupplyWork } from "../../sim/build/types";
import { RESTOCKS } from "../../sim/supply/supply";
import { GLOW_KIND, type FrameParticle } from "../particles";
import { seenByEye } from "../renderers/fog";
import type { WorkDrawer } from "./view";

/** The lid's knock: how fast it falls shut (1/s). The spark: its height at each end (m), speed, tail, width, colour. */
const HAND_OUT = { settle: 5, from: 1.0, to: 1.0, speed: 13, tail: 0.55, width: 0.028, color: [2.6, 1.7, 0.5] as const } as const;

const ring: FrameParticle = { x: 0, y: 0, z: 0.05, size: 1, color: [1, 1, 1], alpha: 0.22, kind: GLOW_KIND.Ring };

export function supplyDrawer(): WorkDrawer<SupplyWork> {
  /** How far each depot's lid is up, 1 just knocked .. 0 shut. */
  const knock = new Map<number, number>();
  let off: (() => void) | null = null;
  return {
    kind: "supply",
    attach(ctx) {
      off = ctx.sim.events.on("supply", (ev) => {
        const e = ctx.sim.world.get(ev.entityId) as BuildingEntity | undefined;
        if (e?.kind !== BUILDING.id) return;
        knock.set(e.id, 1);
        if (!seenByEye(ctx, e.owner, e.team, e.x, e.y, HAND_OUT.from)) return;
        // Whom it went to: a soldier for what soldiers carry, else a thing in the world (a nest's belts).
        const to = RESTOCKS[ev.stock]?.soldier ? ctx.sim.soldier(ev.to) : ctx.sim.world.get(ev.to);
        if (!to) return;
        ctx.glow.spawnTracer({ x0: e.x, y0: e.y, z0: HAND_OUT.from, x1: to.x, y1: to.y, z1: HAND_OUT.to, speed: HAND_OUT.speed, tail: HAND_OUT.tail, width: HAND_OUT.width, color: [...HAND_OUT.color], kind: GLOW_KIND.Tracer });
      });
    },
    update(_ctx, frame) {
      for (const [id, k] of knock) {
        const next = damp(k, 0, HAND_OUT.settle, Math.min(frame.dt, 0.1));
        if (next < 0.01) knock.delete(id);
        else knock.set(id, next);
      }
    },
    pose(_ctx, _frame, v, _work, _st, anim) {
      anim[0] = knock.get(v.e.id) ?? 0;
    },
    plan(ctx, spot, work, color) {
      // How far it hands out: a ring on the floor (the glow's ring sits at 0.8 of its size).
      ring.x = spot.x;
      ring.y = spot.y;
      ring.size = work.reach / 0.8;
      ring.color = color as [number, number, number];
      ctx.glow.emit(ring);
    },
    forget(id) {
      knock.delete(id);
    },
    reset() {
      knock.clear();
    },
    dispose() {
      off?.();
      off = null;
    },
  };
}
