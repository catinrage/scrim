/**
 * What a bot perceives (PLAN §4 "Targets and bots").
 *
 * - **Sight** (`visibleEnemy`): a living enemy the bot SEES — the perception service's rule (sim/perception/: on its
 *   screen, the view a player standing where it stands would have, shrunk by a flashbang's whiteout to nothing at
 *   the blind limit; within the weather's visibility; made out in the dark; the line between their eyes clear of
 *   walls and dense smoke; or all of that through a linked pair of portals) — so a bot never sees, and never
 *   shoots, anyone who could not see it back. What is the bot's own is whom it looks at: an enemy in its field of
 *   view (or very close, or the target it is already fighting), not one under spawn protection, the one it already
 *   fights if still in sight, else the nearest. With fog off, it notices the whole screen in every direction,
 *   including enemies behind cover, just as a player does; a whiteout still blinds it.
 * - **Hearing** (`hearEvent`, fed every event from Sim.emit, so what is
 *   heard lands in the brain — the state — at once): enemy gunfire (a shot
 *   through a suppressor — its gun "silenced" in the mode it is in — only
 *   close by), a chainsaw screaming (far: its action's `heard`), a laser's
 *   beam humming (its action's `heard`), running
 *   footsteps (walking is silent) and explosions, and a noise something made
 *   (`noise`, sim/noise.ts: a noise maker, a door, a switch) within its own
 *   reach. Whether a bot hears one is the hearing service's rule
 *   (sim/perception/hearing.ts `hears`: the sound's reach, less in rain and
 *   wind for a footstep, less for a deafened ear, cut by the walls and shut
 *   doors between); its difficulty's `hearing` is how keen its ear is
 *   (sim/bot-difficulty.ts). A blow from an enemy tells it
 *   which way to look, not where the enemy is — unless it heard the shot.
 *
 * The two are kept apart in its memory (sim/bot-memory.ts; docs/plan M2.3). A
 * sight is who, where and when. A sound is a place, when, what kind and how
 * unsure — the farther off, the less sure, and never who made it (`heardBy`).
 * Hearing only ever sends a bot that is not fighting to look (`investigate`):
 * it fires at what it sees, and at nothing else.
 */
import { angleDiff } from "../core/math";
import * as smath from "../core/smath";
import { difficultyOf } from "./bot-difficulty";
import { brainOf } from "./brain-registry";
import { ITEMS } from "./content";
import { blurOf, hear, MEMORY, type HeardKind } from "./bot-memory";
import type { SimContext } from "./context";
import type { SimEvent, SimEventMap } from "./events";
import { tagsOf } from "./items/modes";
import { heardFrom } from "./items/melee";
import { beamHeard, beamReport, HEARD_EVERY } from "./items/beam";
import { hears, SOUNDS, type Sound, type SoundDef } from "./perception/hearing";
import { eyeOf, type Eye } from "./perception/look";
import { makesOut, seesThrough, sightClear } from "./perception/sight";
import { BLIND_LIMIT, VIEW } from "./perception/view";
import type { BotBrain, SimState, Soldier } from "./state";
import { hostile } from "./teams/teams";
import { apparent, spotX, spotY } from "./portals/sight";
import { links } from "./portals/transit";
import { guarded } from "./spawn-guard";
import { simNoise } from "./weather";
import { soundKind, soundRow, stepRow } from "./sounds";
import { visible } from "./hooks/control-visibility";
import { LAYER } from "./world/entity";

/** Above this roster size, perception and hearing query the spatial hash instead of scanning `state.soldiers`. */
const SPATIAL_MIN = 12;
const sightNear: number[] = [];
const hearNear: number[] = [];

const soldierOf = (ctx: SimContext, id: number): Soldier | undefined => ctx.world.soldier(id) ?? ctx.state.soldiers.find((o) => o.id === id);

// A soldier's screen is the perception service's (sim/perception/view.ts): the names it has always had here.
export { botView, inBotView, type BotView } from "./perception/view";

export const SENSES = {
  /** Farthest a bot notices anyone (m): never reached any more, its screen (`botView`) is smaller. */
  sightRange: 40,
  /** Half-angle of its field of view (radians, about 110°). */
  fovHalf: 1.9,
  /** Anyone this close is noticed whatever way the bot faces (m). */
  nearSense: 3,
  /** Blinder than this, a bot sees nothing (below it, its screen shrinks: sim/perception/view.ts `sightScale`). */
  blindLimit: BLIND_LIMIT,
  /** Hearing ranges in the open (m): the hearing service's table (sim/perception/hearing.ts SOUNDS), under the names they had here. */
  hearShot: SOUNDS.shot.reach,
  hearStep: SOUNDS.step.reach,
  hearBlast: SOUNDS.blast.reach,
  /** A shot through a suppressor (appended, Phase 3: the MP5-SD, a USP-S or M4A1-S with its can on), heard this far (m). */
  hearSilenced: SOUNDS.silenced.reach,
  /** How far back along a blow a bot looks (m): a blow tells it which way, not how far (B2). */
  hitGuess: 8,
  /** A blow adds nothing to a sound heard this lately (s): the blow's own, most likely (a beam hums every 8 ticks). */
  heardFresh: 0.25,
  /** The camera's look-ahead, as every soldier's screen leans (sim/perception/view.ts VIEW; a test holds them equal to the camera's). */
  lookAhead: VIEW.lookAhead,
  lookAheadMax: VIEW.lookAheadMax,
} as const;

/**
 * The enemy a bot sees and should fight (sim/teams/teams.ts `hostile`): the one it already fights if still in sight,
 * else the nearest. Seeing is the perception service's (its screen, the weather, the dark, the line between their
 * eyes, smoke and heat: sim/perception/sight.ts); whom it looks at is the bot's — its field of view, the spawn
 * guard, the nearest first.
 */
/** Score candidate `o` as a visible enemy of `s` (lower is better; Infinity: not visible or worse than `bestScore`). */
function enemyScore(ctx: SimContext, st: SimState, s: Soldier, eye: Eye, o: Soldier, current: number, bestScore: number, hookOn: boolean): number {
  // One under spawn protection or hidden inside a hull is no target: no shot is wasted on it.
  if (!o.alive || o.hidden || guarded(o) || !hostile(st, s, o)) return Infinity;
  const baseMakesOut = makesOut(st.rules, eye, s, o);
  if (!baseMakesOut && !hookOn) return Infinity;
  const dx = o.x - s.x;
  const dy = o.y - s.y;
  const d = smath.hypot(dx, dy);
  if (d > SENSES.sightRange) return Infinity;
  const score = o.id === current ? d - 5 : d;
  if (score >= bestScore) return Infinity;
  if (st.rules.fogOfWar && o.id !== current && d > SENSES.nearSense * eye.scale && Math.abs(angleDiff(s.aim, smath.atan2(dy, dx))) > SENSES.fovHalf) return Infinity;
  // With fog on, cover and smoke obscure the target; with it off, the picture is unobscured. Physical firing
  // lines are judged separately (bot-stance.ts). The costly part comes last — once a pair a look.
  const base = baseMakesOut && sightClear(ctx, eye, s, o);
  if (hookOn ? !visible(ctx, s.id, o.id, base) : !base) return Infinity;
  return score;
}

/** Whether bot `s` currently perceives hostile soldier `target` under the exact same sight/LOS rules as `visibleEnemy`. */
export function canBotSee(ctx: SimContext, s: Soldier, target: Soldier): boolean {
  const eye = eyeOf(ctx, s);
  if (eye.scale <= 0) return false;
  const hookOn = ctx.hooks.visibilityCheck.size > 0;
  return enemyScore(ctx, ctx.state, s, eye, target, target.id, Infinity, hookOn) < Infinity;
}

export function visibleEnemy(ctx: SimContext, s: Soldier): Soldier | null {
  // Its eyes this look: a whiteout shrinks its screen, down to nothing at the blind limit.
  const eye = eyeOf(ctx, s);
  if (eye.scale <= 0) return null;
  const st = ctx.state;
  const current = s.bot && s.bot.mode === "engage" ? s.bot.targetId : -1;
  const hookOn = ctx.hooks.visibilityCheck.size > 0;
  let best: Soldier | null = null;
  let bestScore = Infinity;
  if (st.soldiers.length <= SPATIAL_MIN) {
    for (let i = 0; i < st.soldiers.length; i++) {
      const o = st.soldiers[i]!;
      const score = enemyScore(ctx, st, s, eye, o, current, bestScore, hookOn);
      if (score < bestScore) {
        best = o;
        bestScore = score;
      }
    }
  } else {
    const screenR = smath.hypot(eye.reachX, eye.reachY);
    const useEye = !hookOn && screenR < SENSES.sightRange;
    const ids = ctx.world.near(useEye ? eye.x : s.x, useEye ? eye.y : s.y, useEye ? screenR : SENSES.sightRange, LAYER.Body, sightNear);
    for (let i = 0; i < ids.length; i++) {
      const o = ctx.world.soldier(ids[i]!);
      if (!o) continue;
      const score = enemyScore(ctx, st, s, eye, o, current, bestScore, hookOn);
      if (score < bestScore) {
        best = o;
        bestScore = score;
      }
    }
  }
  // Nobody in plain sight: maybe someone through a linked pair of portals (sim/portals/sight.ts).
  if (best || links(ctx.world).length === 0) return best;
  return throughPortals(ctx, s, eye, current);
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
function throughPortals(ctx: SimContext, s: Soldier, eye: Eye, current: number): Soldier | null {
  const st = ctx.state;
  let best: Soldier | null = null;
  let bestD = Infinity;
  let bx = 0;
  let by = 0;
  for (const o of st.soldiers) {
    if (!o.alive || o.hidden || guarded(o) || !hostile(st, s, o)) continue;
    const l = seesThrough(ctx, eye, s, o);
    if (!l) continue;
    const dx = spotX(l.from) - s.x;
    const dy = spotY(l.from) - s.y;
    if (st.rules.fogOfWar && o.id !== current && smath.hypot(dx, dy) > SENSES.nearSense * eye.scale && Math.abs(angleDiff(s.aim, smath.atan2(dy, dx))) > SENSES.fovHalf) continue;
    apparent(l, o.x, o.y, seen);
    const d = smath.hypot(seen.x - s.x, seen.y - s.y);
    if (d >= bestD || !visible(ctx, s.id, o.id, true)) continue;
    best = o;
    bestD = d;
    bx = seen.x;
    by = seen.y;
  }
  return best ? { ...best, x: bx, y: by } : null;
}

/**
 * Go and look where its memory leads (sim/bot-memory.ts `leadOf`: the sound it has just heard). A blinded bot only
 * goes once it can see again; the sound is in its memory all the same.
 */
export function investigate(b: BotBrain): void {
  if (b.mode === "blind") return;
  b.mode = "search";
  b.lostTimer = 0;
}

/**
 * Bot `s` hears a sound of `kind` from (x, y), `d` m off: where it seems to come from goes into its memory — a place
 * and how unsure it is (`blurOf`: more, the farther off), never who made it — and, not fighting, it goes to look.
 * Where it seems to come from is off the true spot by up to that much each way, the same for this bot from one
 * moment to the next (its hearing wanders slowly: deterministic noise of the sim's time, never the dice).
 */
export function heardBy(ctx: SimContext, s: Soldier, x: number, y: number, d: number, kind: HeardKind): void {
  const b = s.bot;
  if (!b) return;
  const now = ctx.state.time;
  const r = blurOf(d);
  const t = now * MEMORY.wander;
  hear(b.memory, x + r * simNoise(t, s.id * 2 + 1), y + r * simNoise(t, s.id * 2 + 2), now, kind, r);
  // The memory is every brain's; what it does about the sound is its brain's (sim/brains.ts: a soldier not fighting
  // goes to look; a guard answers it as it next thinks).
  brainOf(ctx, s).heard(ctx, s, b);
}

/** Let the bots hear an event (called by Sim.emit for every event). */
export function hearEvent(ctx: SimContext, e: SimEvent): void {
  switch (e.type) {
    case "shot":
      noise(ctx, e.soldierId, e.x, e.y, silencedShot(e) ? SOUNDS.silenced : SOUNDS.shot, "shot");
      return;
    case "step":
      // (Rain and wind mask a footstep: the table says so, the service applies `rules.stepHearing`.)
      // (A heavy suit's heard further: its `far` — sim/armour/steps.ts.)
      if (e.loud) noise(ctx, e.soldierId, e.x, e.y, stepRow(e.far), "step");
      return;
    case "explode":
      noise(ctx, e.ownerId, e.x, e.y, SOUNDS.blast, "blast");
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
      if (e.hop === 0 && ctx.state.tick % HEARD_EVERY === 0) noise(ctx, e.soldierId, e.x0, e.y0, beamHeard(e.item), "beam");
      // (appended: the elements) One that goes off with a report — a storm's thunder — is heard every time, that far,
      // and through what stands between as a blast is.
      if (e.hop === 0 && beamReport(e.item) > 0) noise(ctx, e.soldierId, e.x0, e.y0, { ...SOUNDS.blast, reach: beamReport(e.item) }, "shot");
      return;
    // appended (Heist's world pieces: sim/noise.ts) A noise something made — a noise maker landing, a door, a switch:
    // heard within its own reach. A place to go and look at, like every sound: never a sighting.
    case "noise":
      // (appended: one that says how much of what stands between it defies — a bell's toll, all of it — is cut that much less.)
      noise(ctx, e.by, e.x, e.y, e.loud === undefined ? e.reach : { reach: e.reach, audible: e.reach, loud: e.loud }, "noise", true);
      return;
    // appended (sound: sim/sounds.ts) A sound with no body to it — a decoy's — is heard as the event it sounds as:
    // its row of the one table, the same ears, the same walls between.
    case "sound": {
      const row = soundRow(e);
      const kind = soundKind(e);
      if (row && kind) noise(ctx, e.by, e.x, e.y, row, kind);
      return;
    }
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
  const b = soldierOf(ctx, e.soldierId)?.bot;
  if (!b) return;
  b.flashX = e.fromX;
  b.flashY = e.fromY;
}

/** Feed `sound` to one listening bot `b` if it is hostile to `src` and hears it. */
function hearCandidate(ctx: SimContext, st: SimState, src: Soldier | undefined, b: Soldier, x: number, y: number, sound: Sound, kind: HeardKind): void {
  if (!b.bot || !b.alive || (src !== undefined && !hostile(st, b, src))) return;
  if (hears(ctx, b, sound, difficultyOf(st.rules, b).hearing) > 0) heardBy(ctx, b, x, y, smath.hypot(b.x - x, b.y - y), kind);
}

/**
 * Bots hostile to the source (sim/teams/teams.ts) hear a sound of `kind` at (x, y): `of` its kind's row of the one
 * table (SOUNDS: its reach in the open, whether rain and wind mask it, how loud it is), or — a number — the reach
 * it brings itself (m: a noise's, a blade's scream, a beam's hum). Each one that the hearing service says hears it
 * (sim/perception/hearing.ts: the reach to its ear, cut by what stands between; its difficulty hears less far or
 * further) takes it into its memory (`heardBy`), and those not fighting go to look. `anyone`: a sound put down to
 * nobody (`sourceId` -1: a `noise` the world made) is everyone's to hear.
 */
function noise(ctx: SimContext, sourceId: number, x: number, y: number, of: SoundDef | number, kind: HeardKind, anyone = false): void {
  const st = ctx.state;
  const src = sourceId >= 0 ? soldierOf(ctx, sourceId) : undefined;
  if (!src && !(anyone && sourceId < 0)) return;
  const sound: Sound = typeof of === "number" ? { x, y, reach: of } : { x, y, reach: of.reach, masked: of.masked, loud: of.loud };
  const baseReach = sound.reach * (sound.masked ? st.rules.stepHearing : 1);
  if (!(baseReach > 0)) return;
  const list = st.soldiers;
  if (list.length <= SPATIAL_MIN) {
    for (const b of list) hearCandidate(ctx, st, src, b, x, y, sound, kind);
    return;
  }
  let maxKeen = difficultyOf(st.rules, { team: -1 }).hearing;
  for (let t = 0; t < st.teams.length; t++) maxKeen = Math.max(maxKeen, difficultyOf(st.rules, { team: t }).hearing);
  const maxReach = baseReach * maxKeen;
  if (!(maxReach > 0)) return;
  const ids = ctx.world.near(x, y, maxReach, LAYER.Body, hearNear);
  for (let i = 0; i < ids.length; i++) {
    const b = ctx.world.soldier(ids[i]!);
    if (b) hearCandidate(ctx, st, src, b, x, y, sound, kind);
  }
}

/** Bots hostile to soldier `sourceId` within `range` of it hear its blade scream (0: nothing to hear). */
function screams(ctx: SimContext, sourceId: number, range: number): void {
  if (range <= 0) return;
  const src = soldierOf(ctx, sourceId);
  if (src) noise(ctx, sourceId, src.x, src.y, range, "melee");
}

/**
 * A bot hit by an enemy (not itself, not a friend's stray round): the blow tells it which way it came from, not from
 * where (B2) — a guess SENSES.hitGuess m back along it goes into its memory, as unsure as that is far, and a bot that
 * is not fighting looks that way. Unless it has just heard the blow's own sound (the shot, the blast, the saw; a
 * beam's hum comes every few ticks: within SENSES.heardFresh s) — `hearEvent` got it first, or gets it next and
 * replaces the guess: then it knows where already.
 */
function struck(ctx: SimContext, e: SimEventMap["hit"]): void {
  if (e.targetKind !== "soldier") return;
  const st = ctx.state;
  const b = soldierOf(ctx, e.targetId);
  if (!b?.bot || !b.alive) return;
  const attacker = soldierOf(ctx, e.attackerId);
  if (!attacker || !hostile(st, b, attacker)) return;
  const heard = b.bot.memory.heard;
  if (heard !== null && heard.kind !== "hit" && st.time - heard.at <= SENSES.heardFresh) return;
  hear(b.bot.memory, e.x - smath.cos(e.angle) * SENSES.hitGuess, e.y - smath.sin(e.angle) * SENSES.hitGuess, st.time, "hit", SENSES.hitGuess);
  brainOf(ctx, b).heard(ctx, b, b.bot);
}
