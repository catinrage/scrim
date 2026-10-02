/**
 * How a `gate` work is drawn (sim/build/work-gate.ts: the Team Gate): its leaves slide apart along its wall as it
 * opens — the model's `action`, followed between ticks and eased so that they start with a jerk of the motor and
 * settle home —, the lamps on its posts burn in its side's colour while it stands shut and flash while it moves
 * (the model's `light`), and by night each lamp throws a little of that light on the floor round its post.
 */
import type { BuildingEntity, GateWork } from "../../sim/build/types";
import type { GateState } from "../../sim/build/work-gate";
import { TICK_DT } from "../../sim/types";
import type { LightInput } from "../frame-builder";
import { teamLook } from "../looks/team-looks";
import { darkness } from "../sky";
import type { WorkDrawer } from "./view";
import type { Known } from "../../sim/known";

/** The lamps: how fast they flash while the leaves move (Hz), their height (m), their light's reach (m) and strength by night. */
const LAMP = { flash: 7, z: 2.35, reach: 2.6, power: 0.9, off: 0.52 } as const;
const NO_TEAM = [0.6, 0.6, 0.55] as const;

/** How far the leaves are apart for a slide of `k` (0 shut .. 1 open): a quick start, a soft landing. */
export const slideEase = (k: number): number => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - (1 - k) * (1 - k));

export function gateDrawer(): WorkDrawer<GateWork> {
  /** How far each gate's leaves are shown apart (the sim's `open`, followed between ticks). */
  const shown = new Map<number, number>();
  /** Each post's lamp, by gate and side. */
  const lamps = new Map<number, LightInput & { color: [number, number, number] }>();
  const lamp = (key: number): LightInput & { color: [number, number, number] } => {
    let l = lamps.get(key);
    if (!l) lamps.set(key, (l = { x: 0, y: 0, z: LAMP.z, color: [0, 0, 0], radius: LAMP.reach, shadows: false, priority: 1 }));
    return l;
  };
  return {
    kind: "gate",
    pose(_ctx, frame, v, work, state, anim) {
      const st = state as GateState;
      const e = v.e as Known<BuildingEntity>;
      const was = shown.get(e.id) ?? st.open;
      // Toward where the sim has them, at the gate's own pace, never more than a tick behind — and where the sim has
      // them, in a frame no time has passed for (a game stepped tick by tick, or stopped).
      const pace = Math.min(frame.dt, 0.1) / Math.max(work.slide, TICK_DT);
      const now = frame.dt <= 0 ? st.open : st.open > was ? Math.min(st.open, was + pace) : Math.max(st.open, was - pace);
      shown.set(e.id, now);
      anim[0] = v.whole ? slideEase(now) : 0;
      // Steady while it stands, flashing while it moves.
      const moving = v.whole && now > 0.02 && now < 0.98;
      anim[1] = !v.whole ? 0 : moving ? (Math.sin(frame.time * LAMP.flash * Math.PI * 2) > 0 ? 1 : 0.15) : 1;
    },
    draw(ctx, _frame, v, _work, _state, out) {
      const dark = darkness(ctx.settings.timeOfDay);
      if (!v.whole || dark <= 0.05) return;
      const paint = teamLook(ctx.sim.state, v.e.team)?.color ?? NO_TEAM;
      // A lamp on each post: either side of the doorway, along the wall.
      const c = Math.cos(v.angle + Math.PI / 2);
      const s = Math.sin(v.angle + Math.PI / 2);
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? -1 : 1;
        // (A light a post a gate in view: the lists keep what they are handed until the frame is drawn.)
        const l = lamp(v.e.id * 2 + i);
        l.x = v.x + c * side * LAMP.off;
        l.y = v.y + s * side * LAMP.off;
        l.color[0] = paint[0] * LAMP.power * dark;
        l.color[1] = paint[1] * LAMP.power * dark;
        l.color[2] = paint[2] * LAMP.power * dark;
        out.lights.add(l);
      }
    },
    forget(id) {
      shown.delete(id);
      lamps.delete(id * 2);
      lamps.delete(id * 2 + 1);
    },
    reset() {
      shown.clear();
      lamps.clear();
    },
  };
}
