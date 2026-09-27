/**
 * What a bot perceives (PLAN §4 "Targets and bots").
 *
 * - **Sight** (`visibleEnemy`): a living enemy within SENSES.sightRange, in
 *   the bot's field of view (or very close, or the target it is already
 *   fighting), in line of sight (sim/los.ts: every solid and dense smoke
 *   block it), while the bot is not flash-blinded.
 * - **Hearing** (`hearEvent`, fed every event from Sim.emit, so what is
 *   heard lands in the brain — the state — at once): enemy gunfire, running
 *   footsteps (walking is silent) and explosions within their ranges, through
 *   walls, send a bot that is not fighting to search there. A blow from an
 *   enemy it did not see sends it toward where the blow came from.
 */
import { angleDiff } from "../core/math";
import type { SimContext } from "./context";
import type { SimEvent, SimEventMap } from "./events";
import { lineOfSight } from "./los";
import type { BotBrain, Soldier } from "./state";

export const SENSES = {
  /** Farthest a bot notices anyone (m). */
  sightRange: 40,
  /** Half-angle of its field of view (radians, about 110°). */
  fovHalf: 1.9,
  /** Anyone this close is noticed whatever way the bot faces (m). */
  nearSense: 3,
  /** Blinder than this, a bot sees nothing. */
  blindLimit: 0.5,
  /** Hearing ranges (m). */
  hearShot: 30,
  hearStep: 9,
  hearBlast: 40,
  /** How far back along a blow to look when its distance is unknown (m). */
  hitGuess: 8,
} as const;

/** The enemy a bot sees and should fight: the one it already fights if still in sight, else the nearest. */
export function visibleEnemy(ctx: SimContext, s: Soldier): Soldier | null {
  if (s.flashBlind >= SENSES.blindLimit) return null;
  const st = ctx.state;
  const current = s.bot && s.bot.mode === "engage" ? s.bot.targetId : -1;
  let best: Soldier | null = null;
  let bestScore = Infinity;
  for (const o of st.soldiers) {
    if (!o.alive || o.team === s.team) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d > SENSES.sightRange) continue;
    const score = o.id === current ? d - 5 : d;
    if (score >= bestScore) continue;
    if (o.id !== current && d > SENSES.nearSense && Math.abs(angleDiff(s.aim, Math.atan2(dy, dx))) > SENSES.fovHalf) continue;
    if (!lineOfSight(ctx.map, st.smokes, s.x, s.y, o.x, o.y)) continue;
    best = o;
    bestScore = score;
  }
  return best;
}

/** Go and look at (x, y). */
export function investigate(b: BotBrain, x: number, y: number): void {
  b.mode = "search";
  b.lastKnownX = x;
  b.lastKnownY = y;
  b.lostTimer = 0;
}

/** Let the bots hear an event (called by Sim.emit for every event). */
export function hearEvent(ctx: SimContext, e: SimEvent): void {
  switch (e.type) {
    case "shot":
      noise(ctx, e.soldierId, e.x, e.y, SENSES.hearShot);
      return;
    case "step":
      if (e.loud) noise(ctx, e.soldierId, e.x, e.y, SENSES.hearStep);
      return;
    case "explode":
      noise(ctx, e.ownerId, e.x, e.y, SENSES.hearBlast);
      return;
    case "hit":
      struck(ctx, e);
      return;
  }
}

/** Enemies of the source within `range` who are not fighting go to look. */
function noise(ctx: SimContext, sourceId: number, x: number, y: number, range: number): void {
  const st = ctx.state;
  const src = st.soldiers.find((o) => o.id === sourceId);
  if (!src) return;
  for (const b of st.soldiers) {
    if (!b.bot || !b.alive || b.team === src.team || b.bot.mode === "engage") continue;
    if (Math.hypot(b.x - x, b.y - y) <= range) investigate(b.bot, x, y);
  }
}

/** A bot hit by an enemy it is not fighting looks back along the blow. */
function struck(ctx: SimContext, e: SimEventMap["hit"]): void {
  if (e.targetKind !== "soldier") return;
  const st = ctx.state;
  const b = st.soldiers.find((o) => o.id === e.targetId);
  if (!b?.bot || !b.alive || b.bot.mode === "engage") return;
  const attacker = st.soldiers.find((o) => o.id === e.attackerId);
  if (!attacker || attacker.team === b.team) return;
  const back = e.distance ?? SENSES.hitGuess;
  investigate(b.bot, e.x - Math.cos(e.angle) * back, e.y - Math.sin(e.angle) * back);
}
