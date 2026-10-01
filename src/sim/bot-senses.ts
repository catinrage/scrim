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
 *   (sim/bot-blind.ts). On a dark night, past the dark-sight range, only a
 *   lit enemy is seen (sim/dark-sight.ts: the player's fog of war too).
 * - **Hearing** (`hearEvent`, fed every event from Sim.emit, so what is
 *   heard lands in the brain — the state — at once): enemy gunfire (a shot
 *   through a suppressor — its gun "silenced" in the mode it is in — only
 *   close by), a chainsaw screaming (far: its action's `heard`), a laser's
 *   beam humming (its action's `heard`), running
 *   footsteps (walking is silent; rain and wind mask them:
 *   `rules.stepHearing`) and explosions within their ranges, through walls,
 *   send a bot that is not fighting to search there; a deafened bot's ranges
 *   shrink by its hearing mod (sim/damage/status.ts), and its difficulty's
 *   `hearing` scales them (sim/bot-difficulty.ts). A blow from an
 *   enemy it did not see sends it toward where the blow came from. A noise
 *   something made (`noise`, sim/noise.ts: a noise maker, a door, a switch)
 *   is heard within its own reach. Hearing only ever sends a bot to look: it
 *   fires at what it sees.
 */
import { angleDiff } from "../core/math";
import * as smath from "../core/smath";
import { BLIND, sightScale } from "./bot-blind";
import { difficultyOf } from "./bot-difficulty";
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import { seenInDark } from "./dark-sight";
import { blindness, statusMod } from "./damage/status";
import type { SimEvent, SimEventMap } from "./events";
import { soldiersSee } from "./los";
import { eyeHeight } from "./stance";
import { smokeFor } from "./thermal-sight";
import { tagsOf } from "./items/modes";
import { heardFrom } from "./items/melee";
import { beamHeard, HEARD_EVERY } from "./items/beam";
import type { BotBrain, SimRules, Soldier } from "./state";
import { hostile } from "./teams/teams";
import { withinVisibility } from "./weather";
import { apparent, bodyThrough, spotX, spotY } from "./portals/sight";
import { links } from "./portals/transit";
import { guarded } from "./spawn-guard";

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
  /** A shot through a suppressor (appended, Phase 3: the MP5-SD, a USP-S or M4A1-S with its can on), heard this far (m). */
  hearSilenced: 10,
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
  out.x = s.x + smath.cos(s.aim) * lean;
  out.y = s.y + smath.sin(s.aim) * lean;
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

/** The enemy a bot sees and should fight (sim/teams/teams.ts `hostile`): the one it already fights if still in sight, else the nearest. */
export function visibleEnemy(ctx: SimContext, s: Soldier): Soldier | null {
  // A whiteout shrinks its screen, down to nothing at the blind limit.
  const sight = sightScale(blindness(s));
  if (sight <= 0) return null;
  const st = ctx.state;
  const current = s.bot && s.bot.mode === "engage" ? s.bot.targetId : -1;
  let best: Soldier | null = null;
  let bestScore = Infinity;
  for (const o of st.soldiers) {
    // One under spawn protection is no target (sim/spawn-guard.ts): no shot is wasted on it.
    if (!o.alive || guarded(o) || !hostile(st, s, o) || !inBotView(s, st.rules, o.x, o.y, sight)) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const d = smath.hypot(dx, dy);
    if (d > SENSES.sightRange || !withinVisibility(st.rules, dx, dy) || !seenInDark(st.rules, s, o, dx, dy)) continue;
    const score = o.id === current ? d - 5 : d;
    if (score >= bestScore) continue;
    if (o.id !== current && d > SENSES.nearSense * sight && Math.abs(angleDiff(s.aim, smath.atan2(dy, dx))) > SENSES.fovHalf) continue;
    // Eye to eye, each at its stance's height (a crouched soldier peeks over a low wall, and is seen).
    // Smoke hides nothing from eyes that see heat (thermal goggles: sim/thermal-sight.ts).
    if (!soldiersSee(ctx.map, smokeFor(ctx, s), s.x, s.y, o.x, o.y, eyeHeight(s), eyeHeight(o))) continue;
    best = o;
    bestScore = score;
  }
  // Nobody in plain sight: maybe someone through a linked pair of portals (sim/portals/sight.ts).
  if (best || links(ctx.world).length === 0) return best;
  return throughPortals(ctx, s, sight, current);
}

const seen = { x: 0, y: 0 };

/**
 * The nearest enemy a bot sees through a linked pair of portals (the entry's
 * window on its screen and in its field of view, eye to eye through it), as it
 * appears to it: standing through the pair, behind the entry's face — where a
 * round aimed at it goes through, and where the bot heads to chase it (it
 * holds its fire: its line to him is the wall, sim/bot-stance.ts). A copy
 * with that place, never kept; null if none.
 */
function throughPortals(ctx: SimContext, s: Soldier, sight: number, current: number): Soldier | null {
  const st = ctx.state;
  const pairs = links(ctx.world);
  botView(s, st.rules, view);
  let best: Soldier | null = null;
  let bestD = Infinity;
  let bx = 0;
  let by = 0;
  for (const o of st.soldiers) {
    if (!o.alive || guarded(o) || !hostile(st, s, o)) continue;
    const l = bodyThrough(ctx.map, smokeFor(ctx, s), pairs, s.x, s.y, eyeHeight(s), o.x, o.y, eyeHeight(o), view, sight);
    if (!l) continue;
    const dx = spotX(l.from) - s.x;
    const dy = spotY(l.from) - s.y;
    if (!withinVisibility(st.rules, dx, dy) || !seenInDark(st.rules, s, o, dx, dy)) continue;
    if (o.id !== current && smath.hypot(dx, dy) > SENSES.nearSense * sight && Math.abs(angleDiff(s.aim, smath.atan2(dy, dx))) > SENSES.fovHalf) continue;
    apparent(l, o.x, o.y, seen);
    const d = smath.hypot(seen.x - s.x, seen.y - s.y);
    if (d >= bestD) continue;
    best = o;
    bestD = d;
    bx = seen.x;
    by = seen.y;
  }
  return best ? { ...best, x: bx, y: by } : null;
}

/** Go and look at (x, y). A blinded bot only remembers where to look once it can see again. */
export function investigate(b: BotBrain, x: number, y: number): void {
  b.lastKnownX = x;
  b.lastKnownY = y;
  if (b.mode === "blind") return;
  b.mode = "search";
  b.lostTimer = 0;
}

/** Let the bots hear an event (called by Sim.emit for every event). */
export function hearEvent(ctx: SimContext, e: SimEvent): void {
  switch (e.type) {
    case "shot":
      noise(ctx, e.soldierId, e.x, e.y, silencedShot(e) ? SENSES.hearSilenced : SENSES.hearShot);
      return;
    case "step":
      if (e.loud) noise(ctx, e.soldierId, e.x, e.y, SENSES.hearStep * ctx.state.rules.stepHearing);
      return;
    case "explode":
      noise(ctx, e.ownerId, e.x, e.y, SENSES.hearBlast);
      return;
    case "melee":
      // A blade is silent; a chainsaw screams (its action's `heard`: sim/items/melee.ts).
      screams(ctx, e.soldierId, heardFrom(e.item));
      return;
    case "hit":
      struck(ctx, e);
      return;
    case "blind":
      flashed(ctx, e);
      return;
    // appended (Phase 4: the laser rifle) A beam hums and crackles: heard within its action's `heard`, from its muzzle.
    case "beam":
      if (e.hop === 0 && ctx.state.tick % HEARD_EVERY === 0) noise(ctx, e.soldierId, e.x0, e.y0, beamHeard(e.item));
      return;
    // appended (Heist's world pieces: sim/noise.ts) A noise something made — a noise maker landing, a door, a switch:
    // heard within its own reach. A place to go and look at, like every sound: never a sighting.
    case "noise":
      noise(ctx, e.by, e.x, e.y, e.reach, true);
      return;
  }
}

/**
 * Was a shot fired through a suppressor: is its gun, in the mode it was fired in, tagged "silenced"? A shot from an
 * item with modes says its mode; one without has its own tags only. (The sound pings ask it too: ui/ui-events.ts.)
 */
export function silencedShot(e: Pick<SimEventMap["shot"], "weapon" | "mode">): boolean {
  const def = ITEMS.find(e.weapon);
  return def !== undefined && tagsOf(def, e.mode === undefined ? null : { mode: e.mode }).includes("silenced");
}

/** A bot remembers where the flash that blinded it went off (it turns and backs away from it). */
function flashed(ctx: SimContext, e: SimEventMap["blind"]): void {
  const b = ctx.state.soldiers.find((o) => o.id === e.soldierId)?.bot;
  if (!b) return;
  b.flashX = e.fromX;
  b.flashY = e.fromY;
}

/**
 * Bots hostile to the source (sim/teams/teams.ts) within `range` who are not fighting go to look. `anyone`: a sound
 * put down to nobody (`sourceId` -1: a `noise` the world made) is everyone's to hear.
 */
function noise(ctx: SimContext, sourceId: number, x: number, y: number, range: number, anyone = false): void {
  const st = ctx.state;
  const src = st.soldiers.find((o) => o.id === sourceId);
  if (!src && !(anyone && sourceId < 0)) return;
  for (const b of st.soldiers) {
    if (!b.bot || !b.alive || (src !== undefined && !hostile(st, b, src)) || b.bot.mode === "engage") continue;
    // Deafened, it hears less far (sim/damage/status.ts: 1 with no status); its difficulty hears less or further.
    if (smath.hypot(b.x - x, b.y - y) <= range * statusMod(b, "hearing") * difficultyOf(st.rules, b).hearing) investigate(b.bot, x, y);
  }
}

/** Bots hostile to soldier `sourceId` within `range` of it who are not fighting go to look (0: nothing to hear). */
function screams(ctx: SimContext, sourceId: number, range: number): void {
  if (range <= 0) return;
  const src = ctx.state.soldiers.find((o) => o.id === sourceId);
  if (src) noise(ctx, sourceId, src.x, src.y, range);
}

/** A bot hit by an enemy (not itself, not a friend's stray round) it is not fighting looks back along the blow. */
function struck(ctx: SimContext, e: SimEventMap["hit"]): void {
  if (e.targetKind !== "soldier") return;
  const st = ctx.state;
  const b = st.soldiers.find((o) => o.id === e.targetId);
  if (!b?.bot || !b.alive || b.bot.mode === "engage") return;
  const attacker = st.soldiers.find((o) => o.id === e.attackerId);
  if (!attacker || !hostile(st, b, attacker)) return;
  const back = e.distance ?? SENSES.hitGuess;
  investigate(b.bot, e.x - smath.cos(e.angle) * back, e.y - smath.sin(e.angle) * back);
}
