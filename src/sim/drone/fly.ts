/**
 * The "fly" control (docs/design/foundation.md §3.8; sim/seats/control.ts `stepSeated` hands a drone's pilot here):
 * the pilot's command, read as the drone's — written into the drone's input fields, which its own step integrates in
 * the control phase (sim/drone/flight.ts):
 *
 * - the movement keys are its stick (world axes, like a soldier's legs);
 * - where the pilot points is where it faces (its nose, its lights);
 * - the wheel moves the height it holds a step (up: higher);
 * - Fire's press lets a grenade go (sim/drone/drop.ts);
 * - the eyes' key (N: `Command.equip`, the eyes' slot) cycles its camera: off → night vision (`nv`) → thermal
 *   (`thermal`) → off (the view's, client/systems/drone-view.ts; the soldier's own goggles stay as they are). It starts
 *   off, and goes off when its pilot lets go (sim/drone/flight.ts);
 * - the kit's key (6), like E (the seat's own rule), hands control back to the soldier: the drone flies home.
 */
import * as smath from "../../core/smath";
import { BUTTON, hasButton, pressedNow, type Command } from "../command";
import { DRONES } from "../content";
import type { SimContext } from "../context";
import { categoryIndex } from "../items/inventory";
import { WORN_SLOTS } from "../items/types";
import { leaveSeat } from "../seats/seats";
import type { CrewedEntity } from "../seats/types";
import type { Soldier } from "../state";
import { KIT } from "./drone";
import { nextFeedMode, setFeedMode } from "./feed";
import type { DroneEntity } from "./types";

/** Nearer than this to the drone (m), the aim point says nothing of where it should face. */
const FACE_MIN = 0.6;
/** The worn slot whose key (N: the eyes' goggles) cycles the feed's camera. */
const EYES = WORN_SLOTS.indexOf("eyes");

/** Nobody at the sticks of `e` though its pilot holds the controller (play frozen: sim/seats/control.ts `releaseSeat`): it hovers, its clamp shut. */
export function releaseFly(e: DroneEntity): void {
  e.stickX = 0;
  e.stickY = 0;
  e.drop = false;
}

/** One tick of a drone's pilot, seated (false: it let go this tick — the kit's key). */
export function flyControl(ctx: SimContext, s: Soldier, entity: CrewedEntity, cmd: Command, prev: number): boolean {
  const e = entity as DroneEntity;
  if (cmd.slot >= 0 && cmd.slot === categoryIndex(KIT)) {
    leaveSeat(ctx, s, "left");
    return false;
  }
  const def = DRONES.get(e.def);
  e.stickX = cmd.moveX;
  e.stickY = cmd.moveY;
  // The aim point (the command's, from the pilot's body): the drone turns to face it.
  const px = s.x + smath.cos(cmd.aimAngle) * cmd.aimDist;
  const py = s.y + smath.sin(cmd.aimAngle) * cmd.aimDist;
  if (smath.hypot(px - e.x, py - e.y) > FACE_MIN) e.face = smath.atan2(py - e.y, px - e.x);
  // The wheel: up (Prev) climbs a step, down (Next) sinks one.
  if (hasButton(cmd.buttons, BUTTON.Prev)) e.alt = Math.min(def.maxAlt, e.alt + def.altStep);
  if (hasButton(cmd.buttons, BUTTON.Next)) e.alt = Math.max(def.minAlt, e.alt - def.altStep);
  if (pressedNow(cmd.buttons, prev, BUTTON.Fire)) e.drop = true;
  if (cmd.equip === EYES) setFeedMode(e, nextFeedMode(e));
  return true;
}
