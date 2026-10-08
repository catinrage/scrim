/**
 * The quad's sounds (audio/cues.ts `seat`, audio/synth-vehicles.ts `starter`, audio/vehicle-loops.ts): taking its
 * wheel cranks its starter — not the pillion's seat, not a seat moved to, not a vehicle whose look has none (the pickup,
 * the Humvee) —; its engine is a small one's buzz (its voice's rasp, revving high, no gears) under the trucks' notes.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { starter } from "../src/audio/synth-vehicles";
import { revs } from "../src/audio/vehicle-loops";
import { QUAD_LOOK, PICKUP_LOOK } from "../src/client/looks/vehicles/looks";
import type { SimEventMap } from "../src/sim/events";

const ME = 1;

/** A world whose entity 50 is a quad, 51 a pickup. */
const world: CueWorld = {
  localId: ME,
  floorSurface: () => "sand",
  soldierAt: () => ({ x: 0, y: 0 }),
  dummyAt: () => null,
  random: () => 0,
  defOf: (id) => (id === 50 ? "quad" : id === 51 ? "pickup" : null),
};

/** The cues of a `seat` event: soldier `ME` at seat `seat` of entity `entityId`, for `reason`. */
function seated(entityId: number, seat: number, reason = "took", taken = true): Cue[] {
  const out: Cue[] = [];
  const e: SimEventMap["seat"] = { soldierId: ME, entityId, seat, taken, reason, x: 3, y: 4 };
  cuesFor({ type: "seat", ...e }, world, out);
  return out;
}

describe("the quad's sounds", () => {
  test("taking its wheel cranks its starter; the pillion's seat, a move, getting off and a pickup's wheel do not", () => {
    expect(seated(50, 0)).toEqual([expect.objectContaining({ name: "starter", weapon: "quad", x: 3, y: 4, local: true })]);
    expect(seated(50, 1)).toEqual([]);
    expect(seated(50, 0, "moved")).toEqual([]);
    expect(seated(50, 0, "left", false)).toEqual([]);
    expect(seated(51, 0)).toEqual([]);
    expect(PICKUP_LOOK.starter).toBeUndefined();
  });

  test("its starter's strokes and the engine catching all sound inside its voice's time, at sane levels", () => {
    const calls: { t: number; gain: number; end: number }[] = [];
    const core = {
      tone: (_out: unknown, t: number, o: { gain: number; decay: number; attack?: number }) => calls.push({ t, gain: o.gain, end: t + (o.attack ?? 0.004) + o.decay }),
      burst: (_out: unknown, t: number, o: { gain: number; decay: number; attack?: number }) => calls.push({ t, gain: o.gain, end: t + (o.attack ?? 0.002) + o.decay }),
    };
    starter(core as never, {} as AudioNode, 10, { ...seated(50, 0)[0]!, gain: 1 });
    expect(calls.length).toBeGreaterThan(10);
    for (const c of calls) {
      expect(Number.isFinite(c.gain) && c.gain > 0 && c.gain < 1).toBe(true);
      expect(c.t).toBeGreaterThanOrEqual(10 - 0.01);
      expect(c.end).toBeLessThan(10 + CUE_INFO.starter.dur);
    }
  });

  test("its engine buzzes high with a rasp, and with no gears its revs climb with its speed all the way", () => {
    const v = QUAD_LOOK.engine;
    expect(v.rasp).toBeGreaterThan(0);
    expect(PICKUP_LOOK.engine.rasp).toBeUndefined();
    expect(v.redline).toBeGreaterThan(PICKUP_LOOK.engine.redline);
    let last = -1;
    for (let speed = 1; speed <= 16; speed += 1) {
      const r = revs(v, speed, 1, 16);
      expect(r).toBeGreaterThan(last);
      last = r;
    }
    // Revved at a standstill, it climbs a little; idle, it does not.
    expect(revs(v, 0, 1, 16)).toBeGreaterThan(revs(v, 0, 0, 16));
  });
});
