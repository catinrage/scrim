/**
 * WORKS "camera" (sim/build/types.ts `CameraWork`): a sweeping surveillance camera pole. It sweeps ±`sweep` rad
 * around its building's facing over `period` s and looks down its vision cone using the shared perception service
 * (`viewerFoes`: sim/perception/viewer.ts — walls, smoke and darkness blind it exactly as they blind a soldier).
 * Every `every` s any visible hostile soldier is dosed with `spotted` for `hold` s, which `stepTeamSight` turns into
 * team sightings and radar marks on the very same tick.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import { viewerFoes, type Viewer } from "../perception/viewer";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import { say } from "./say";
import type { BuildingEntity, CameraWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

/** The status a camera doses on spotted enemies (sim/team-sight.ts SPOTTED). */
const SPOTTED = "spotted";
const TAU = Math.PI * 2;

export interface CameraState extends WorkState {
  /** Current world yaw the camera head is looking along (rad). */
  yaw: number;
  /** Sweep oscillator phase (rad, 0..2π). */
  phase: number;
  /** Seconds until the next perception scan. */
  clock: number;
  /** True while at least one hostile soldier is currently spotted in its arc. */
  alert: boolean;
  /** True while standing whole and powered. */
  live: boolean;
}

const foes: Soldier[] = [];

/** Soldier id credited with the camera's spotting: its owner if present, else any member of its team. */
function spotterOf(ctx: SimContext, e: Readonly<BuildingEntity>): number {
  if (e.owner >= 0 && ctx.world.soldier(e.owner)) return e.owner;
  const side = { id: e.owner, team: e.team };
  for (const s of ctx.state.soldiers) if (friendly(ctx.state, side, s)) return s.id;
  return e.owner;
}

export const CAMERA: WorkBehaviour<CameraWork, CameraState> = {
  kind: "camera",
  init: () => ({ yaw: 0, phase: 0, clock: 0, alert: false, live: false }),
  built(_ctx, e, _def, _work, st) {
    st.yaw = e.angle;
  },
  step(ctx, e, def, work, st, powered) {
    st.live = powered;
    if (!powered) {
      st.alert = false;
      return;
    }
    const yaw = e.angle + (work.sweep > 0 && work.period > 0 ? work.sweep * smath.sin(st.phase) : 0);
    st.yaw = yaw;
    if (work.period > 0) {
      st.phase += (TICK_DT * TAU) / work.period;
      if (st.phase >= TAU) st.phase -= TAU;
    }
    st.clock -= TICK_DT;
    if (st.clock > 1e-9) return;
    st.clock = work.every;
    const eye: Viewer = {
      x: e.x,
      y: e.y,
      z: work.z,
      facing: yaw,
      arc: work.arc,
      range: work.range,
      owner: e.owner,
      team: e.team,
    };
    viewerFoes(ctx, eye, foes);
    const spotted = foes.length > 0;
    if (spotted) {
      const by = spotterOf(ctx, e);
      for (const foe of foes) applyStatus(ctx, foe, SPOTTED, 1, { source: def.id, by, hold: work.hold, fromX: e.x, fromY: e.y });
      if (!st.alert) say(ctx, e, "spot", foes[0]!.id);
    }
    st.alert = spotted;
  },
  ended(_ctx, _e, _def, _work, st) {
    st.alert = false;
    st.live = false;
  },
};
