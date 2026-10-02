/**
 * How a `pad` work is drawn (sim/build/work-pad.ts: the Teleporter Pads): its ring, its lens and its pylons' tips
 * are lit by the model's `light` — a slow breath while it waits, brighter and quicker as it counts for whoever
 * stands on it, a dull ember while it rests after a jump and dark when it has no exit to send to — and by night it
 * throws that light on the floor round it. Its jumps' flashes and motes are the effects' (systems/build/ground-fx.ts).
 */
import type { BuildingEntity, PadWork } from "../../sim/build/types";
import { exitOf, padCharge, type PadState } from "../../sim/build/work-pad";
import type { LightInput } from "../frame-builder";
import { darkness } from "../sky";
import type { WorkDrawer } from "./view";
import type { Known } from "../../sim/known";

/** Its light by its role (HDR at full), its reach by night (m), its height (m). */
const GLOW = { in: [0.25, 0.9, 2.6], out: [2.6, 0.85, 0.12], reach: 3.2, z: 0.5 } as const;
/** The breath of a pad that waits: its rate (Hz) and how deep; how bright it rests, and how bright a dead one is. */
const BREATH = { rate: 0.45, low: 0.45, high: 0.8, rest: 0.18, dead: 0.06 } as const;

export function padDrawer(): WorkDrawer<PadWork> {
  const lamps = new Map<number, LightInput & { color: [number, number, number] }>();
  /** How bright each pad is this frame (what its `pose` set: its `draw` lights the floor by it). */
  const bright = new Map<number, number>();
  return {
    kind: "pad",
    pose(ctx, frame, v, work, state, anim) {
      const st = state as PadState;
      const e = v.e as Known<BuildingEntity>;
      let k: number = BREATH.dead;
      if (v.whole) {
        // The exit is lit while it stands; the entrance only while it has an exit to send to.
        const live = work.role === "out" || exitOf(ctx.sim, e) !== null;
        const wave = 0.5 + 0.5 * Math.sin(frame.time * BREATH.rate * Math.PI * 2 + e.id);
        if (!live) k = BREATH.dead;
        else if (st.rest > 0) k = BREATH.rest + 0.5 * (st.rest / work.rest) * (0.5 + 0.5 * Math.sin(frame.time * 31 + e.id));
        else {
          const full = padCharge(work, st);
          k = BREATH.low + (BREATH.high - BREATH.low) * wave + full * (1.1 + 0.5 * Math.sin(frame.time * (14 + 30 * full)));
        }
      }
      bright.set(e.id, k);
      anim[1] = k;
    },
    draw(ctx, _frame, v, work, _state, out) {
      const dark = darkness(ctx.settings.timeOfDay);
      const k = (bright.get(v.e.id) ?? 0) * (0.25 + 0.75 * dark);
      if (!v.whole || k <= 0.08) return;
      let l = lamps.get(v.e.id);
      if (!l) lamps.set(v.e.id, (l = { x: 0, y: 0, z: GLOW.z, color: [0, 0, 0], radius: GLOW.reach, shadows: false, priority: 1 }));
      const c = GLOW[work.role];
      l.x = v.x;
      l.y = v.y;
      l.color[0] = c[0] * k;
      l.color[1] = c[1] * k;
      l.color[2] = c[2] * k;
      out.lights.add(l);
    },
    forget(id) {
      lamps.delete(id);
      bright.delete(id);
    },
    reset() {
      lamps.clear();
      bright.clear();
    },
  };
}
