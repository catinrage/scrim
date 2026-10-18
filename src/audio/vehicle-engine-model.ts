/** Presentation-only combustion timing and drivetrain smoothing. See docs/research/vehicle-engine-audio.md. */
import type { VehicleEngineVoice } from "../client/looks/vehicles/looks";

export interface EngineInput { speed: number; throttle: number; top: number }
const clamp = (n: number): number => Math.max(0, Math.min(1, n));

/** A gear's normalized target RPM; throttle adds unloaded revs without making road speed control loudness. */
export function gearRevs(v: VehicleEngineVoice, s: EngineInput, gear: number): number {
  const speed = Math.abs(s.speed);
  const lo = gear > 0 ? v.shifts[gear - 1]! : 0;
  const hi = gear < v.shifts.length ? v.shifts[gear]! : Math.max(s.top, lo + 1);
  const share = clamp((speed - lo) / Math.max(hi - lo, 0.1));
  const coupled = speed < 0.2 ? 0 : gear === 0 ? 0.06 + 0.82 * share : 0.38 + 0.6 * share;
  const free = speed < 0.6 ? Math.abs(s.throttle) * 0.65 : 0;
  return clamp(Math.max(coupled, free) + Math.abs(s.throttle) * 0.04);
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
    const load = Math.abs(s.throttle) * (this.shifting > 0 ? 0.2 : 1);
    this.load += (load - this.load) * (1 - Math.exp(-elapsed / 0.08));
  }
}

/** Fourier coefficients for one complete 720° cycle. Each cylinder contributes a smooth pressure-release pulse. */
export function engineWave(cylinders: number, intake = false): { real: Float32Array; imag: Float32Array } {
  const samples = 1024, harmonics = 128;
  const signal = new Float64Array(samples);
  const attack = intake ? 0.018 : 0.005;
  const decay = intake ? 0.13 : 0.065;
  for (let i = 0; i < samples; i++) for (let c = 0; c < cylinders; c++) {
    const phase = (i / samples - c / cylinders + (intake ? 0.3 : 0) + 1) % 1;
    const strength = 1 + Math.sin(c * 2.399) * 0.055;
    signal[i] = signal[i]! + strength * (1 - Math.exp(-phase / attack)) * Math.exp(-phase / decay);
  }
  const real = new Float32Array(harmonics + 1), imag = new Float32Array(harmonics + 1);
  for (let h = 1; h <= harmonics; h++) for (let i = 0; i < samples; i++) {
    const phase = Math.PI * 2 * h * i / samples;
    real[h] = real[h]! + 2 * signal[i]! * Math.cos(phase) / samples;
    imag[h] = imag[h]! + 2 * signal[i]! * Math.sin(phase) / samples;
  }
  // Zero DC; WebAudio band-limits and normalizes the PeriodicWave for the playback frequency.
  return { real, imag };
}
