/**
 * Shooting a tripwire (ROADMAP Phase 5: "it can be shot to clear it"): a round
 * flies chest to chest, over anything low on a wall — so with a gun in hand
 * and the cursor on a tripwire's box the local player can see, the aim goes to
 * that box instead: its bearing and distance, and its body's middle height as
 * the command's aim point (`Command.aimZ`: sim/shot-line.ts), so the round
 * comes down onto it (a body in a band of heights, sim/hitscan.ts
 * Target.band). Off it, chest to chest as ever. A land mine in the dirt is
 * not aimed at (the gadgets playtest): rounds pass it by (`MineBody.roundsPass`)
 * — only a blast sets one off.
 */
import { MINES } from "../sim/content";
import { MINE } from "../sim/deployables/mine";
import { knows } from "../sim/deployables/spotting";
import { wieldedDef } from "../sim/items/inventory";
import type { Soldier } from "../sim/state";
import { friendly } from "../sim/teams/teams";
import type { Camera } from "./camera";
import { MINE_LOOKS } from "./looks";
import type { ClientContext } from "./system";

/** How far from a mine's drawn edge (m) the cursor still counts as on it. */
const SLACK = 0.12;

export interface MineAim {
  angle: number;
  dist: number;
  z: number;
}

const side = { id: -1, team: -1 };
const aim: MineAim = { angle: 0, dist: 0, z: 0 };

/**
 * The aim at the mine under the cursor (screen u, v in 0..1) for soldier `me`, or null: no gun in hand, or no mine
 * a round can strike that it may see there (never a land mine). The nearest to the cursor wins.
 */
export function aimAtMine(ctx: ClientContext, camera: Camera, me: Soldier, u: number, v: number, aspect: number): MineAim | null {
  if (wieldedDef(me).fire?.kind !== "hitscan") return null;
  let best = Infinity;
  for (const m of ctx.sim.world.all(MINE)) {
    const def = MINES.get(m.def);
    if (def.body.roundsPass || !shownTo(ctx, me, m)) continue;
    const look = MINE_LOOKS.find(m.def);
    const mid = m.z + (def.body.z0 + def.body.z1) / 2;
    const p = camera.screenToWorld(u, v, aspect, mid);
    const d = Math.hypot(p.x - m.x, p.y - m.y);
    if (d > def.body.r * (look?.scale ?? 1) + SLACK || d >= best) continue;
    best = d;
    aim.angle = Math.atan2(m.y - me.y, m.x - me.x);
    aim.dist = Math.hypot(m.x - me.x, m.y - me.y);
    aim.z = mid;
  }
  return best < Infinity ? aim : null;
}

/** Can the local player see mine `m` to shoot it: its own side's, or in sight and (a hidden one) known to its team? */
function shownTo(ctx: ClientContext, me: Soldier, m: { owner: number; team: number; def: string; x: number; y: number; z: number; seen: number }): boolean {
  side.id = m.owner;
  side.team = m.team;
  if (friendly(ctx.sim.state, me, side)) return true;
  if (MINES.get(m.def).hidden && !knows(m as Parameters<typeof knows>[0], me.team)) return false;
  return !ctx.visibility.enabled || ctx.visibility.canSee(m.x, m.y, m.z + 0.05);
}
