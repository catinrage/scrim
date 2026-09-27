import { describe, expect, test } from "bun:test";
import {
  NEAR_CUTOFF,
  SPEED_OF_SOUND,
  WALL_CUTOFF,
  WALL_GAIN,
  distanceCutoff,
  distanceDelay,
  distanceGain,
  emptyPlacement,
  panFor,
  place,
  placeDirect,
} from "../src/audio/spatial";

const REACH = { half: 9, max: 110 };

describe("distance delay (sound travels ~343 m/s)", () => {
  test("343 m takes a second; 34.3 m a tenth; nothing takes nothing", () => {
    expect(SPEED_OF_SOUND).toBe(343);
    expect(distanceDelay(343)).toBeCloseTo(1, 9);
    expect(distanceDelay(34.3)).toBeCloseTo(0.1, 9);
    expect(distanceDelay(0)).toBe(0);
    expect(distanceDelay(-5)).toBe(0);
  });

  test("a placed sound is delayed by its distance plus the event's own delay", () => {
    const p = emptyPlacement();
    expect(place(p, 30, 40, 0, 0, 26, REACH, false, 0.25)).toBe(true);
    expect(p.distance).toBeCloseTo(50, 9);
    expect(p.delay).toBeCloseTo(0.25 + 50 / 343, 9);
  });
});

describe("attenuation", () => {
  test("full at the source, half at `half`, monotonically quieter, silent at `max`", () => {
    expect(distanceGain(0, 9, 110)).toBe(1);
    expect(distanceGain(9, 9, 110)).toBeCloseTo(0.5, 9);
    let last = 2;
    for (let d = 0; d <= 120; d += 0.5) {
      const g = distanceGain(d, 9, 110);
      expect(g).toBeLessThanOrEqual(last);
      expect(g).toBeGreaterThanOrEqual(0);
      last = g;
    }
    expect(distanceGain(110, 9, 110)).toBe(0);
    expect(distanceGain(500, 9, 110)).toBe(0);
  });

  test("out of earshot: place() says so and nothing is played", () => {
    const p = emptyPlacement();
    expect(place(p, 0, 30, 0, 0, 26, { half: 3, max: 24 }, false)).toBe(false);
    expect(place(p, 0, 20, 0, 0, 26, { half: 3, max: 24 }, false)).toBe(true);
  });
});

describe("air absorption: far sounds are low-passed", () => {
  test("the cutoff falls with distance but never below a dull thud", () => {
    expect(distanceCutoff(0)).toBe(NEAR_CUTOFF);
    expect(distanceCutoff(10)).toBeLessThan(NEAR_CUTOFF / 1.5);
    expect(distanceCutoff(45)).toBeLessThan(4000);
    expect(distanceCutoff(45)).toBeLessThan(distanceCutoff(20));
    expect(distanceCutoff(10_000)).toBeGreaterThanOrEqual(400);
  });
});

describe("walls muffle", () => {
  test("a blocked sound is quieter and much darker than the same sound in the open", () => {
    const open = emptyPlacement();
    const walled = emptyPlacement();
    place(open, 8, 0, 0, 0, 26, REACH, false);
    place(walled, 8, 0, 0, 0, 26, REACH, true);
    expect(walled.gain).toBeCloseTo(open.gain * WALL_GAIN, 9);
    expect(walled.cutoff).toBeLessThanOrEqual(WALL_CUTOFF);
    expect(open.cutoff).toBeGreaterThan(WALL_CUTOFF * 4);
    expect(walled.muffled).toBe(true);
    expect(walled.delay).toBe(open.delay);
  });
});

describe("pan by screen x (the camera never rotates)", () => {
  test("left is left, right is right, centre is centre, and the edge of the screen is not hard-panned", () => {
    expect(panFor(0, 26)).toBe(0);
    expect(panFor(-5, 26)).toBeLessThan(0);
    expect(panFor(5, 26)).toBeGreaterThan(0);
    expect(panFor(13, 26)).toBeCloseTo(0.8, 9);
    expect(panFor(1000, 26)).toBeLessThanOrEqual(0.9);
    expect(panFor(-1000, 26)).toBeGreaterThanOrEqual(-0.9);
  });

  test("zooming out (a wider view) pans the same offset less", () => {
    expect(Math.abs(panFor(5, 40))).toBeLessThan(Math.abs(panFor(5, 20)));
  });

  test("north / south of the listener stays centred", () => {
    const p = emptyPlacement();
    place(p, 0, -10, 0, 0, 26, REACH, false);
    expect(p.pan).toBe(0);
  });

  test("a direct (in the head) sound has no distance and keeps its own pan", () => {
    const p = placeDirect(emptyPlacement(), 0.1, 0.5);
    expect(p).toMatchObject({ distance: 0, delay: 0.1, gain: 1, pan: 0.5, muffled: false });
  });
});
