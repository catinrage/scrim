/**
 * Bots and the crouch (the crouch round; sim/stance.ts, sim/shot-line.ts).
 *
 * Fire discipline, always: a bot holds its fire while the one it fights is
 * covered from where its own chest is — a round would only strike the low
 * wall in between (chest to chest). Between standing soldiers that never
 * happens (a seen soldier's chest is always in reach), so it changes nothing
 * a bot did before the crouch round.
 *
 * Crouching, when `rules.botsCrouch` is on (the game's default):
 * - **to reload** behind low cover: a low solid between it, crouched, and the
 *   enemy standing up (the enemy's rounds would come down into it);
 * - **while it waits** between bursts behind that cover — it ducks, and
 *   stands up to fire over it (its crouched rounds would rise into it);
 * - **to shoot far**: fighting beyond BOT_STANCE.far within its gun's range,
 *   when a crouched round still reaches, it crouches and holds still for
 *   steadier shots (sim/stance.ts `steadiness`), bursts and pauses alike.
 * Otherwise it stands: to move, to close in, and whenever the enemy is
 * covered (no ducking then: it strafes and waits for him to show, so two
 * bots crouched behind low walls never wait each other out). Crouched, a bot
 * moves slowly and silently, as anyone does. A choice holds BOT_STANCE.hold
 * seconds (no bobbing on a cover's edge) unless it must stand to fire or duck
 * to reload.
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
import { chestAt, chestHeight } from "./stance";
import type { BotBrain, Soldier } from "./state";
import { AIM_HEIGHT, TICK_DT } from "./types";

export const BOT_STANCE = {
  /**
   * Fighting beyond this (m), within its gun's range, a bot crouches to shoot steadier when a crouched round still
   * reaches: long range for a game seen 13–18 m to the screen's side (a bot sees what a player's screen shows).
   */
  far: 11,
  /** Seconds a crouch-or-stand choice holds before the bot may change it (unless it must stand to fire or duck to reload). */
  hold: 0.35,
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
  if (target && gun && intent.fire && !reaches(ctx.map, s.x, s.y, chestHeight(s), target.x, target.y, target.radius, chestHeight(target))) intent.fire = false;
  return crouch ? BUTTON.Crouch : 0;
}

/** Crouch (true) or stand, the choice held BOT_STANCE.hold unless urgent. `target`: the enemy it fights with a gun. */
function chooseStance(ctx: SimContext, s: Soldier, b: BotBrain, intent: Intent, target: Soldier | null, range: number): boolean {
  b.stanceTimer = Math.max(0, b.stanceTimer - TICK_DT);
  const now = hasButton(s.buttons, BUTTON.Crouch);
  const want = target ? fightStance(ctx, s, intent, target, range) : null;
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

/** What a bot fighting `t` wants: to crouch or stand, how urgently, and whether to hold still. */
function fightStance(ctx: SimContext, s: Soldier, intent: Intent, t: Soldier, range: number): Want {
  const map = ctx.map;
  const dist = smath.hypot(t.x - s.x, t.y - s.y);
  const item = heldItem(s);
  const reloading = isReloading(s) || (item !== null && item.mag === 0);
  // Crouched, is it covered from the enemy standing up? And where can it hit him from, as he is now?
  const covered = !reaches(map, t.x, t.y, AIM_HEIGHT, s.x, s.y, s.radius, chestAt(1));
  const chest = chestHeight(t);
  const low = reaches(map, s.x, s.y, chestAt(1), t.x, t.y, t.radius, chest);
  const high = reaches(map, s.x, s.y, AIM_HEIGHT, t.x, t.y, t.radius, chest);
  // Reloading, or waiting between bursts, behind low cover: down, and still (a strafe would carry it out from behind it).
  if (reloading) return { crouch: covered, urgent: covered, still: covered };
  // He is covered from both: stand and wait for him to show (strafing), fire held.
  if (!low && !high) return { crouch: false, urgent: false, still: false };
  const crouchedNow = s.crouch >= 0.5;
  const still = intent.move.x === 0 && intent.move.y === 0;
  const far = low && dist > BOT_STANCE.far && dist <= range && (still || crouchedNow);
  if (far) return { crouch: true, urgent: false, still: true };
  // Shooting: stand to fire (over its cover, if it has one). Waiting: duck behind it.
  if (intent.fire) return { crouch: false, urgent: !low, still: false };
  return { crouch: covered, urgent: false, still: covered };
}

