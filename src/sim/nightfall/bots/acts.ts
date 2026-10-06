/**
 * What a night's bots do with their hands and feet, as a player does it — through the command, never by writing the
 * state: walk somewhere, stand watching a way, strike a flare and throw it, hold E at a switch through its channel,
 * lunge with claws. Each is an `Intent` the soldier brain makes a command of (sim/bots.ts).
 */
import { angleDiff, type Vec2 } from "../../../core/math";
import * as smath from "../../../core/smath";
import { hintsOf, strikeReach } from "../../bot-arms";
import type { BotBrain } from "../../bot-brain";
import { navigate, walkClear } from "../../bot-nav";
import type { Intent } from "../../bots";
import { BUTTON, hasButton } from "../../command";
import type { SimContext } from "../../context";
import { held, wieldedDef } from "../../items/inventory";
import { guarded } from "../../spawn-guard";
import type { Soldier } from "../../state";
import { HOLD, interactable } from "../../world/interact";
import type { Entity } from "../../world/entity";

const ZERO: Vec2 = { x: 0, y: 0 };

/** A press: the button down this tick only if it was up last tick. */
export const edge = (s: Readonly<Soldier>, bit: number): number => (hasButton(s.buttons, bit) ? 0 : bit);

/** Standing still, aimed at `aim`, pressing `buttons`; `item` held (-1: the weapon its brain chooses). */
export const still = (aim: number, buttons = 0, item = -1): Intent => ({ move: ZERO, aim, aimDist: 4, fire: false, exact: aim, tolerance: 0, buttons, ...(item >= 0 ? { item } : {}) });

/** On its way to (x, y): where it walks, looking where it goes (or at `look`, when given). */
export interface Going {
  readonly intent: Intent;
  readonly arrived: boolean;
  readonly failed: boolean;
}

export function goTo(ctx: SimContext, s: Soldier, b: BotBrain, x: number, y: number, look?: number): Going {
  const nav = navigate(ctx, s, b, x, y);
  if (nav.arrived || nav.failed) return { intent: still(look ?? s.aim), arrived: nav.arrived, failed: nav.failed };
  const aim = look ?? smath.atan2(nav.my, nav.mx);
  return { intent: { move: { x: nav.mx, y: nav.my }, aim, aimDist: 4, fire: false, exact: s.aim, tolerance: 0, buttons: 0 }, arrived: false, failed: false };
}

/** Moving along (mx, my) — a unit or nothing —, aimed at `aim`. */
export const moving = (mx: number, my: number, aim: number): Intent => ({ move: { x: mx, y: my }, aim, aimDist: 4, fire: false, exact: aim, tolerance: 0, buttons: 0 });

/**
 * E at thing `e`, standing by it: held on while a channel of its own runs; else a press once it stands (a held E stops
 * short at a walk: sim/world/interact.ts HOLD) and the thing is what E would act on. 0: nothing to press yet.
 */
export function useAt(ctx: SimContext, s: Soldier, e: Readonly<Entity>): number {
  if (s.busy !== null) return BUTTON.Use;
  if (interactable(ctx, s) !== e) return 0;
  return !hasButton(s.buttons, BUTTON.Use) && smath.hypot(s.vx, s.vy) <= HOLD.speed ? BUTTON.Use : 0;
}

/**
 * Straight in at `t` with claws (a lunge): moving at it until within its reach, aimed at it, the trigger down once it
 * faces it within reach — never at one still under spawn protection. The floor must be clear between them (else null:
 * the soldier brain's fight goes round).
 */
export function lunge(ctx: SimContext, s: Soldier, t: Readonly<Soldier>): Intent | null {
  const dx = t.x - s.x;
  const dy = t.y - s.y;
  const dist = Math.max(1e-6, smath.hypot(dx, dy));
  if (!walkClear(ctx.map, s.x, s.y, t.x, t.y)) return null;
  const at = smath.atan2(dy, dx);
  const def = wieldedDef(s);
  const reach = strikeReach(def, hintsOf(def));
  const close = dist <= reach * 0.7;
  const facing = Math.abs(angleDiff(s.aim, at)) <= 0.5;
  const fire = ctx.state.rules.botsFire && dist <= reach && facing && s.drawTimer <= 0 && !guarded(t);
  return { move: close ? ZERO : { x: dx / dist, y: dy / dist }, aim: at, aimDist: dist, fire, exact: at, tolerance: Math.PI, buttons: 0 };
}

/** The item `s` holds is `uid`. */
export const holding = (s: Readonly<Soldier>, uid: number): boolean => held(s)?.uid === uid;
