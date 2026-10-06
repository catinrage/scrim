/**
 * Bots and the crouch (the crouch round; sim/stance.ts, sim/shot-line.ts).
 *
 * Crouched, a soldier is under a low wall's top (crouch cover, as in CS): pressed against one it neither sees nor is
 * seen by what is beyond it, and its rounds go into it. So a bot fights across a low wall standing, and crouches
 * behind one only to hide.
 *
 * Fire discipline, always: a bot holds its fire while the one it fights is
 * covered from where its own chest is — a round would only strike the low
 * wall in between (chest to chest). Between standing soldiers that never
 * happens (a seen soldier's chest is always in reach), so it changes nothing
 * a bot did before the crouch round.
 *
 * Crouching, when `rules.botsCrouch` is on (the game's default):
 * - **to hide** behind low cover while it reloads or heals (a bandage, a
 *   medkit): crouched there, the enemy standing up would neither see nor
 *   reach it. Down there it is blind to him too, so it hides from where it
 *   last saw him (its memory, `foeSeen`) until the reload or the dressing is
 *   done, holding still; then it stands up to fight;
 * - **to shoot far**: fighting beyond BOT_STANCE.far within its gun's range,
 *   when crouched it would still see him and its round still reach, it
 *   crouches and holds still for steadier shots (sim/stance.ts `steadiness`),
 *   bursts and pauses alike — never into the blind behind a low wall.
 * Otherwise it stands: to move, to close in, to fire over its cover and to
 * wait between bursts behind it (crouched it would see nothing), and whenever
 * the enemy is covered (it strafes and waits for him to show, so two bots
 * never wait each other out crouched behind low walls). Crouched, a bot moves
 * slowly and silently, as anyone does. A choice holds BOT_STANCE.hold seconds
 * (no bobbing on a cover's edge) unless it must stand to fire or duck to hide.
 *
 * Deterministic and random-free: its choices come from the state (no draws
 * from the gameplay RNG), so a sim with the rule off runs as before.
 */
import * as smath from "../core/smath";
import { BUTTON, hasButton } from "./command";
import type { SimContext } from "./context";
import type { Intent } from "./bots";
import { heldItem } from "./loadout";
import { isReloading } from "./items/reload";
import { reaches } from "./shot-line";
import { wieldedDef } from "./items/inventory";
import { ageOf, foeSeen } from "./bot-memory";
import { soldiersSee } from "./los";
import { chestAt, chestHeight, eyeAt, eyeHeight } from "./stance";
import type { BotBrain, Soldier } from "./state";
import { AIM_HEIGHT, EYE_HEIGHT, TICK_DT } from "./types";

export const BOT_STANCE = {
  /**
   * Fighting beyond this (m), within its gun's range, a bot crouches to shoot steadier when a crouched round still
   * reaches: long range for a game seen 13–18 m to the screen's side (a bot sees what a player's screen shows).
   */
  far: 11,
  /** Seconds a crouch-or-stand choice holds before the bot may change it (unless it must stand to fire or duck to hide). */
  hold: 0.35,
  /** Out of sight of the one it fought, it hides behind low cover from where it saw him this recently (s). */
  recall: 4,
} as const;

const STILL = { x: 0, y: 0 } as const;

/**
 * The Crouch button a bot holds this tick (0: stands), from the intent its
 * mind formed (bots.ts), which this may change: its fire held off while its
 * round cannot reach the target's chest, its feet held still while it shoots
 * far, crouched. `range` is how far it likes to fight with the gun in hand;
 * `crouches`, whether its difficulty crouches at all.
 */
export function botStance(ctx: SimContext, s: Soldier, b: BotBrain, intent: Intent, target: Soldier | null, range: number, crouches = true): number {
  const gun = wieldedDef(s).fire?.kind === "hitscan";
  // Its difficulty may never crouch (`crouches`: Easy), whatever the rule lets bots do.
  const crouch = ctx.state.rules.botsCrouch && crouches && chooseStance(ctx, s, b, intent, target && gun ? target : null, range);
  // Fire discipline: its round would only strike a low wall (the target crouched behind it, or it crouched behind one:
  // then it has just chosen to stand, and fires once its chest clears the wall).
  if (target && intent.fire && !inLineOfFire(ctx, s, target)) intent.fire = false;
  return crouch ? BUTTON.Crouch : 0;
}

/**
 * Would a round of the gun in `s`'s hands reach `t`'s chest from its own, as they stand now — no solid in between
 * (chest to chest: sim/shot-line.ts `reaches`)? Not a gun that fires rounds: yes. The bot's brain does not start a
 * burst it would hold (sim/bots.ts `combat`): it strafes, waiting for him to show.
 */
export function inLineOfFire(ctx: SimContext, s: Soldier, t: Soldier): boolean {
  return wieldedDef(s).fire?.kind !== "hitscan" || reaches(ctx.map, s.x, s.y, chestHeight(s), t.x, t.y, t.radius, chestHeight(t));
}

/** Crouch (true) or stand, the choice held BOT_STANCE.hold unless urgent. `target`: the enemy it fights with a gun. */
function chooseStance(ctx: SimContext, s: Soldier, b: BotBrain, intent: Intent, target: Soldier | null, range: number): boolean {
  b.stanceTimer = Math.max(0, b.stanceTimer - TICK_DT);
  const now = hasButton(s.buttons, BUTTON.Crouch);
  const want = target ? fightStance(ctx, s, intent, target, range) : hideStance(ctx, s, b);
  let crouch = want?.crouch ?? false;
  if (crouch !== now && b.stanceTimer > 0 && !want?.urgent) crouch = now;
  if (crouch !== now) b.stanceTimer = BOT_STANCE.hold;
  if (crouch && want?.still) intent.move = STILL;
  return crouch;
}

interface Want {
  crouch: boolean;
  /** Now, whatever the hold: standing up to fire, ducking to reload. */
  urgent: boolean;
  /** Keep its feet still (shooting far, crouched). */
  still: boolean;
}

/** Busy with what it would rather do in cover: reloading (or its magazine empty), or dressing a wound (a bandage, a medkit). */
function mending(s: Soldier): boolean {
  const item = heldItem(s);
  // (A blade that runs on nothing — a knife, claws — is never empty: one that holds only that never hides to reload.)
  const empty = item !== null && item.mag === 0 && wieldedDef(s).ammo !== undefined;
  return isReloading(s) || empty || s.busy?.what === "consume";
}

/**
 * Crouched where it stands, is it hidden from an enemy at (x, y) whose eyes are `eyeZ` up and whose round leaves from
 * `chestZ` (standing, unless it saw him crouched): out of his sight and out of his reach — the one line rule.
 */
function hidden(ctx: SimContext, s: Soldier, x: number, y: number, eyeZ: number, chestZ: number): boolean {
  const map = ctx.map;
  const low = eyeAt(1) + s.lift;
  return !soldiersSee(map, ctx.world.sightBlockers(), x, y, s.x, s.y, eyeZ, low) && !reaches(map, x, y, chestZ, s.x, s.y, s.radius, chestAt(1) + s.lift);
}

/** No enemy in sight: still mending after a fight, it stays down behind low cover from where it last saw him. */
function hideStance(ctx: SimContext, s: Soldier, b: BotBrain): Want | null {
  const seen = foeSeen(b);
  if (!seen || ageOf(seen, ctx.state.time) > BOT_STANCE.recall || !mending(s)) return null;
  const covered = hidden(ctx, s, seen.x, seen.y, EYE_HEIGHT, AIM_HEIGHT);
  return { crouch: covered, urgent: covered, still: covered };
}

/** What a bot fighting `t` wants: to crouch or stand, how urgently, and whether to hold still. */
function fightStance(ctx: SimContext, s: Soldier, intent: Intent, t: Soldier, range: number): Want {
  const map = ctx.map;
  const dist = smath.hypot(t.x - s.x, t.y - s.y);
  const chest = chestHeight(t);
  // Hiding while it mends: down behind low cover, out of his sight and reach as he would stand, and still (a strafe
  // would carry it out from behind it).
  if (mending(s)) {
    const covered = hidden(ctx, s, t.x, t.y, EYE_HEIGHT + t.lift, AIM_HEIGHT + t.lift);
    return { crouch: covered, urgent: covered, still: covered };
  }
  // Where can it hit him from, as he is now: crouched, standing?
  const low = reaches(map, s.x, s.y, chestAt(1) + s.lift, t.x, t.y, t.radius, chest);
  const high = reaches(map, s.x, s.y, AIM_HEIGHT + s.lift, t.x, t.y, t.radius, chest);
  // He is covered from both: stand and wait for him to show (strafing), fire held.
  if (!low && !high) return { crouch: false, urgent: false, still: false };
  const crouchedNow = s.crouch >= 0.5;
  const still = intent.move.x === 0 && intent.move.y === 0;
  // Shooting far, crouched for a steadier aim — only where crouched it still sees him (never blind behind a low wall).
  if (low && dist > BOT_STANCE.far && dist <= range && (still || crouchedNow) && soldiersSee(map, ctx.world.sightBlockers(), s.x, s.y, t.x, t.y, eyeAt(1) + s.lift, eyeHeight(t))) {
    return { crouch: true, urgent: false, still: true };
  }
  // Otherwise up: to fire (over its cover, at once if crouched it cannot), and between bursts (crouched behind a low
  // wall it would see nothing).
  return { crouch: false, urgent: intent.fire && !low, still: false };
}
