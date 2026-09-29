/**
 * Player commands: the ONLY input to the simulation. One per soldier per tick.
 * Buttons are the held state for that tick; the sim derives edges by comparing
 * with the soldier's previous buttons (`Soldier.buttons`) — except the
 * IMPULSE_BUTTONS, which the sim obeys whenever they are set. One-shot inputs
 * (wheel, number keys) are latched by the client until a tick consumes them.
 */
import { CATEGORIES } from "./content";

/** Button bits. APPEND-ONLY (bits are part of the network format later). */
export const BUTTON = {
  /** Fire / throw the held grenade (hold to see the arc, release to throw). */
  Fire: 1 << 0,
  /** Alternate: sniper scope, knife heavy stab (nothing with a grenade in hand). */
  Alt: 1 << 1,
  Reload: 1 << 2,
  /** Pick up a weapon from the floor or a rack. */
  Use: 1 << 3,
  /** Walk: slower, silent, more accurate. */
  Walk: 1 << 4,
  Flashlight: 1 << 5,
  /** Next weapon (wheel down). */
  Next: 1 << 6,
  /** Previous weapon (wheel up). */
  Prev: 1 << 7,
  /** Last-used weapon (Q). */
  Last: 1 << 8,
  /** Respawn now (sandbox: Space). */
  Respawn: 1 << 9,
  /** Drop the held weapon. */
  Drop: 1 << 10,
  // appended (the crouch round, sim/stance.ts)
  /** Crouch while held: lower (eye, chest, body), slower, silent, steadier. The client turns a toggle into a hold. */
  Crouch: 1 << 11,
} as const;
export type ButtonName = keyof typeof BUTTON;

/**
 * One-shot buttons: the client sets them on exactly one tick per press and
 * never while a key is merely held, so the sim acts on every tick they are set
 * (use `hasButton`, not `pressedNow`) — two wheel notches on consecutive ticks
 * are two weapon switches, not one held button.
 */
export const IMPULSE_BUTTONS = BUTTON.Next | BUTTON.Prev | BUTTON.Last;

export interface Command {
  /** Desired movement in world axes, length <= 1 (x right, y down). */
  moveX: number;
  moveY: number;
  /** Aim direction (radians, atan2 in world axes). */
  aimAngle: number;
  /** Distance from the soldier to the aim point (m): where a grenade is thrown to (sim/projectiles/throw.ts), the scope push. */
  aimDist: number;
  /** BUTTON bitmask held this tick. */
  buttons: number;
  /**
   * The category jumped to this tick (its index: keys 1–4 the primary, the
   * sidearm, the knife and the grenades as ever, 5–7 heavy, deployables,
   * consumables — sim/content/categories.ts), or -1. A belt's key again
   * while it is held moves to its next kind (HE → flash → smoke).
   * (Foundation P3b widened it from today's four slots.)
   */
  slot: number;
}

export function idleCommand(aimAngle = 0): Command {
  return { moveX: 0, moveY: 0, aimAngle, aimDist: 4, buttons: 0, slot: -1 };
}

export const hasButton = (buttons: number, b: number): boolean => (buttons & b) !== 0;

/** True on the tick a button goes down. */
export const pressedNow = (cur: number, prev: number, b: number): boolean => (cur & b) !== 0 && (prev & b) === 0;

/** True on the tick a button goes up. */
export const releasedNow = (cur: number, prev: number, b: number): boolean => (cur & b) === 0 && (prev & b) !== 0;

/** Clamp a command to valid ranges (the sim never trusts its input). */
export function sanitizeCommand(c: Command): Command {
  let mx = Number.isFinite(c.moveX) ? c.moveX : 0;
  let my = Number.isFinite(c.moveY) ? c.moveY : 0;
  const len = Math.hypot(mx, my);
  if (len > 1) {
    mx /= len;
    my /= len;
  }
  // A category there is (sim/items/switching.ts ignores the worn one), or none.
  const slot = Number.isInteger(c.slot) && c.slot >= 0 && c.slot < CATEGORIES.all.length ? c.slot : -1;
  return {
    moveX: mx,
    moveY: my,
    aimAngle: Number.isFinite(c.aimAngle) ? c.aimAngle : 0,
    aimDist: Number.isFinite(c.aimDist) ? Math.max(0, Math.min(64, c.aimDist)) : 4,
    buttons: (c.buttons | 0) & 0xffff,
    slot,
  };
}
