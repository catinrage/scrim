/**
 * WORKS "obelisk" (sim/build/types.ts `ObeliskWork`): the Bone Obelisk — an arcane spire that pulses on a
 * deterministic cadence to drain nearby enemies' health & stamina slightly and bolster nearby allied soldiers.
 */
import * as smath from "../../core/smath";
import { applyDamage } from "../damage/damage";
import { heal } from "../damage/heal";
import { applyStatus } from "../damage/status";
import { tilesClear } from "../los";
import { friendly, hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import { say } from "./say";
import type { ObeliskWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

export interface ObeliskState extends WorkState {
  /** Seconds until the next arcane pulse. */
  clock: number;
  /** Expanding visual pulse ring (0..1, decays smoothly). */
  pulse: number;
  /** Number of soldiers affected by the latest pulse. */
  hits: number;
  /** True while standing whole and powered. */
  live: boolean;
}

export const OBELISK: WorkBehaviour<ObeliskWork, ObeliskState> = {
  kind: "obelisk",
  init: () => ({ clock: 0, pulse: 0, hits: 0, live: false }),
  built(_ctx, _e, _def, work, st) {
    st.clock = Math.min(0.6, work.every);
  },
  step(ctx, e, def, work, st, powered) {
    st.live = powered;
    if (st.pulse > 0) st.pulse = Math.max(0, st.pulse - TICK_DT * 0.85);
    if (!powered) return;

    st.clock -= TICK_DT;
    if (st.clock > 1e-9) return;
    st.clock = work.every;

    const r2 = work.radius * work.radius;
    const side = { id: e.owner, team: e.team };
    let affected = 0;

    for (const s of ctx.state.soldiers) {
      if (!s.alive) continue;
      const dx = s.x - e.x;
      const dy = s.y - e.y;
      if (dx * dx + dy * dy > r2) continue;
      if (!tilesClear(ctx.map, e.x, e.y, s.x, s.y)) continue;

      if (hostile(ctx.state, side, s)) {
        affected++;
        if (work.drain > 0) {
          applyDamage(ctx, s.id, {
            damage: work.drain,
            type: "bleed",
            attackerId: e.owner,
            byId: e.id,
            source: def.id,
            x: s.x,
            y: s.y,
            z: 1.0,
            angle: smath.atan2(dy, dx),
            penetration: 0,
            fromAbove: false,
            pulse: true,
          });
        }
        if (s.alive && work.drainStatus) {
          applyStatus(ctx, s, work.drainStatus, 1, { source: def.id, by: e.owner, hold: work.hold, fromX: e.x, fromY: e.y });
        }
      } else if (friendly(ctx.state, side, s)) {
        affected++;
        if (work.heal > 0) heal(ctx, s.id, work.heal, def.id);
        if (work.buffStatus) {
          applyStatus(ctx, s, work.buffStatus, 1, { source: def.id, by: e.owner, hold: work.hold, fromX: e.x, fromY: e.y });
        }
      }
    }

    st.hits = affected;
    st.pulse = 1;
    say(ctx, e, "obelisk-pulse");
  },
  ended(_ctx, _e, _def, _work, st) {
    st.live = false;
    st.pulse = 0;
    st.hits = 0;
  },
};
