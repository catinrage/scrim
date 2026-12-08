/**
 * WORKS "decoy" (sim/build/types.ts `DecoyWork`): a decoy projector that periodically emits fake running footsteps
 * and fake gunfire impulses (`sim/sounds.ts` `sound`, preceded by `decoy` "sound" so its own side sees them marked as
 * false). Enemy bots hear both footsteps and gunfire through `hearEvent` and move to investigate; enemy players see
 * false gunfire sound rings on their screens and hear 3D gunfire/steps through `cues-sonic.ts`.
 */
import * as smath from "../../core/smath";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { gunOf } from "../decoys/decoy";
import { randomRange } from "../random";
import { SOUND_OF } from "../sounds";
import { friendly } from "../teams/teams";
import { AIM_HEIGHT, TICK_DT } from "../types";
import type { BuildingEntity, DecoyWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

const STEP_GAP = 0.36;
const SHOT_GAP = 0.14;
const PACE_SPEED = 4.9;

export interface DecoyWorkState extends WorkState {
  /** Seconds until the next fake sound impulse. */
  clock: number;
  /** Beat index within the repeating cycle (0..1 steps, 2..3 shots). */
  phase: number;
  /** Visual projector pulse (1 when emitting, decays to 0). */
  pulse: number;
  /** True while standing whole and powered. */
  live: boolean;
}

/** Soldier id credited as the sound's source: its owner if present, else any soldier on its team. */
function ownerOf(ctx: SimContext, e: Readonly<BuildingEntity>): number {
  if (e.owner >= 0 && ctx.world.soldier(e.owner)) return e.owner;
  const side = { id: e.owner, team: e.team };
  for (const s of ctx.state.soldiers) if (friendly(ctx.state, side, s)) return s.id;
  return e.owner;
}

/** Pick an open floor spot near building `e` up to `range` m along a random bearing. */
function phantomSpot(ctx: SimContext, e: Readonly<BuildingEntity>, range: number): { x: number; y: number } {
  if (range <= 0) return { x: e.x, y: e.y };
  const angle = e.angle + randomRange(ctx.state, -Math.PI, Math.PI);
  const dist = randomRange(ctx.state, 0.25, range);
  const x = e.x + smath.cos(angle) * dist;
  const y = e.y + smath.sin(angle) * dist;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (ctx.map.inBounds(tx, ty) && ctx.map.heightAt(tx, ty) <= 0) return { x, y };
  return { x: e.x, y: e.y };
}

export const DECOY_WORK: WorkBehaviour<DecoyWork, DecoyWorkState> = {
  kind: "decoy",
  init: () => ({ clock: 0.5, phase: 0, pulse: 0, live: false }),
  step(ctx, e, def, work, st, powered) {
    st.live = powered;
    if (st.pulse > 0) st.pulse = Math.max(0, st.pulse - TICK_DT * 1.5);
    if (!powered) return;
    st.clock -= TICK_DT;
    if (st.clock > 1e-9) return;
    const by = ownerOf(ctx, e);
    const owner = by >= 0 ? ctx.world.soldier(by) : undefined;
    const at = phantomSpot(ctx, e, work.range);
    if (st.phase === 0 || st.phase === 1) {
      const surface = ctx.map.floorSurface(Math.floor(at.x), Math.floor(at.y));
      ctx.emit("decoy", { entityId: e.id, ownerId: by, team: e.team, item: def.id, what: "sound", x: at.x, y: at.y, z: 0, time: 0 });
      ctx.emit("sound", { of: SOUND_OF.Step, x: at.x, y: at.y, z: 0, by, foot: st.phase, surface, speed: PACE_SPEED });
      st.clock = STEP_GAP;
    } else {
      const picked = owner ? gunOf(owner) : null;
      const gun = picked && ITEMS.find(picked.item) ? picked : { item: work.gun, mode: -1 };
      const aim = e.angle + randomRange(ctx.state, -0.45, 0.45);
      ctx.emit("decoy", { entityId: e.id, ownerId: by, team: e.team, item: def.id, what: "sound", x: at.x, y: at.y, z: AIM_HEIGHT, time: 0 });
      ctx.emit("sound", { of: SOUND_OF.Shot, x: at.x, y: at.y, z: AIM_HEIGHT, by, item: gun.item, ...(gun.mode >= 0 ? { mode: gun.mode } : {}), angle: aim });
      st.clock = st.phase === 2 ? SHOT_GAP : work.every + randomRange(ctx.state, -0.25, 0.25);
    }
    st.pulse = 1;
    st.phase = (st.phase + 1) % 4;
  },
  ended(_ctx, _e, _def, _work, st) {
    st.live = false;
    st.pulse = 0;
  },
};
