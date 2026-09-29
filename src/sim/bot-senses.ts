/**
 * What a bot perceives (PLAN §4 "Targets and bots").
 *
 * - **Sight** (`visibleEnemy`): a living enemy on the bot's "screen" — the
 *   view a player standing where it stands would have (`botView`: the 16:9
 *   rectangle of rules.botViewHalfWidth × botViewHalfHeight, pushed along
 *   its aim by the camera's look-ahead), so a bot never sees, and never
 *   shoots, anyone who could not see it back — in its field of view (or very
 *   close, or the target it is already fighting), in line of sight
 *   (sim/los.ts `soldiersSee`: eye to eye, over crates, sandbags and low
 *   walls; walls, tall blocks and dense smoke block it), and no farther
 *   than the weather lets anyone see (`rules.visibility`, sim/weather.ts:
 *   the player's fog of war stops at the same distance). A flashbang's
 *   whiteout shrinks that screen, to nothing at the blind limit
 *   (sim/bot-blind.ts).
 * - **Hearing** (`hearEvent`, fed every event from Sim.emit, so what is
 *   heard lands in the brain — the state — at once): enemy gunfire, running
 *   footsteps (walking is silent; rain and wind mask them: `rules.stepHearing`)
 *   and explosions within their ranges (a suppressed shot's much shorter),
 *   through walls, send a bot that is not
 *   fighting to search there; a deafened bot's ranges shrink by its hearing
 *   mod (sim/damage/status.ts). A blow from an
 *   enemy it did not see sends it toward where the blow came from. Hearing
 *   only ever sends a bot to look: it fires at what it sees.
 */
import { angleDiff } from "../core/math";
import { ITEMS } from "./content";
import { tagsOf } from "./items/modes";
import { BLIND, sightScale } from "./bot-blind";
import type { SimContext } from "./context";
import { blindness, statusMod } from "./damage/status";
import type { SimEvent, SimEventMap } from "./events";
import { soldiersSee } from "./los";
import { eyeHeight } from "./stance";
import type { BotBrain, SimRules, Soldier } from "./state";
import { withinVisibility } from "./weather";

/** The tag of a gun heard less far (a suppressor on: an item's, or its mode's). */
export const SILENCED = "silenced";

export const SENSES = {
  /** Farthest a bot notices anyone (m): never reached any more, its screen (`botView`) is smaller. */
  sightRange: 40,
  /** Half-angle of its field of view (radians, about 110°). */
  fovHalf: 1.9,
  /** Anyone this close is noticed whatever way the bot faces (m). */
  nearSense: 3,
  /** Blinder than this, a bot sees nothing (below it, its screen shrinks: sim/bot-blind.ts `sightScale`). */
  blindLimit: BLIND.limit,
  /** Hearing ranges (m). */
  hearShot: 30,
  hearStep: 9,
  hearBlast: 40,
  // appended (Phase 3: suppressed guns)
  /** A shot through a suppressor (a gun whose tags, in the mode it fired in, say "silenced"): heard this far (m). */
  hearSilenced: 12,
  /** How far back along a blow to look when its distance is unknown (m). */
  hitGuess: 8,
  /**
   * The camera's look-ahead (client/camera.ts LOOK_AHEAD, LOOK_AHEAD_MAX; a
   * test holds them equal): a bot's screen leans along its aim by this share
   * of its aim distance, capped (m).
   */
  lookAhead: 0.3,
  lookAheadMax: 5,
} as const;

/** A bot's screen: the centre of the view rectangle and its half extents (m, world axes). */
export interface BotView {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

/**
 * What a player standing where the bot stands would see: the rules' view
 * rectangle centred on the bot, leaned along its aim like the camera leans
 * toward the cursor (a share of the aim distance, capped).
 */
export function botView(s: Readonly<Soldier>, rules: Readonly<SimRules>, out: BotView = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 }): BotView {
  const lean = Math.min(SENSES.lookAhead * Math.max(0, s.aimDist), SENSES.lookAheadMax);
  out.x = s.x + Math.cos(s.aim) * lean;
  out.y = s.y + Math.sin(s.aim) * lean;
  out.halfWidth = rules.botViewHalfWidth;
  out.halfHeight = rules.botViewHalfHeight;
  return out;
}

const view: BotView = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 };

/** (x, y) is on the bot's screen (`scale` < 1: a screen shrunk by a whiteout, round the same centre). */
export function inBotView(s: Readonly<Soldier>, rules: Readonly<SimRules>, x: number, y: number, scale = 1): boolean {
  botView(s, rules, view);
  return Math.abs(x - view.x) <= view.halfWidth * scale && Math.abs(y - view.y) <= view.halfHeight * scale;
}

/** The enemy a bot sees and should fight: the one it already fights if still in sight, else the nearest. */
export function visibleEnemy(ctx: SimContext, s: Soldier): Soldier | null {
  // A whiteout shrinks its screen, down to nothing at the blind limit.
  const sight = sightScale(blindness(s));
  if (sight <= 0) return null;
  const st = ctx.state;
  const current = s.bot && s.bot.mode === "engage" ? s.bot.targetId : -1;
  let best: Soldier | null = null;
  let bestScore = Infinity;
  for (const o of st.soldiers) {
    if (!o.alive || o.team === s.team || !inBotView(s, st.rules, o.x, o.y, sight)) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d > SENSES.sightRange || !withinVisibility(st.rules, dx, dy)) continue;
    const score = o.id === current ? d - 5 : d;
    if (score >= bestScore) continue;
    if (o.id !== current && d > SENSES.nearSense * sight && Math.abs(angleDiff(s.aim, Math.atan2(dy, dx))) > SENSES.fovHalf) continue;
    // Eye to eye, each at its stance's height (a crouched soldier peeks over a low wall, and is seen).
    if (!soldiersSee(ctx.map, st.smokes, s.x, s.y, o.x, o.y, eyeHeight(s), eyeHeight(o))) continue;
    best = o;
    bestScore = score;
  }
  return best;
}

/** Go and look at (x, y). A blinded bot only remembers where to look once it can see again. */
export function investigate(b: BotBrain, x: number, y: number): void {
  b.lastKnownX = x;
  b.lastKnownY = y;
  if (b.mode === "blind") return;
  b.mode = "search";
  b.lostTimer = 0;
}

/** A shot fired through a suppressor: its gun's tags, in the mode it fired in (sim/items/modes.ts), say "silenced". */
function silenced(e: SimEventMap["shot"]): boolean {
  const def = ITEMS.find(e.weapon);
  return def !== undefined && tagsOf(def, { mode: e.mode ?? 0 }).includes(SILENCED);
}

/** Let the bots hear an event (called by Sim.emit for every event). */
export function hearEvent(ctx: SimContext, e: SimEvent): void {
  switch (e.type) {
    case "shot":
      noise(ctx, e.soldierId, e.x, e.y, silenced(e) ? SENSES.hearSilenced : SENSES.hearShot);
      return;
    case "step":
      if (e.loud) noise(ctx, e.soldierId, e.x, e.y, SENSES.hearStep * ctx.state.rules.stepHearing);
      return;
    case "explode":
      noise(ctx, e.ownerId, e.x, e.y, SENSES.hearBlast);
      return;
    case "hit":
      struck(ctx, e);
      return;
    case "blind":
      flashed(ctx, e);
      return;
  }
}

/** A bot remembers where the flash that blinded it went off (it turns and backs away from it). */
function flashed(ctx: SimContext, e: SimEventMap["blind"]): void {
  const b = ctx.state.soldiers.find((o) => o.id === e.soldierId)?.bot;
  if (!b) return;
  b.flashX = e.fromX;
  b.flashY = e.fromY;
}

/** Enemies of the source within `range` who are not fighting go to look. */
function noise(ctx: SimContext, sourceId: number, x: number, y: number, range: number): void {
  const st = ctx.state;
  const src = st.soldiers.find((o) => o.id === sourceId);
  if (!src) return;
  for (const b of st.soldiers) {
    if (!b.bot || !b.alive || b.team === src.team || b.bot.mode === "engage") continue;
    // Deafened, it hears less far (sim/damage/status.ts: 1 with no status).
    if (Math.hypot(b.x - x, b.y - y) <= range * statusMod(b, "hearing")) investigate(b.bot, x, y);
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
