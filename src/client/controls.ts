/**
 * Input devices → one Command per sim tick. Several ticks can run in one
 * frame, or none, so presses are latched per frame and consumed by the next
 * tick: a click or a key tap is never lost between ticks.
 */
import type { Action, InputSource } from "../core/input";
import { BUTTON, IMPULSE_BUTTONS, type Command } from "../sim/command";
import type { Soldier } from "../sim/state";
import type { Slot } from "../sim/types";

/** Actions → Command button bits (every BUTTON bit has one). */
export const BUTTON_ACTIONS: readonly (readonly [Action, number])[] = [
  ["fire", BUTTON.Fire],
  ["alt", BUTTON.Alt],
  ["reload", BUTTON.Reload],
  ["use", BUTTON.Use],
  ["drop", BUTTON.Drop],
  ["walk", BUTTON.Walk],
  ["flashlight", BUTTON.Flashlight],
  ["next", BUTTON.Next],
  ["prev", BUTTON.Prev],
  ["last", BUTTON.Last],
  ["respawn", BUTTON.Respawn],
];

/** Actions → Command.slot (keys 1–4). */
export const SLOT_ACTIONS: readonly (readonly [Action, Slot])[] = [
  ["slot1", 0],
  ["slot2", 1],
  ["slot3", 2],
  ["slot4", 3],
];

export interface Aim {
  angle: number;
  dist: number;
}

/** The soldier holds a grenade with its pin pulled (letting go of Fire would throw it). */
export const pinOut = (s: Soldier | undefined): boolean => !!s && s.alive && s.activeSlot === 3 && s.grenadeHold > 0;

export class CommandSampler {
  private latched = 0;
  private latchedSlot: Slot | -1 = -1;
  /**
   * A menu took the controls while a pin was out: Fire stays held for it (a
   * menu never throws a grenade) until the player presses Fire again in play,
   * when the real button takes over (letting go throws). Switching weapons puts
   * the pin back, as the sim does for any switch.
   */
  private holdPin = false;
  /** When false (menus, panel), commands are idle except for the aim (and a pulled pin, held). */
  enabled = true;

  /** Latch this frame's presses (call once per rendered frame, before stepping). */
  latch(input: InputSource): void {
    if (!this.enabled) return;
    for (const [action, bit] of BUTTON_ACTIONS) if (input.pressed(action)) this.latched |= bit;
    for (const [action, slot] of SLOT_ACTIONS) if (input.pressed(action)) this.latchedSlot = slot;
  }

  /** The command for one tick; the first tick after a latch consumes it. `pinned`: the soldier's pin is out (`pinOut`). */
  next(input: InputSource, aim: Aim, pinned = false): Command {
    if (!pinned) this.holdPin = false;
    if (!this.enabled) {
      this.latched = 0;
      this.latchedSlot = -1;
      if (pinned) this.holdPin = true;
      return { moveX: 0, moveY: 0, aimAngle: aim.angle, aimDist: aim.dist, buttons: pinned ? BUTTON.Fire : 0, slot: -1 };
    }
    let buttons = this.latched;
    // Held state for ordinary buttons; impulses only ever come from a latched press.
    for (const [action, bit] of BUTTON_ACTIONS) if ((bit & IMPULSE_BUTTONS) === 0 && input.isDown(action)) buttons |= bit;
    if (this.holdPin) {
      // The player's own Fire (held, or a click this frame) takes the pin back; until then it stays held.
      if ((buttons & BUTTON.Fire) !== 0) this.holdPin = false;
      else buttons |= BUTTON.Fire;
    }
    const move = input.moveVector();
    const cmd: Command = {
      moveX: move.x,
      moveY: move.y,
      aimAngle: aim.angle,
      aimDist: aim.dist,
      buttons,
      slot: this.latchedSlot,
    };
    this.latched = 0;
    this.latchedSlot = -1;
    return cmd;
  }
}
