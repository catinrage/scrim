/**
 * Integration (lead): what a bullet strikes is seen and heard when its tracer
 * gets there. The sim's bullet is instant; the effects delay the sparks,
 * blood and holes by the tracer's flight (client/tracer.ts) and the audio
 * delays the impact and body-hit sounds by the same flight from the shooter's
 * last muzzle. What the hit means waits too: the target's flinch and fall (the
 * rig), the hit marker and its tick, the damage number and the kill-feed row.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { TRACER_SPEED, tracerTime } from "../src/client/tracer";
import { TRACER_SPEED as EFFECTS_TRACER_SPEED } from "../src/client/systems/effects-guns";
import type { SimEvent } from "../src/sim/events";

const ME = 1;
const BOT = 2;

function world(muzzle: { x: number; y: number } | null): CueWorld {
  return {
    localId: ME,
    floorSurface: () => "stone",
    soldierAt: (id) => (id === ME ? { x: 0, y: 0 } : { x: 40, y: 0 }),
    dummyAt: () => ({ x: 20, y: 0 }),
    random: () => 0,
    muzzleOf: () => muzzle,
  };
}

const cues = (e: SimEvent, w: CueWorld): Cue[] => {
  const out: Cue[] = [];
  cuesFor(e, w, out);
  return out;
};

const impact = (weapon: "carbine" | "knife", x: number): SimEvent => ({
  type: "impact",
  soldierId: ME,
  weapon,
  x,
  y: 0,
  z: 1.2,
  nx: -1,
  ny: 0,
  nz: 0,
  surface: "stone",
  ricochet: true,
});

const hit = (x: number): SimEvent => ({
  type: "hit",
  targetId: BOT,
  targetKind: "soldier",
  attackerId: ME,
  source: "longshot",
  damage: 110,
  armourDamage: 0,
  hpLeft: 0,
  x,
  y: 0,
  z: 1.2,
  angle: 0,
  headshot: false,
});

describe("impact sounds wait for the tracer", () => {
  test("one tracer speed for the effects and the audio (PLAN §4: about 300 m/s, a hit a few frames after the shot)", () => {
    expect(EFFECTS_TRACER_SPEED).toBe(TRACER_SPEED);
    expect(TRACER_SPEED).toBe(300);
    expect(tracerTime(0, 0, 30, 0)).toBeCloseTo(0.1, 6);
    // A 24 m shot across the courtyard lands within five frames at 60 fps.
    expect(tracerTime(0, 0, 24, 0)).toBeLessThan(5 / 60);
  });

  test("a wall 40 m from the muzzle cracks (and whines) when the tracer gets there", () => {
    const [crack, whine] = cues(impact("carbine", 40.5), world({ x: 0.5, y: 0 }));
    expect(crack).toMatchObject({ name: "impact" });
    expect(crack!.delay).toBeCloseTo(40 / TRACER_SPEED, 6);
    expect(whine).toMatchObject({ name: "ricochet" });
    expect(whine!.delay).toBeCloseTo(40 / TRACER_SPEED + 0.01, 6);
  });

  test("the body hit waits too, and so does the shooter's hit marker (it shows when the round lands)", () => {
    const out = cues(hit(24.5), world({ x: 0.5, y: 0 }));
    expect(out.find((c) => c.name === "bodyHit")!.delay).toBeCloseTo(24 / TRACER_SPEED, 6);
    expect(out.find((c) => c.name === "hitMarker")!.delay).toBeCloseTo(24 / TRACER_SPEED, 6);
  });

  test("the fallen body's thud waits for the killing tracer, then the fall", () => {
    const death: SimEvent = { type: "death", victimId: BOT, victimKind: "soldier", killerId: ME, source: "longshot", x: 24.5, y: 0, angle: 0, headshot: false };
    const quick = cues({ ...death, source: "knife" }, world({ x: 0.5, y: 0 }))[0]!;
    const far = cues(death, world({ x: 0.5, y: 0 }))[0]!;
    expect(far.name).toBe("death");
    expect(far.delay - quick.delay).toBeCloseTo(24 / TRACER_SPEED, 6);
  });

  test("a knife strikes at once, and an unknown muzzle plays at the event", () => {
    expect(cues(impact("knife", 1), world({ x: 0.5, y: 0 }))[0]!.delay).toBe(0);
    expect(cues(impact("carbine", 40), world(null))[0]!.delay).toBe(0);
  });
});
