/**
 * Input devices → one Command per sim tick. Several ticks can run in one
 * frame, or none, so presses are latched per frame and consumed by the next
 * tick: a click or a key tap is never lost between ticks.
 */
import type { Action, InputSource } from "../core/input";
import { BUTTON, DROP_GEAR_ANY, IMPULSE_BUTTONS, type BuildOrder, type Command, type PingCommand } from "../sim/command";
import { heldDef } from "../sim/items/inventory";
import { WORN_SLOTS } from "../sim/items/types";
import type { KnownSoldier } from "../sim/known";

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
  ["holster", BUTTON.Holster],
  ["detonate", BUTTON.Detonate],
  ["engine", BUTTON.Engine],
  ["handsUp", BUTTON.HandsUp],
];

/**
 * Actions → `Command.equip`, a worn slot's index (WORN_SLOTS: 0 the face — the gas mask —, 1 the eyes — night vision or
 * thermal goggles —, 2 the arm — what is used there: an hourglass). The shoulder's (3: the flashlight) has no key of
 * its own: F switches its light.
 */
export const WORN_ACTIONS: readonly (readonly [Action, number])[] = [
  ["mask", 0],
  ["nightVision", 1],
  ["armGear", 2],
];

/** The shoulder's worn slot (WORN_SLOTS: the flashlight's), which F names with the drop-gear key down. */
export const SHOULDER_SLOT = WORN_SLOTS.indexOf("shoulder");

/**
 * Actions → Command.slot, a category's index (sim/content/categories.ts: its `key`): 1–4 the primary, the sidearm,
 * the knife, the grenades; 5–7 a heavy weapon, the deployables, the consumables; 8 the bomb (Strike's: category 8 —
 * category 7 is the worn equipment, which has no key).
 */
export const SLOT_ACTIONS: readonly (readonly [Action, number])[] = [
  ["slot1", 0],
  ["slot2", 1],
  ["slot3", 2],
  ["slot4", 3],
  ["slot5", 4],
  ["slot6", 5],
  ["slot7", 6],
  ["slot8", 8],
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
export const pinOut = (s: KnownSoldier | undefined): boolean => !!s && s.alive && s.grenadeHold > 0 && heldDef(s).fire?.kind === "throw";

/**
 * What the soldier holds fires once for each press of Fire (a pistol, a bolt-action, a burst: sim/items/trigger.ts) —
 * what a player who cannot press fast holds Fire down for instead (Settings › Accessibility › Hold to fire).
 */
export function firesPerPress(s: KnownSoldier | undefined): boolean {
  if (!s || !s.alive) return false;
  const fire = heldDef(s).fire as { readonly trigger?: { readonly press: string } } | undefined;
  return fire?.trigger?.press === "press" || fire?.trigger?.press === "burst";
}

export class CommandSampler {
  private latched = 0;
  private latchedSlot = -1;
  /** One-shot requests for the next tick (foundation P3c): an item to hold, a worn slot to toggle, a seat to take (-1: none). */
  private latchedItem = -1;
  private latchedEquip = -1;
  private latchedSeat = -1;
  /** A ping for the next tick (team pings: client/pinging.ts), or null. */
  private latchedPing: PingCommand | null = null;
  /** Equipment to drop on the next tick (`Command.dropGear`: a worn slot, or DROP_GEAR_ANY; -1: none). */
  private latchedGear = -1;
  /** A worn slot's key was pressed while the drop-gear key was down: letting go of it drops nothing more. */
  private gearPicked = false;
  /** F pressed with the drop-gear key down (it dropped the lamp): held, it is no press of F's until let go of. */
  private lampDrop = false;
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
  /** Walk mode (Settings › Controls), as the crouch's: held, or each press of its key switches walking on and off. */
  private walkToggle = false;
  private walking = false;
  /**
   * Hold to fire (Settings › Accessibility): while Fire is held with a weapon that fires once a press in hand, the
   * button is pressed afresh every other tick, so the weapon fires as fast as it cycles — the sim sees presses, as
   * from quick fingers (its trigger keeps one made while the gun cycles: sim/items/trigger.ts).
   */
  holdToFire = false;
  /** Ticks Fire has been held for its presses to be made (0: not held). */
  private fireTicks = 0;
  /**
   * The plan a builder's kit holds up (Buildings: `Command.build`, client/systems/build/): sent with every command
   * while there is one — not a one-shot: Fire puts down what the command of its own tick holds up.
   */
  plan: BuildOrder | null = null;
  /** The wheel turns the plan held up, not the weapon in hand: its next and prev are not the command's. */
  planTurns = false;
  /**
   * Down, and the respawn not ready yet (client/dead-watch.ts `respawnReady`): the respawn key's press is not the
   * command's — the sim would not take it yet, and the spectator's key may share it (Space: the free camera,
   * client/systems/spectate.ts), so one press never does both.
   */
  respawnHeld = false;

  /** Latch this frame's presses (call once per rendered frame, before stepping). */
  latch(input: InputSource): void {
    if (!this.enabled) return;
    for (const [action, bit] of BUTTON_ACTIONS) if (input.pressed(action) && !this.toggled(bit) && !this.turnsPlan(bit) && !(bit === BUTTON.Respawn && this.respawnHeld) && !this.dropsLamp(input, bit)) this.latched |= bit;
    for (const [action, slot] of SLOT_ACTIONS) if (input.pressed(action)) this.latchedSlot = slot;
    this.latchGear(input);
    if (this.crouchToggle && input.pressed("crouch")) this.crouched = !this.crouched;
    if (this.walkToggle && input.pressed("walk")) this.walking = !this.walking;
  }

  /**
   * The worn slots' keys, and the drop-gear key: a worn key pressed alone toggles its slot (`Command.equip`); pressed
   * while the drop-gear key is down, it drops that slot's piece instead — and F so drops the flashlight off the
   * shoulder (its light is F's alone, never its slot's); the drop-gear key let go of with no worn key pressed
   * meanwhile drops the first piece carried (`Command.dropGear`).
   */
  private latchGear(input: InputSource): void {
    if (input.pressed("dropGear")) this.gearPicked = false;
    const gear = input.isDown("dropGear");
    for (const [action, slot] of WORN_ACTIONS) {
      if (!input.pressed(action)) continue;
      if (gear) {
        this.latchedGear = slot;
        this.gearPicked = true;
      } else this.latchedEquip = slot;
    }
    if (gear && input.pressed("flashlight")) {
      this.latchedGear = SHOULDER_SLOT;
      this.gearPicked = true;
      this.lampDrop = true;
    }
    if (!input.isDown("flashlight")) this.lampDrop = false;
    if (input.released("dropGear")) {
      if (!this.gearPicked) this.latchedGear = DROP_GEAR_ANY;
      this.gearPicked = false;
    }
  }

  /** F pressed while the drop-gear key is down drops the lamp (latchGear): it does not switch its light too. */
  private dropsLamp(input: InputSource, bit: number): boolean {
    return bit === BUTTON.Flashlight && input.isDown("dropGear");
  }

  /** How the walk key works: held (false), or pressed on and off; a change of mode starts from not walking. */
  setWalkToggle(on: boolean): void {
    if (on === this.walkToggle) return;
    this.walkToggle = on;
    this.walking = false;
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

  /** Stand up in toggle mode (the soldier died, or the mode changed): the next crouch press goes down again — and a toggled walk is off. */
  standUp(): void {
    this.crouched = false;
    this.walking = false;
  }

  /** Next and prev turn the plan held up, while one is (`planTurns`). */
  private turnsPlan(bit: number): boolean {
    return this.planTurns && (bit === BUTTON.Next || bit === BUTTON.Prev);
  }

  /** The Crouch and Walk bits come from their toggles, not their keys, in toggle mode. */
  private toggled(bit: number): boolean {
    return (bit === BUTTON.Crouch && this.crouchToggle) || (bit === BUTTON.Walk && this.walkToggle);
  }

  /** The toggles' bits: Crouch while crouched, Walk while walking (0 in hold mode). */
  private crouchBit(): number {
    return (this.crouchToggle && this.crouched ? BUTTON.Crouch : 0) | (this.walkToggle && this.walking ? BUTTON.Walk : 0);
  }

  /**
   * The command for one tick; the first tick after a latch consumes it. `pinned`: the soldier's pin is out (`pinOut`);
   * `perPress`: what it holds fires once a press (`firesPerPress`: with hold to fire on, Fire held is pressed afresh).
   */
  next(input: InputSource, aim: Aim, pinned = false, perPress = false): Command {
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
    // F that dropped the lamp (with the drop-gear key) switches nothing, for as long as it is held.
    if (this.lampDrop) buttons &= ~BUTTON.Flashlight;
    if (this.holdPin) {
      // The player's own Fire (held, or a click this frame) takes the pin back; until then it stays held.
      if ((buttons & BUTTON.Fire) !== 0) this.holdPin = false;
      else buttons |= BUTTON.Fire;
    }
    // Hold to fire: every other tick the held button is up, so the next tick's is a fresh press (a click made this
    // very frame is never taken away).
    if (this.holdToFire && perPress && input.isDown("fire")) {
      if (this.fireTicks++ % 2 === 1 && (this.latched & BUTTON.Fire) === 0) buttons &= ~BUTTON.Fire;
    } else this.fireTicks = 0;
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
      ...(this.latchedGear >= 0 ? { dropGear: this.latchedGear } : {}),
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
    this.latchedGear = -1;
  }
}

/** The command's vertical aim: the aim's height when it has one (else none: chest to chest). */
const aimZ = (aim: Aim): { aimZ?: number } => (aim.z !== undefined ? { aimZ: aim.z } : {});
