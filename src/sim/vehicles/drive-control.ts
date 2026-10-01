/**
 * The "drive" seat control (sim/seats/control.ts; docs/tracks/vehicles.md "Driving"): a driver's command drives its
 * vehicle's input instead of its legs — the stick's up and down is the throttle (W forward, S brake then reverse), its
 * left and right the steering (A, D), Space the handbrake (the Respawn bit, which only the dead read otherwise), H
 * the horn. The vehicle moves on them in the control phase (sim/vehicles/vehicle.ts). The driver faces along the hull.
 */
import { BUTTON, hasButton, type Command } from "../command";
import type { CrewedEntity, SeatDef } from "../seats/types";
import type { Soldier } from "../state";
import type { VehicleEntity } from "./types";

const clamp1 = (v: number): number => (v < -1 ? -1 : v > 1 ? 1 : v);

/** Nobody at the wheel of `v` (its seat empty, or play frozen: sim/seats/control.ts `releaseSeat`): it asks for nothing, its handbrake on. */
export function releaseDrive(v: VehicleEntity): void {
  v.throttle = 0;
  v.steerIn = 0;
  v.handbrake = true;
  v.horn = false;
}

/** Driver `s` at seat `_seat` of `e` asks for what its command says. */
export function driveControl(e: CrewedEntity, s: Soldier, _seat: SeatDef, cmd: Command): void {
  const v = e as VehicleEntity;
  v.throttle = clamp1(-cmd.moveY);
  v.steerIn = clamp1(cmd.moveX);
  v.handbrake = hasButton(cmd.buttons, BUTTON.Respawn);
  v.horn = hasButton(cmd.buttons, BUTTON.Horn);
  s.aim = v.angle;
}
