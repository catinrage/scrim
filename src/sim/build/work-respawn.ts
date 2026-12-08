/**
 * WORKS "respawn" (sim/build/types.ts `RespawnWork`): a destructible forward team respawn anchor.
 *
 * When a dead teammate respawns (`sim/respawn.ts`), `beaconSpawnFor(ctx, soldier)` looks for a friendly whole
 * powered beacon whose cooldown has elapsed and which has no living hostile soldier within `work.danger` m.
 * Using a beacon sets its cooldown (`readyAt`), emits a `"beacon-spawn"` cue, and places the soldier on open floor
 * around the beacon's ring.
 */
import * as smath from "../../core/smath";
import { BUILDINGS } from "../content";
import type { SimContext, SimRead } from "../context";
import { traceTiles } from "../hitscan";
import { roomFor, type SpawnSpot } from "../respawn";
import type { Soldier } from "../state";
import { friendly, hostile, spawnGroupOf } from "../teams/teams";
import { TICK_DT } from "../types";
import { BUILDING } from "./building";
import { powered as hasPower } from "./power";
import { say } from "./say";
import type { BuildingEntity, RespawnWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

const RING_DIRS = 8;

export interface RespawnState extends WorkState {
  /** Sim time (s) when this beacon is next ready to spawn a teammate. */
  readyAt: number;
  /** True while whole, powered, and off cooldown. */
  ready: boolean;
  /** True while no living enemy stands within `danger` m. */
  safe: boolean;
  /** Total teammates spawned at this beacon. */
  uses: number;
  /** Visual spawn flash (0..1, decays smoothly). */
  flash: number;
}

/** True when no living hostile soldier stands within `danger` m of building `e`. */
export function beaconSafe(ctx: SimRead, e: Readonly<BuildingEntity>, danger: number): boolean {
  const d2 = danger * danger;
  const side = { id: e.owner, team: e.team };
  for (const s of ctx.state.soldiers) {
    if (!s.alive || !hostile(ctx.state, side, s)) continue;
    const dx = s.x - e.x;
    const dy = s.y - e.y;
    if (dx * dx + dy * dy <= d2) return false;
  }
  return true;
}

/** Find an open floor point on the beacon's ring around `e` that fits `s` with clear tiles from the beacon. */
function beaconSpot(ctx: SimContext, e: Readonly<BuildingEntity>, work: RespawnWork, s: Soldier): { x: number; y: number } | null {
  const r = Math.max(0.9, work.radius);
  for (let i = 0; i < RING_DIRS; i++) {
    const a = e.angle + (i * Math.PI * 2) / RING_DIRS;
    const dx = smath.cos(a);
    const dy = smath.sin(a);
    const x = e.x + dx * r;
    const y = e.y + dy * r;
    if (roomFor(ctx, x, y, s.id, s) && !traceTiles(ctx.map, e.x, e.y, dx, dy, r)) {
      return { x, y };
    }
  }
  return null;
}

/**
 * Find and consume a ready, safe friendly Respawn Beacon for respawning soldier `s`.
 * Returns a `SpawnSpot` (and triggers the beacon's cooldown + event), or null if none is available.
 */
export function beaconSpawnFor(ctx: SimContext, s: Soldier): SpawnSpot | null {
  const all = ctx.world.all(BUILDING);
  if (all.length === 0) return null;
  const now = ctx.state.time;
  for (const e of all) {
    if (e.dead || e.progress < 1) continue;
    if (!friendly(ctx.state, s, { id: e.owner, team: e.team })) continue;
    const def = BUILDINGS.get(e.def);
    const wi = def.works.findIndex((w) => w.kind === "respawn");
    if (wi < 0) continue;
    const work = def.works[wi] as RespawnWork;
    const st = e.work[wi] as RespawnState | undefined;
    if (!st || !hasPower(ctx, e, def)) continue;
    if (now < st.readyAt) continue;
    if (!beaconSafe(ctx, e, work.danger)) continue;
    const at = beaconSpot(ctx, e, work, s);
    if (!at) continue;
    st.readyAt = now + work.cooldown;
    st.ready = false;
    st.uses += 1;
    st.flash = 1;
    say(ctx, e, "beacon-spawn", s.id);
    return {
      index: s.spawnIndex,
      spawn: { x: at.x, y: at.y, angle: e.angle, team: spawnGroupOf(ctx.state, s.team) },
    };
  }
  return null;
}

export const RESPAWN_WORK: WorkBehaviour<RespawnWork, RespawnState> = {
  kind: "respawn",
  init: () => ({ readyAt: 0, ready: false, safe: true, uses: 0, flash: 0 }),
  built(ctx, _e, _def, _work, st) {
    st.readyAt = ctx.state.time;
    st.ready = true;
  },
  step(ctx, e, _def, work, st, powered) {
    if (st.flash > 0) st.flash = Math.max(0, st.flash - TICK_DT * 1.4);
    st.safe = beaconSafe(ctx, e, work.danger);
    st.ready = powered && st.safe && ctx.state.time >= st.readyAt;
  },
  ended(_ctx, _e, _def, _work, st) {
    st.ready = false;
    st.flash = 0;
  },
};
