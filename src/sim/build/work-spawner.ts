/**
 * WORKS "spawner" (sim/build/types.ts `SpawnerWork`; base war, sim/basewar/): every `every` s, a building that
 * stands whole sends a squad of its unit out of its front (its facing), bound for its lane — through the units'
 * core (sim/units/). Its side at its cap (sim/basewar/cap.ts), the squad waits, and goes the first
 * tick there is room for it; then the clock starts again. A side with room for only some of a squad sends those.
 *
 * Its state: `left` (s to the next squad: 0 while one waits for room) and `lane` (its side's lane index the squads
 * take: -1 none, the mode's to set — sim/basewar/orders.ts).
 */
import * as smath from "../../core/smath";
import { unitRoom } from "../basewar/cap";
import { spawnSquad, squadOf } from "../units";
import { TICK_DT } from "../types";
import type { SpawnerWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

/** A spawner's state. */
export interface SpawnerState extends WorkState {
  left: number;
  lane: number;
}

/** How far out of its box's front a squad comes (m). */
const OUT = 1.2;

export const SPAWNER: WorkBehaviour<SpawnerWork, SpawnerState> = {
  kind: "spawner",
  init: (work) => ({ left: work.every, lane: -1 }),
  step(ctx, e, def, work, st) {
    st.left = Math.max(0, st.left - TICK_DT);
    if (st.left > 1e-9) return;
    const room = unitRoom(ctx, e.team);
    if (room <= 0) return;
    const g = def.geometry;
    const out = g.length / 2 + OUT;
    const c = smath.cos(e.angle);
    const s = smath.sin(e.angle);
    const squad = squadOf(work.unit);
    spawnSquad(ctx, { unit: work.unit, team: e.team, owner: e.owner, x: e.x + c * out, y: e.y + s * out, angle: e.angle, lane: st.lane, ...(squad > room ? { count: room } : {}) });
    st.left = work.every;
  },
};
