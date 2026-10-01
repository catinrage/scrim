/**
 * Pinging with the hands (Dota 2's): a click of the middle button — or Alt + left click, or the d-pad's left — pings
 * at once where the pointer is (the plain ping, which the sim makes "Enemy spotted" on an enemy and "Item here" on a
 * weapon or a vehicle: sim/pings.ts). Held a moment, the ping wheel opens there instead; Z held opens it at once. Let
 * go over an option to send it — "Enemy here", "Go here", "Defend here", "Need help", "Danger", clockwise from the top
 * —, or in the middle for the plain ping. The spot is where the wheel opened, whatever the pointer does after.
 *
 * Pure: the input's actions, the frame's real seconds and the pointer in, a pick out (tests drive it with a fake
 * input). client/systems/pings.ts turns a pick into the command's ping.
 */
import type { InputSource } from "../core/input";

/** Seconds the ping button is held before the wheel opens (a shorter press is a quick ping). */
export const PING_HOLD = 0.2;
/** Within this many CSS px of the wheel's middle, letting go sends the plain ping. */
export const WHEEL_DEAD = 26;
/** The wheel's options, clockwise from the top (their kinds: PINGS). */
export const WHEEL = ["enemy", "go", "defend", "help", "danger"] as const;
/** The plain ping (a quick ping, the wheel's middle). */
export const PLAIN_PING = "spot";

/** A ping the hands made: its kind, and the screen point it was made at (CSS px; `pointer` false: at the aim, a gamepad's). */
export interface PingPick {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly pointer: boolean;
}

/** The option under a pointer `dx`, `dy` px from the wheel's middle (screen y down): the plain ping inside WHEEL_DEAD. */
export function wheelChoice(dx: number, dy: number): string {
  if (Math.hypot(dx, dy) < WHEEL_DEAD) return PLAIN_PING;
  const n = WHEEL.length;
  // 0 at the top, turning clockwise.
  const turn = Math.atan2(dy, dx) + Math.PI / 2;
  const i = Math.round(turn / ((2 * Math.PI) / n));
  return WHEEL[((i % n) + n) % n]!;
}

/** The angle (rad, screen axes: 0 east, clockwise) an option of the wheel stands at. */
export const wheelAngle = (index: number): number => -Math.PI / 2 + (index * 2 * Math.PI) / WHEEL.length;

export class PingControl {
  /** The wheel while it is open: its middle (CSS px), where the ping goes. */
  wheel: { x: number; y: number } | null = null;
  /** The option under the pointer while the wheel is open. */
  choice: string = PLAIN_PING;
  /** Seconds the ping button has been held (-1: it is up), and where it went down. */
  private held = -1;
  private atX = 0;
  private atY = 0;
  private atPointer = true;
  /** The wheel was opened by Z (it closes when Z comes up), not by holding the ping button. */
  private byKey = false;
  /** Debug (the shot harness): a wheel held open as shown, whatever the input says. */
  private pinned = false;

  /** One frame: the input's presses, `dt` real seconds; `live` false (a menu holds the controls) drops everything. */
  update(input: InputSource, dt: number, live: boolean): PingPick | null {
    if (this.pinned) return null;
    if (!live) {
      this.cancel();
      return null;
    }
    const mx = input.mouseX;
    const my = input.mouseY;
    if (!this.wheel && this.held < 0) {
      if (input.pressed("pingWheel") && input.mouseInside) {
        this.open(mx, my, true);
      } else if (input.pressed("ping")) {
        this.held = 0;
        this.atX = mx;
        this.atY = my;
        this.atPointer = input.mouseInside;
      }
    }
    if (this.held >= 0 && !this.wheel) {
      if (!input.isDown("ping")) {
        this.held = -1;
        return { kind: PLAIN_PING, x: this.atX, y: this.atY, pointer: this.atPointer };
      }
      this.held += dt;
      // A gamepad has no pointer to choose with: its held ping stays the plain one, sent as it comes up.
      if (this.held >= PING_HOLD && this.atPointer) this.open(this.atX, this.atY, false);
    }
    const w = this.wheel;
    if (!w) return null;
    this.choice = wheelChoice(mx - w.x, my - w.y);
    const down = this.byKey ? input.isDown("pingWheel") : input.isDown("ping");
    if (down) return null;
    const pick: PingPick = { kind: this.choice, x: w.x, y: w.y, pointer: true };
    this.cancel();
    return pick;
  }

  /** Close the wheel and forget a press, sending nothing. */
  cancel(): void {
    this.wheel = null;
    this.held = -1;
    this.choice = PLAIN_PING;
    this.byKey = false;
  }

  /** Debug: show the wheel open at (x, y) with `choice` under the pointer until `unpin` (null: close it). */
  pin(x: number, y: number, choice: string): void {
    this.open(x, y, true);
    this.choice = choice;
    this.pinned = true;
  }

  unpin(): void {
    this.pinned = false;
    this.cancel();
  }

  private open(x: number, y: number, byKey: boolean): void {
    this.wheel = { x, y };
    this.byKey = byKey;
    this.held = -1;
    this.choice = PLAIN_PING;
  }
}
