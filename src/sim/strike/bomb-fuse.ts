import { control } from "../hooks/control";
import { TICK_DT } from "../types";
/**
 * A planted bomb's life (docs/plan M6.4; the bomb is bomb.ts): its beeps, quickening as the fuse runs down — each a
 * `noise` (sim/noise.ts), so a bot goes to look and an ear hears it through what stands between —, who is working at
 * its defusal, and its end: the fuse runs out and the round ends for the attackers (sim/strike/objective.ts), then the
 * blast (sim/projectiles/blast.ts) takes whoever stands near.
 *
 * The round ends **before** the blast, so what it kills dies in a round that is over: no kill scores or pays, and the
 * round's accounting — its winner, its pay — is already made. A defuse that finishes on the tick the fuse runs out
 * loses to it (bomb.ts `defuseBomb`). The bomb ticks only while its round is live: one the attackers win by killing
 * everyone stays where it is, silent, until the next round clears it.
 */
import type { SimContext } from "../context";
import { makeNoise } from "../noise";
import { blast } from "../projectiles/blast";
import { NO_TEAM } from "../types";
import { bombDef, beepGap, roundOn } from "./bomb-read";
import { bombEvent } from "./bomb-event";
import { DEFUSE_BOMB, type BombEntity } from "./bomb-types";
import { STRIKE_SIDE } from "./map";
import { objectiveEnds, objectiveOff } from "./objective";

/** A clock's end is met a hair early: the sim's time is a count of ticks, a fuse any number (as sim/strike/round.ts). */
const EPSILON = 1e-9;

/** The soldier at work on the defusal of bomb `e` now (-1: nobody): one whose held E is on it. */
function defuserOf(ctx: SimContext, e: BombEntity): number {
  for (const s of ctx.state.soldiers) if (s.alive && s.busy?.what === DEFUSE_BOMB && s.busy.entity === e.id) return s.id;
  return -1;
}

/** One beep: a noise from the bomb, put down to whoever planted it; the next is its gap on. */
function beep(ctx: SimContext, e: BombEntity): void {
  const def = bombDef(e);
  const now = ctx.state.time;
  makeNoise(ctx, { x: e.x, y: e.y, z: def.beep.z, reach: def.beep.reach, audible: def.beep.audible, by: e.by, source: def.id, sourceId: e.id, ring: def.beep.ring });
  e.beepAt = now + beepGap(def, e.until - now);
}

/**
 * The fuse ran out: the round is the attackers', the bomb is gone, and its blast goes off where it lay — owned by its
 * planter and nobody's friend (no team: it hurts everyone near it, the planter too).
 */
function explode(ctx: SimContext, e: BombEntity): void {
  if (ctx.hooks.objectiveComplete.size && !control(ctx, "objectiveComplete", { soldierId: e.by, entityId: e.id, objective: "explode", team: e.team })) return;
  const def = bombDef(e);
  const { by, x, y, z } = e;
  objectiveOff(ctx);
  objectiveEnds(ctx, STRIKE_SIDE.Attackers, "exploded", by);
  ctx.world.remove(e, "exploded");
  bombEvent(ctx, "exploded", e, by, def.id);
  blast(ctx, { id: e.id, owner: by, team: NO_TEAM, item: def.id, x, y, z }, def.blast);
}

/** One tick of a planted bomb (see the header). */
export function stepPlanted(ctx: SimContext, e: BombEntity): void {
  if (!roundOn(ctx)) return;
  const now = ctx.state.time;
  if (ctx.hooks.objectiveProgress.size) {
    const elapsed = Math.max(0, now - e.plantedAt - TICK_DT);
    const p = control(ctx, "objectiveProgress", { soldierId: e.by, entityId: e.id, objective: "fuse", from: elapsed, to: elapsed + TICK_DT });
    const delta = p ? p.to - elapsed : 0;
    e.until += TICK_DT - delta;
    e.plantedAt += TICK_DT - delta;
  }
  e.defuser = defuserOf(ctx, e);
  if (now >= e.until - EPSILON) return explode(ctx, e);
  if (now >= e.beepAt - EPSILON) beep(ctx, e);
}

/** Has the fuse of planted bomb `e` run out by now (a defuse finished then is too late)? */
export const fuseOut = (now: number, e: Readonly<Pick<BombEntity, "until">>): boolean => now >= e.until - EPSILON;
