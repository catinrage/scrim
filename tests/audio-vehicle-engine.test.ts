import { expect, test } from "bun:test";
import { EngineDrive, engineWave } from "../src/audio/vehicle-engine-model";
import { HUMVEE_LOOK, PICKUP_LOOK, QUAD_LOOK } from "../src/client/looks/vehicles/looks";

test("each four-stroke engine's firing rate maps to a plausible idle and redline RPM", () => {
 for (const look of [PICKUP_LOOK, HUMVEE_LOOK, QUAD_LOOK]) {
  const v = look.engine;
  expect(v.idle * 120 / v.cylinders).toBeGreaterThanOrEqual(600);
  expect(v.idle * 120 / v.cylinders).toBeLessThanOrEqual(1600);
  expect(v.redline * 120 / v.cylinders).toBeGreaterThanOrEqual(2500);
  expect(v.redline * 120 / v.cylinders).toBeLessThanOrEqual(9000);
 }
});

test("one 720-degree cycle contains the cylinder firing sequence, with no DC and distinct intake/exhaust shapes", () => {
 for (const cylinders of [1, 4, 8]) {
  const exhaust = engineWave(cylinders), intake = engineWave(cylinders, true);
  const magnitude = (n: number) => Math.hypot(exhaust.real[n]!, exhaust.imag[n]!);
  expect(exhaust.real[0]).toBe(0); expect(exhaust.imag[0]).toBe(0);
  expect([...exhaust.real, ...exhaust.imag].every(Number.isFinite)).toBe(true);
  expect(magnitude(cylinders)).toBeGreaterThan(0.02);
  if (cylinders > 1) expect(magnitude(cylinders)).toBeGreaterThan(magnitude(1) * 5);
  expect(Array.from(intake.real)).not.toEqual(Array.from(exhaust.real));
 }
});

test("gear hysteresis prevents chatter near a shift and RPM follows with inertia", () => {
 const v = PICKUP_LOOK.engine, drive = new EngineDrive();
 for (let i = 0; i < 80; i++) drive.step(v, { speed: 4.9, throttle: 1, top: 20 }, 1 / 60);
 const before = drive.rev;
 drive.step(v, { speed: 5.2, throttle: 1, top: 20 }, 1 / 60);
 expect(drive.gear).toBe(1); expect(drive.shifting).toBeGreaterThan(0);
 expect(Math.abs(drive.rev - before)).toBeLessThan(0.12);
 for (let i = 0; i < 40; i++) drive.step(v, { speed: i % 2 ? 4.9 : 5.1, throttle: 1, top: 20 }, 1 / 60);
 expect(drive.gear).toBe(1);
 drive.step(v, { speed: 4, throttle: 1, top: 20 }, 1 / 60);
 expect(drive.gear).toBe(0);
});

test("load falls on a gear change and on overrun while road speed keeps the engine turning", () => {
 const v = PICKUP_LOOK.engine, drive = new EngineDrive();
 for (let i = 0; i < 80; i++) drive.step(v, { speed: 4.9, throttle: 1, top: 20 }, 1 / 60);
 const loaded = drive.load;
 for (let i = 0; i < 5; i++) drive.step(v, { speed: 5.2, throttle: 1, top: 20 }, 1 / 60);
 expect(drive.load).toBeLessThan(loaded * 0.8);
 for (let i = 0; i < 100; i++) drive.step(v, { speed: 6, throttle: 0, top: 20 }, 1 / 60);
 expect(drive.load).toBeLessThan(0.01); expect(drive.rev).toBeGreaterThan(0.3);
});
