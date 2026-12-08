/**
 * WORKS "listener" (sim/build/types.ts `ListenerWork`): an acoustic tripod sensor. Every tick it checks the tick's
 * emitted footsteps and shots (`ctx.log`): hostile running footsteps (`step` with `loud`) and unsuppressed gunfire
 * (`shot` not tagged `silenced`) within `range` m are detected even through walls, dosing `spotted` for `hold` s so
 * its team sees the contact on radar and in world sonar blips. Walking quietly or firing through a suppressor stays
 * hidden.
 */
import * as smath from "../../core/smath";
import { silencedShot } from "../bot-senses";
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import { friendly, hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import { say } from "./say";
import type { BuildingEntity, ListenerWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

const SPOTTED = "spotted";

export interface ListenerState extends WorkState {
  /** True while standing whole and powered. */
  live: boolean;
  /** Visual sonar pulse strength (1 on detection, decays to 0). */
  pulse: number;
  /** Cooldown before emitting another `hear` audio cue (s). */
  chime: number;
  /** World coordinates of the most recently detected acoustic contact. */
  lastX: number;
  lastY: number;
}

/** Soldier id credited with the post's spotting: its owner if present, else any member of its team. */
function spotterOf(ctx: SimContext, e: Readonly<BuildingEntity>): number {
  if (e.owner >= 0 && ctx.world.soldier(e.owner)) return e.owner;
  const side = { id: e.owner, team: e.team };
  for (const s of ctx.state.soldiers) if (friendly(ctx.state, side, s)) return s.id;
  return e.owner;
}

export const LISTENER: WorkBehaviour<ListenerWork, ListenerState> = {
  kind: "listener",
  init: () => ({ live: false, pulse: 0, chime: 0, lastX: 0, lastY: 0 }),
  step(ctx, e, def, work, st, powered) {
    st.live = powered;
    if (st.pulse > 0) st.pulse = Math.max(0, st.pulse - TICK_DT * 1.35);
    if (st.chime > 0) st.chime = Math.max(0, st.chime - TICK_DT);
    if (!powered) return;
    const log = ctx.log;
    if (!log || log.length === 0) return;
    const side = { id: e.owner, team: e.team };
    const range2 = work.range * work.range;
    let heard = -1;
    let hx = 0;
    let hy = 0;
    let by = -1;
    for (let i = 0; i < log.length; i++) {
      const ev = log[i]!;
      let soldierId = -1;
      let sx = 0;
      let sy = 0;
      if (ev.type === "step") {
        if (!ev.loud) continue;
        soldierId = ev.soldierId;
        sx = ev.x;
        sy = ev.y;
      } else if (ev.type === "shot") {
        if (silencedShot(ev)) continue;
        soldierId = ev.soldierId;
        sx = ev.x;
        sy = ev.y;
      } else {
        continue;
      }
      const dx = sx - e.x;
      const dy = sy - e.y;
      if (dx * dx + dy * dy > range2) continue;
      const s = ctx.world.soldier(soldierId);
      if (!s || !s.alive || s.hidden || !hostile(ctx.state, side, s)) continue;
      if (by < 0) by = spotterOf(ctx, e);
      applyStatus(ctx, s, SPOTTED, 1, { source: def.id, by, hold: work.hold, fromX: e.x, fromY: e.y });
      heard = s.id;
      hx = sx;
      hy = sy;
    }
    if (heard < 0) return;
    st.pulse = 1;
    st.lastX = hx;
    st.lastY = hy;
    if (st.chime <= 0) {
      st.chime = work.chime;
      say(ctx, e, "hear", heard);
    }
  },
  ended(_ctx, _e, _def, _work, st) {
    st.live = false;
    st.pulse = 0;
  },
};

/** Distance helper exported for clarity in tests if needed. */
export const listenerRange = (work: ListenerWork, ax: number, ay: number, bx: number, by: number): boolean => smath.hypot(bx - ax, by - ay) <= work.range;
