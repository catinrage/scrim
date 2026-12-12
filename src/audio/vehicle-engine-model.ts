/** Presentation-only combustion timing and drivetrain smoothing. See docs/research/vehicle-engine-audio.md. */
import type { VehicleEngineVoice } from "../client/looks/vehicles/looks";

export interface EngineInput { speed: number; throttle: number; top: number }
const clamp = (n: number): number => Math.max(0, Math.min(1, n));

/** Reverse while rolling forward (or vice versa) is braking until the car stops. */
function demand(s: EngineInput): number {
  return s.speed * s.throttle < -0.3 ? 0 : clamp(Math.abs(s.throttle));
}

/** The clutch slips near idle, then RPM follows the current gear's ratio.
 * In higher gears the same road speed still drives the crank on overrun. */
export function gearRevs(v: VehicleEngineVoice, s: EngineInput, gear: number): number {
  const speed = Math.abs(s.speed);
  const pedal = demand(s);
  const hi = v.shifts[gear] ?? Math.max(1, s.top);
  const ratio = clamp(speed / hi);
  const coupled = gear === 0 ? ratio : Math.max(0, (v.redline * ratio - v.idle) / (v.redline - v.idle));
  const slip = gear === 0 ? pedal * (v.shifts.length ? 0.19 : 0.24) * (1 - ratio) ** 3 : 0;
  return clamp(coupled * (gear < v.shifts.length ? 0.86 : 0.96) + slip + 0.032 * pedal);
}

/** Kept for callers that need the steady target, without an audio loop's state. */
export function revs(v: VehicleEngineVoice, speed: number, throttle: number, top: number): number {
  let gear = 0;
  while (gear < v.shifts.length && Math.abs(speed) >= v.shifts[gear]!) gear++;
  return gearRevs(v, { speed, throttle, top }, gear);
}

/** No gameplay state: hysteresis stops threshold chatter; RPM has inertia and a gear change unloads combustion. */
export class EngineDrive {
  gear = 0;
  rev = 0;
  load = 0;
  shifting = 0;
  step(v: VehicleEngineVoice, s: EngineInput, dt: number): void {
    const elapsed = Math.max(0, Math.min(0.1, dt));
    const speed = Math.abs(s.speed);
    const before = this.gear;
    if (this.gear < v.shifts.length && speed > v.shifts[this.gear]! * 1.03) this.gear++;
    else if (this.gear > 0 && speed < v.shifts[this.gear - 1]! * 0.83) this.gear--;
    if (before !== this.gear) this.shifting = 0.16;
    else this.shifting = Math.max(0, this.shifting - elapsed);
    const target = gearRevs(v, s, this.gear);
    const response = this.shifting > 0 ? 0.08 : target > this.rev ? 0.16 : 0.24;
    this.rev += (target - this.rev) * (1 - Math.exp(-elapsed / response));
    const load = demand(s) * (this.shifting > 0 ? 0.08 : 1);
    this.load += (load - this.load) * (1 - Math.exp(-elapsed / 0.08));
  }
}
