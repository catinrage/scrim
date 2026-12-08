/**
 * WORKS "smokestack" (sim/build/types.ts `SmokeStackWork`): a smoke chimney that periodically emits lingering
 * billowing smoke clouds (`AREAS.get(work.area)`), blocking sight, turrets, and camera beams while it stands
 * whole and powered.
 */
import * as smath from "../../core/smath";
import { AREA, spawnArea } from "../areas/area";
import type { AreaEntity } from "../areas/types";
import { AREAS } from "../content";
import { traceTiles } from "../hitscan";
import { TICK_DT } from "../types";
import { say } from "./say";
import type { SmokeStackWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

export interface SmokeStackState extends WorkState {
  /** Seconds until the next puff / cloud renewal. */
  clock: number;
  /** Entity id of the active billowing cloud (-1: none). */
  cloud: number;
  /** Visual puff burst intensity (0..1, decays smoothly). */
  puff: number;
  /** True while standing whole and powered. */
  live: boolean;
}

export const SMOKESTACK: WorkBehaviour<SmokeStackWork, SmokeStackState> = {
  kind: "smokestack",
  init: () => ({ clock: 0, cloud: -1, puff: 0, live: false }),
  built(_ctx, _e, _def, _work, st) {
    // Emit an initial cloud shortly after completion.
    st.clock = 0.2;
  },
  step(ctx, e, def, work, st, powered) {
    st.live = powered;
    if (st.puff > 0) st.puff = Math.max(0, st.puff - TICK_DT * 1.1);
    if (!powered) return;

    st.clock -= TICK_DT;
    if (st.clock > 1e-9) return;
    st.clock = work.every;

    const areaDef = AREAS.find(work.area);
    if (!areaDef) return;

    // Renew existing cloud if it is still alive and close to the stack; else spawn a fresh billowing cloud.
    const existing = st.cloud >= 0 ? ctx.world.get(st.cloud) : undefined;
    if (existing && !existing.dead && existing.kind === AREA.id) {
      const a = existing as AreaEntity;
      if (smath.hypot(a.x - e.x, a.y - e.y) <= work.radius + 2.5) {
        a.age = Math.min(a.age, areaDef.swell);
        a.duration = Math.max(a.duration, work.duration);
        st.puff = 1;
        say(ctx, e, "stack-puff");
        return;
      }
    }

    const dx = smath.cos(e.angle);
    const dy = smath.sin(e.angle);
    let dist = work.offset;
    if (dist > 0) {
      const hit = traceTiles(ctx.map, e.x, e.y, dx, dy, dist + 0.35);
      if (hit) dist = Math.max(0, smath.hypot(hit.x - e.x, hit.y - e.y) - 0.35);
    }
    const cx = e.x + dx * dist;
    const cy = e.y + dy * dist;
    const spawned = spawnArea(
      ctx,
      areaDef,
      { x: cx, y: cy, owner: e.owner, team: e.team, item: def.id, source: e.id },
      { radius: work.radius, duration: work.duration },
    );
    st.cloud = spawned.id;
    st.puff = 1;
    say(ctx, e, "stack-puff");
  },
  ended(_ctx, _e, _def, _work, st) {
    st.live = false;
    st.puff = 0;
  },
};
