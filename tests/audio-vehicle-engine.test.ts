import { expect, test } from "bun:test";
import { combustion, PULSE_SAMPLES } from "../src/audio/vehicle-combustion";
import { EngineDrive, gearRevs } from "../src/audio/vehicle-engine-model";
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

test("combustion varies between cycles but retains the firing order, with no DC or invalid samples", () => {
 for (const cylinders of [1, 4, 8]) {
  const pcm = combustion(cylinders, false);
  const cycle = PULSE_SAMPLES * cylinders;
  const magnitude = (n: number) => {
   let real = 0, imag = 0;
   for (let i = 0; i < pcm.length; i++) {
    const t = 2 * Math.PI * n * i / cycle;
    real += pcm[i]! * Math.cos(t);
    imag += pcm[i]! * Math.sin(t);
   }
   return 2 * Math.hypot(real, imag) / pcm.length;
  };
  expect(magnitude(0)).toBeLessThan(1e-6);
  expect(pcm.every(Number.isFinite)).toBe(true);
  expect(magnitude(cylinders)).toBeGreaterThan(0.02);
  if (cylinders > 1) expect(magnitude(cylinders)).toBeGreaterThan(magnitude(1) * 5);
  expect(pcm.length % cycle).toBe(0);
  expect(pcm.slice(0, cycle)).not.toEqual(pcm.slice(cycle, 2 * cycle));
  expect(combustion(cylinders, true).slice(0, cycle)).not.toEqual(pcm.slice(0, cycle));
 }
});

test("launch is continuous and braking unloads the motor in both directions", () => {
 for (const { engine } of [PICKUP_LOOK, HUMVEE_LOOK, QUAD_LOOK]) {
  const at = (speed: number) => gearRevs(engine, { speed, throttle: 1, top: 16 }, 0);
  for (const speed of [0.2, 0.6, 1]) expect(Math.abs(at(speed - 0.01) - at(speed + 0.01))).toBeLessThan(0.01);
  for (const direction of [-1, 1]) {
   const drive = new EngineDrive();
   for (let i = 0; i < 80; i++) drive.step(engine, { speed: 3 * direction, throttle: direction, top: 16 }, 1 / 60);
   expect(drive.load).toBeGreaterThan(0.9);
   for (let i = 0; i < 30; i++) drive.step(engine, { speed: 2 * direction, throttle: -direction, top: 16 }, 1 / 60);
   expect(drive.load).toBeLessThan(0.01);
  }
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
