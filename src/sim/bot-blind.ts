/**
 * Flashbangs on bots (user feedback: "flash bangs do not have any effect on
 * bots"). A bot's whiteout is its `blinded` status (sim/damage/status.ts
 * `blindness`: it holds for `blindHold`, then fades), and it scales
 * everything smoothly:
 *
 * - **Partly blinded** (below BLIND.limit): its screen shrinks
 *   (`sightScale`, sim/perception/view.ts: every soldier's), its aim wanders much further
 *   (`blindAimError`, added to the brain's settled error) and it turns
 *   slower (`turnScale`).
 * - **Blinded** (at BLIND.limit or more): it sees nothing, drops the fight
 *   and panics like a CS player (`panic`, mode "blind"), the harder the
 *   whiter it is (`panicOf`): a bot flashed mid-fight may spray briefly and
 *   wildly at where it last SAW the enemy (sim/bot-memory.ts: never at a
 *   sound; likelier the whiter); then it
 *   turns its face away from the flash and staggers back from it while the
 *   whiteout holds (a shuffle just past the limit, a stagger at full), and
 *   stands turned away while it fades.
 * - **Recovering** (`recover`): it goes to look where it last saw (or heard)
 *   the enemy — or where the flash came from — and the next enemy it sees
 *   takes a fresh reaction (no quick re-sight) plus a short daze, with a
 *   fresh aim error, while what is left of the whiteout still shrinks its
 *   view and spoils its aim.
 *
 * The flash's light reaches bots by the same rules as players (sim/projectiles/flash.ts:
 * facing, distance, indoors or out; teammates' flashes too), and its bang
 * deafens and dazes them as it does anyone (sim/damage/status.ts mods: they
 * hear less far, turn slower, aim wider). Everything here is deterministic:
 * randomness only from the state's RNG.
 */
import type { Vec2 } from "../core/math";
import * as smath from "../core/smath";
import { foeSeen, lastSeen } from "./bot-memory";
import { heardBy } from "./bot-senses";
import type { Intent } from "./bots";
import { BUTTON } from "./command";
import type { SimContext } from "./context";
import { blindHold, blindness } from "./damage/status";
import { heldItem } from "./loadout";
import { botRandom, botRange } from "./random";
import { isReloading } from "./items/reload";
import { wieldedDef } from "./items/inventory";
import { BLIND_LIMIT } from "./perception/view";
import type { BotBrain, Soldier } from "./state";
import { TICK_DT } from "./types";
import type { KnownSoldier } from "./known";

export { sightScale } from "./perception/view";

type Span = readonly [number, number];

export const BLIND = {
  /** At or past this whiteout a bot sees nothing (as any soldier: sim/perception/view.ts) and panics. */
  limit: BLIND_LIMIT,
  /** Extra aim error (rad) at a full whiteout, scaled by the amount. */
  aimError: 0.8,
  /** Share of the turn rate lost at the limit (and beyond). */
  turnLoss: 0.7,
  /** Chance that a bot blinded mid-fight sprays at where it last saw the enemy, and for how long (s). */
  sprayChance: 0.5,
  spray: [0.3, 0.7] as Span,
  /** How wild the spray is: aim swing (rad) either side, and how fast it swings (rad/s). */
  sprayError: 0.35,
  spraySway: 9,
  /** How far it sways from side to side as it staggers back (share of its step), and how fast (rad/s). */
  stagger: 0.45,
  staggerRate: 5,
  /** The panic's least share (just past the limit; whole at a full whiteout): of its backing-off step and of its spray chance. */
  panicLeast: 0.35,
  /** Daze added once to its first reaction after the blindness wears off (s). */
  daze: [0.3, 0.6] as Span,
  /** A fight lost this recently (s) still counts as a fight when the flash hits (it may spray). */
  fightMemory: 1,
} as const;

const ZERO: Vec2 = { x: 0, y: 0 };

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Extra aim error (rad) at this whiteout. */
export const blindAimError = (amount: number): number => BLIND.aimError * clamp01(amount);

/** Share of its turn rate a bot keeps at this whiteout. */
export const turnScale = (amount: number): number => 1 - BLIND.turnLoss * clamp01(amount / BLIND.limit);

/** Blinded past the limit: it sees nothing and panics. */
export const isBlinded = (s: Readonly<KnownSoldier>): boolean => blindness(s) >= BLIND.limit;

/** How hard a blinded bot panics, BLIND.panicLeast (just past the limit) .. 1 (a full whiteout). */
export const panicOf = (amount: number): number => BLIND.panicLeast + (1 - BLIND.panicLeast) * clamp01((amount - BLIND.limit) / (1 - BLIND.limit));

/** A fully blinded bot's tick: drop the fight (the first tick), maybe spray, then turn away and stagger back. */
export function panic(ctx: SimContext, s: Soldier, b: BotBrain): Intent {
  if (b.mode !== "blind") enterPanic(ctx, s, b);
  // The spray goes where it last saw an enemy: the one it was fighting (`enterPanic` starts one only with that sight).
  const seen = b.sprayTimer > 0 ? lastSeen(b.memory) : null;
  if (seen) {
    b.sprayTimer = Math.max(0, b.sprayTimer - TICK_DT);
    const toward = smath.atan2(seen.y - s.y, seen.x - s.x);
    const aim = toward + BLIND.sprayError * smath.sin(ctx.state.time * BLIND.spraySway + s.id * 1.3);
    const aimDist = smath.hypot(seen.x - s.x, seen.y - s.y);
    return { move: ZERO, aim, aimDist, fire: ctx.state.rules.botsFire && loaded(s), exact: aim, tolerance: Math.PI, buttons: 0 };
  }
  const dx = s.x - b.flashX;
  const dy = s.y - b.flashY;
  const away = smath.hypot(dx, dy) > 1e-6 ? smath.atan2(dy, dx) : s.aim + Math.PI;
  // While the whiteout holds it staggers back, weaving; as it fades it stands, still turned away.
  if (blindHold(s) <= 0) return { move: ZERO, aim: away, aimDist: 2, fire: false, exact: s.aim, tolerance: 0, buttons: 0 };
  const weave = BLIND.stagger * smath.sin(ctx.state.time * BLIND.staggerRate + s.id * 2.1);
  const mx = smath.cos(away) - smath.sin(away) * weave;
  const my = smath.sin(away) + smath.cos(away) * weave;
  // Whiter, it backs off harder (a shuffle just past the limit).
  const step = panicOf(blindness(s)) / smath.hypot(mx, my);
  return { move: { x: mx * step, y: my * step }, aim: away, aimDist: 2, fire: false, exact: s.aim, tolerance: 0, buttons: BUTTON.Walk };
}

/**
 * The blindness wore off (below the limit): go and look where its memory
 * leads — where it last saw the enemy, a sound since, or where the flash went
 * off. The next enemy it sees is a fresh sight, with a daze on top of the
 * reaction.
 */
export function recover(ctx: SimContext, b: BotBrain): void {
  b.mode = "search";
  b.targetId = -1;
  b.lostTimer = 0;
  b.sprayTimer = 0;
  b.dazeTimer = botRange(ctx.state, BLIND.daze[0], BLIND.daze[1]);
}

/** Flashed past the limit: forget the target (a fresh reaction later), and maybe spray if it was fighting. */
function enterPanic(ctx: SimContext, s: Soldier, b: BotBrain): void {
  // Fighting: an enemy in its sight now, or one it lost sight of a moment ago (a sound is no fight).
  const now = ctx.state.time;
  const foe = foeSeen(b);
  const fighting = foe !== null && (b.mode === "engage" || (b.mode === "search" && now - foe.at < BLIND.fightMemory));
  b.mode = "blind";
  b.targetId = -1;
  b.burstLeft = 0;
  b.stuckCount = 0;
  if (!fighting) {
    // Not fighting: it will go and look where the flash came from — its bang, heard as any sound is.
    heardBy(ctx, s, b.flashX, b.flashY, smath.hypot(b.flashX - s.x, b.flashY - s.y), "bang");
    b.sprayTimer = 0;
    return;
  }
  // Whiter, likelier to spray.
  b.sprayTimer = loaded(s) && botRandom(ctx.state) < BLIND.sprayChance * panicOf(blindness(s)) ? botRange(ctx.state, BLIND.spray[0], BLIND.spray[1]) : 0;
}

/** A gun in hand with rounds in it (the knife never sprays). */
function loaded(s: Soldier): boolean {
  if (wieldedDef(s).fire?.kind === "melee") return false;
  const item = heldItem(s);
  return item !== null && item.mag > 0 && !isReloading(s) && s.drawTimer <= 0;
}
