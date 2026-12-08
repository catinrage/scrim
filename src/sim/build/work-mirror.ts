/**
 * WORKS "mirror" (sim/build/types.ts `MirrorWork`): the Sun Mirror — a focused daylight beam projector that
 * illuminates dark zones via `builtLamps` (`lamp`), reveals stealth/ghillie enemies inside its beam cone, and slows
 * Hollow enemies in Nightfall.
 */
import * as smath from "../../core/smath";
import { lightLine } from "../areas/swallow";
import { applyStatus, holdStatus } from "../damage/status";
import { lampCone } from "../lamps/cone";
import { isHollow } from "../nightfall/state";
import { inArc, type Viewer } from "../perception/viewer";
import { eyeHeight } from "../stance";
import { friendly, hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import { say } from "./say";
import type { BuildingEntity, MirrorWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

const EMIT_OUT = 0.28;

export interface MirrorState extends WorkState {
  /** Warmup share (0..1) of the focused daylight lens. */
  warm: number;
  /** Seconds until the next cone scan. */
  clock: number;
  /** True while at least one hostile soldier is illuminated in the sunbeam. */
  lit: boolean;
  /** True while standing whole and powered. */
  live: boolean;
}

function spotterOf(ctx: Parameters<NonNullable<WorkBehaviour["step"]>>[0], e: Readonly<BuildingEntity>): number {
  if (e.owner >= 0 && ctx.world.soldier(e.owner)) return e.owner;
  const side = { id: e.owner, team: e.team };
  for (const s of ctx.state.soldiers) if (friendly(ctx.state, side, s)) return s.id;
  return e.owner;
}

export const MIRROR: WorkBehaviour<MirrorWork, MirrorState> = {
  kind: "mirror",
  init: () => ({ warm: 0, clock: 0, lit: false, live: false }),
  built(_ctx, _e, _def, _work, st) {
    st.warm = 1;
    st.clock = 0;
  },
  step(ctx, e, def, work, st, powered) {
    st.live = powered;
    st.warm = powered ? Math.min(1, st.warm + TICK_DT * 2.5) : Math.max(0, st.warm - TICK_DT * 2.5);
    if (!powered || st.warm < 0.5) {
      st.lit = false;
      return;
    }
    st.clock -= TICK_DT;
    if (st.clock > 1e-9) return;
    st.clock = work.every;

    const ox = e.x + smath.cos(e.angle) * EMIT_OUT;
    const oy = e.y + smath.sin(e.angle) * EMIT_OUT;
    const side = { id: e.owner, team: e.team };
    const by = spotterOf(ctx, e);
    const beamViewer: Viewer = {
      x: ox,
      y: oy,
      z: work.z,
      facing: e.angle,
      arc: work.arc,
      range: work.range,
      owner: e.owner,
      team: e.team,
    };
    let any = false;

    for (const s of ctx.state.soldiers) {
      if (!s.alive || !hostile(ctx.state, side, s)) continue;
      if (!inArc(beamViewer, s.x, s.y)) continue;
      if (!lightLine(ctx, ox, oy, work.z, s.x, s.y, eyeHeight(s))) continue;

      any = true;
      // Reveal stealth / ghillie / veil inside the daylight beam.
      s.stealth = 0;
      s.cloak = 0;
      s.veil = 0;
      s.exposure = 1;
      applyStatus(ctx, s, work.status, 1, { source: def.id, by, hold: work.hold, fromX: e.x, fromY: e.y });

      // Slow Hollow enemies in Nightfall.
      if (isHollow(s) && !holdStatus(s, work.slowStatus, work.hold)) {
        applyStatus(ctx, s, work.slowStatus, 1, { source: def.id, by, hold: work.hold, fromX: e.x, fromY: e.y });
      }
    }

    if (any && !st.lit) say(ctx, e, "mirror-beam");
    st.lit = any;
  },
  // Real light cone registered into `builtLamps` so dark-sight & Nightfall's `lightOn` see it natively.
  lamp(e, _def, work, st) {
    if (!st.live || st.warm < 0.5) return null;
    const cx = smath.cos(e.angle);
    const cy = smath.sin(e.angle);
    return {
      x: e.x + cx * EMIT_OUT,
      y: e.y + cy * EMIT_OUT,
      z: work.z,
      radius: work.range,
      cone: lampCone(e.angle, 0.22, work.arc * 0.65, work.arc),
      warm: st.warm,
    };
  },
  ended(_ctx, _e, _def, _work, st) {
    st.live = false;
    st.warm = 0;
    st.lit = false;
  },
};
