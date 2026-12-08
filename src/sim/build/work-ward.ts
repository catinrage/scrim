/**
 * WORKS "ward" (sim/build/types.ts `WardWork`): an arcane protective Rune Ward that shields friendly soldiers
 * inside its radius with damage reduction / partial projectile mitigation (`work.status`, e.g. `"warded"`).
 */
import type { SimContext } from "../context";
import { applyStatus, holdStatus } from "../damage/status";
import { tilesClear } from "../los";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import { say } from "./say";
import type { WardWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

export interface WardState extends WorkState {
  /** Seconds until the next aura refresh. */
  clock: number;
  /** Number of friendly soldiers currently shielded inside the ward. */
  allies: number;
  /** Visual runic surge pulse (0..1). */
  pulse: number;
  /** True while standing whole and powered. */
  live: boolean;
}

export const WARD: WorkBehaviour<WardWork, WardState> = {
  kind: "ward",
  init: () => ({ clock: 0, allies: 0, pulse: 0, live: false }),
  built(_ctx, _e, _def, _work, st) {
    st.clock = 0;
    st.pulse = 1;
  },
  step(ctx: SimContext, e, def, work, st, powered) {
    st.live = powered;
    if (st.pulse > 0) st.pulse = Math.max(0, st.pulse - TICK_DT * 0.9);
    if (!powered) {
      st.allies = 0;
      return;
    }
    st.clock -= TICK_DT;
    if (st.clock > 1e-9) return;
    st.clock = work.every;

    const r2 = work.radius * work.radius;
    const side = { id: e.owner, team: e.team };
    let count = 0;
    let fresh = false;
    for (const s of ctx.state.soldiers) {
      if (!s.alive || !friendly(ctx.state, side, s)) continue;
      const dx = s.x - e.x;
      const dy = s.y - e.y;
      if (dx * dx + dy * dy > r2) continue;
      if (!tilesClear(ctx.map, e.x, e.y, s.x, s.y)) continue;
      count++;
      if (!holdStatus(s, work.status, work.hold)) {
        applyStatus(ctx, s, work.status, 1, { source: def.id, by: e.owner, hold: work.hold, fromX: e.x, fromY: e.y });
        fresh = true;
      }
    }
    if (fresh) {
      st.pulse = 1;
      say(ctx, e, "ward-pulse");
    }
    st.allies = count;
  },
  ended(_ctx, _e, _def, _work, st) {
    st.live = false;
    st.allies = 0;
    st.pulse = 0;
  },
};
