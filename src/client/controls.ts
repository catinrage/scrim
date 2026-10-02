/**
 * Input devices → one Command per sim tick. Several ticks can run in one
 * frame, or none, so presses are latched per frame and consumed by the next
 * tick: a click or a key tap is never lost between ticks.
 */
import type { Action, InputSource } from "../core/input";
import { BUTTON, IMPULSE_BUTTONS, type BuildOrder, type Command, type PingCommand } from "../sim/command";
import { heldDef } from "../sim/items/inventory";
import type { Soldier } from "../sim/state";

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
  ["crouch", BUTTON.Crouch],
  ["gadget", BUTTON.Gadget],
  ["horn", BUTTON.Horn],
];

/**
 * Actions → `Command.equip`, a worn slot's index (WORN_SLOTS: 0 the face — the gas mask —, 1 the eyes — night vision or
 * thermal goggles —, 2 the arm — what is used there: an hourglass).
 */
export const WORN_ACTIONS: readonly (readonly [Action, number])[] = [
  ["mask", 0],
  ["nightVision", 1],
  ["armGear", 2],
];

/**
 * Actions → Command.slot, a category's index (sim/content/categories.ts: its `key`): 1–4 the primary, the sidearm,
 * the knife, the grenades; 5–7 a heavy weapon, the deployables, the consumables.
 */
export const SLOT_ACTIONS: readonly (readonly [Action, number])[] = [
  ["slot1", 0],
  ["slot2", 1],
  ["slot3", 2],
  ["slot4", 3],
  ["slot5", 4],
  ["slot6", 5],
  ["slot7", 6],
];

export interface Aim {
  angle: number;
  dist: number;
  /**
   * Height of the aim point (m: `Command.aimZ`), given only where the cursor is on something to aim up or down at
   * (a drone overhead, later). Absent: chest to chest, the sim's own vertical aim — what a gun wants.
   */
  z?: number;
}

/** The soldier holds a grenade with its pin pulled (letting go of Fire would throw it): a throw in hand, pinned. */
export const pinOut = (s: Soldier | undefined): boolean => !!s && s.alive && s.grenadeHold > 0 && heldDef(s).fire?.kind === "throw";

export class CommandSampler {
  private latched = 0;
  private latchedSlot = -1;
  /** One-shot requests for the next tick (foundation P3c): an item to hold, a worn slot to toggle, a seat to take (-1: none). */
  private latchedItem = -1;
  private latchedEquip = -1;
  private latchedSeat = -1;
  /** A ping for the next tick (team pings: client/pinging.ts), or null. */
  private latchedPing: PingCommand | null = null;
  /**
   * A menu took the controls while a pin was out: Fire stays held for it (a
   * menu never throws a grenade) until the player presses Fire again in play,
   * when the real button takes over (letting go throws). Switching weapons puts
   * the pin back, as the sim does for any switch.
   */
  private holdPin = false;
  /** When false (menus, panel), commands are idle except for the aim (and a pulled pin, held; and a toggled crouch). */
  enabled = true;
  /**
   * Crouch mode (Settings › Crouch): false, the soldier crouches while the key is held; true, each press toggles it
   * (`crouched`). Either way the sim sees a held BUTTON.Crouch.
   */
  crouchToggle = false;
  /** Toggle mode: crouched now (a press flips it; a death stands the soldier up, `standUp`). */
  crouched = false;
  /**
   * The plan a builder's kit holds up (Buildings: `Command.build`, client/systems/build/): sent with every command
   * while there is one — not a one-shot: Fire puts down what the command of its own tick holds up.
   */
  plan: BuildOrder | null = null;
  /** The wheel turns the plan held up, not the weapon in hand: its next and prev are not the command's. */
  planTurns = false;

  /** Latch this frame's presses (call once per rendered frame, before stepping). */
  latch(input: InputSource): void {
    if (!this.enabled) return;
    for (const [action, bit] of BUTTON_ACTIONS) if (input.pressed(action) && !this.toggled(bit) && !this.turnsPlan(bit)) this.latched |= bit;
    for (const [action, slot] of SLOT_ACTIONS) if (input.pressed(action)) this.latchedSlot = slot;
    for (const [action, slot] of WORN_ACTIONS) if (input.pressed(action)) this.latchedEquip = slot;
    if (this.crouchToggle && input.pressed("crouch")) this.crouched = !this.crouched;
  }

  /** Hold item `uid` on the next tick (`Command.item`: a loadout wheel, later). */
  holdItem(uid: number): void {
    if (this.enabled) this.latchedItem = uid;
  }

  /** Toggle the equipment worn in slot `slot` on the next tick (`Command.equip`, WORN_SLOTS: 0 face, 1 eyes, 2 arm). */
  toggleWorn(slot: number): void {
    if (this.enabled) this.latchedEquip = slot;
  }

  /** Move to seat `index` on the next tick (`Command.seat`: vehicles and emplacements, phases 7–8). */
  takeSeat(index: number): void {
    if (this.enabled) this.latchedSeat = index;
  }

  /** Ping on the next tick (`Command.ping`: the ping wheel, client/systems/pings.ts); a later one this frame replaces it. */
  ping(p: PingCommand): void {
    if (this.enabled) this.latchedPing = p;
  }

  /** Stand up in toggle mode (the soldier died, or the mode changed): the next crouch press goes down again. */
  standUp(): void {
    this.crouched = false;
  }

  /** Next and prev turn the plan held up, while one is (`planTurns`). */
  private turnsPlan(bit: number): boolean {
    return this.planTurns && (bit === BUTTON.Next || bit === BUTTON.Prev);
  }

  /** The Crouch bit comes from the toggle, not the key, in toggle mode. */
  private toggled(bit: number): boolean {
    return bit === BUTTON.Crouch && this.crouchToggle;
  }

  /** The toggle's Crouch bit (0 in hold mode, or standing). */
  private crouchBit(): number {
    return this.crouchToggle && this.crouched ? BUTTON.Crouch : 0;
  }

  /** The command for one tick; the first tick after a latch consumes it. `pinned`: the soldier's pin is out (`pinOut`). */
  next(input: InputSource, aim: Aim, pinned = false): Command {
    if (!pinned) this.holdPin = false;
    if (!this.enabled) {
      this.clearLatches();
      if (pinned) this.holdPin = true;
      // A menu never throws a grenade, nor stands a toggled crouch up.
      return { moveX: 0, moveY: 0, aimAngle: aim.angle, aimDist: aim.dist, buttons: (pinned ? BUTTON.Fire : 0) | this.crouchBit(), slot: -1, ...aimZ(aim) };
    }
    let buttons = this.latched | this.crouchBit();
    // Held state for ordinary buttons; impulses only ever come from a latched press.
    for (const [action, bit] of BUTTON_ACTIONS) if ((bit & IMPULSE_BUTTONS) === 0 && !this.toggled(bit) && input.isDown(action)) buttons |= bit;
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
      ...aimZ(aim),
      item: this.latchedItem,
      equip: this.latchedEquip,
      seat: this.latchedSeat,
      ...(this.latchedPing ? { ping: this.latchedPing } : {}),
      ...(this.plan ? { build: this.plan } : {}),
    };
    this.clearLatches();
    return cmd;
  }

  private clearLatches(): void {
    this.latched = 0;
    this.latchedSlot = -1;
    this.latchedItem = -1;
    this.latchedEquip = -1;
    this.latchedSeat = -1;
    this.latchedPing = null;
  }
}

/** The command's vertical aim: the aim's height when it has one (else none: chest to chest). */
const aimZ = (aim: Aim): { aimZ?: number } => (aim.z !== undefined ? { aimZ: aim.z } : {});
