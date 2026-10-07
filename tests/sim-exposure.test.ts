/**
 * Exposure (sim/dark-sight.ts; `Soldier.exposure`): how visible a body is to an eye a few metres away — judged with
 * `lit`, for everyone, and agreeing with it. 1 by day, in a lamp's pool and in a flashlight's beam; the moon's share
 * in the dark; in between where light fades out. Heist's light gem, and what a guard notices a thief by.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { applyDamage } from "../src/sim/damage/damage";
import { coneShows, DARK_SIGHT, darkSightRange, EXPOSURE, moonlit } from "../src/sim/dark-sight";
import { FLASHLIGHT_LAMP } from "../src/sim/content/items-equipment";
import { beamShare, lampBeam, lampBeam0 } from "../src/sim/lamp";
import { LAMP, mapLamps, setLamps } from "../src/sim/lamps/lamps";
import { parseMap } from "../src/sim/map-parser";
import { PROP_INFO, type MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { eyeHeight } from "../src/sim/stance";
import type { SimRules, Soldier } from "../src/sim/state";
import { blow } from "./damage-fixtures";
import { addAt, cmd, runTicks } from "./sim-fixtures";

/** An open yard, 40 × 20, with one lantern at (10.5, 10.5) and a wall east of it (x 14, y 8–12). */
const YARD: MapDef = {
  id: "test-exposure",
  name: "Exposure",
  map: Array.from({ length: 20 }, (_, y) =>
    Array.from({ length: 40 }, (_, x) => {
      if (x === 0 || y === 0 || x === 39 || y === 19) return "H";
      if (x === 10 && y === 10) return "L";
      if (x === 14 && y >= 8 && y <= 12) return "#";
      if (x === 2 && y === 2) return "A";
      if (x === 37 && y === 17) return "B";
      return ".";
    }).join(""),
  ),
};
const MAP = parseMap(YARD);
const NIGHT = { gloom: 0.85 } as const;
const yard = (rules: Partial<SimRules> = NIGHT): Sim => new Sim(MAP, { seed: 2, rules: { godMode: true, botsAi: false, ...rules } });
/** Stand `s` somewhere and let a tick judge the light. */
function at(sim: Sim, s: Soldier, x: number, y: number, aim = s.aim): Soldier {
  s.x = x;
  s.y = y;
  s.aim = aim;
  runTicks(sim, 1);
  return s;
}
const POOL = PROP_INFO.lantern.light!.radius;
const BRIGHT = POOL * DARK_SIGHT.lamp;
const EDGE = POOL * EXPOSURE.lampEdge;

describe("exposure: how visible a body is", () => {
  test("by day the dark hides nobody: everyone alive is fully exposed, the dead not at all", () => {
    const sim = yard({});
    const a = addAt(sim, 30.5, 4.5);
    const b = addAt(sim, 5.5, 5.5, { team: 1 });
    runTicks(sim, 1);
    expect(darkSightRange(sim.rules)).toBe(Number.POSITIVE_INFINITY);
    expect([a.exposure, a.lit, b.exposure]).toEqual([1, false, 1]);
    sim.dispatch({ type: "setRules", rules: { godMode: false } });
    applyDamage(sim, b.id, blow({ attackerId: a.id, damage: 500 }));
    runTicks(sim, 1);
    expect([b.alive, b.exposure]).toEqual([false, 0]);
  });

  test("on a dark night: the moon's share in the dark, 1 in the lamp's pool, in between at its edge", () => {
    const sim = yard();
    const s = addAt(sim, 30.5, 4.5);
    // Far from any light: what the moon shows (1 − gloom).
    expect(at(sim, s, 30.5, 4.5).exposure).toBeCloseTo(0.15, 12);
    expect(moonlit(sim.rules)).toBeCloseTo(0.15, 12);
    expect(s.lit).toBe(false);
    // In the bright pool: lit, and fully exposed.
    at(sim, s, 10.5 + BRIGHT - 0.2, 10.5);
    expect([s.lit, s.exposure]).toEqual([true, 1]);
    // Where the pool fades out: not lit, partly exposed — less the farther out, down to the moon's share.
    const fade = [0.2, 0.6, 1.0, 1.4].map((d) => at(sim, s, 10.5, 10.5 - BRIGHT - d).exposure);
    expect(s.lit).toBe(false);
    for (let i = 0; i < fade.length; i++) {
      expect(fade[i]!).toBeLessThan(i === 0 ? 1 : fade[i - 1]!);
      expect(fade[i]!).toBeGreaterThan(0.15);
    }
    expect(fade[0]!).toBeCloseTo((EDGE - BRIGHT - 0.2) / (EDGE - BRIGHT), 9);
    expect(at(sim, s, 10.5, 10.5 - EDGE - 0.3).exposure).toBeCloseTo(0.15, 12);
    // Behind the wall the lamp's edge does not reach: the moon's share again.
    expect(EDGE).toBeGreaterThan(4.6);
    expect(at(sim, s, 15.3, 10.5).exposure).toBeCloseTo(0.15, 12);
  });

  test("a lamp switched off lights nobody; with no moon at all, the dark is full dark", () => {
    const sim = yard();
    const s = addAt(sim, 11.5, 10.5);
    expect(at(sim, s, 11.5, 10.5).exposure).toBe(1);
    setLamps(sim, mapLamps(sim.map).map((_, i) => i), LAMP.Off, true);
    expect(at(sim, s, 11.5, 10.5).exposure).toBeCloseTo(0.15, 12);
    expect(s.lit).toBe(false);
    const black = yard({ gloom: 1 });
    const t = addAt(black, 30.5, 4.5);
    runTicks(black, 1);
    expect(t.exposure).toBe(0);
  });

  test("its own flashlight, or someone's beam on it, exposes it fully; the spill round the beam and past its reach, partly", () => {
    const sim = yard();
    const guard = addAt(sim, 22.5, 15.5, { team: 1, aim: 0 });
    const s = addAt(sim, 30.5, 15.5);
    runTicks(sim, 1, () => new Map([[guard.id, cmd({ aimAngle: 0, buttons: BUTTON.Flashlight })]]));
    expect(guard.flashlight).toBe(true);
    const hold = () => new Map([[guard.id, cmd({ aimAngle: 0 })]]);
    const stand = (x: number, y: number): Soldier => {
      s.x = x;
      s.y = y;
      runTicks(sim, 1, hold);
      return s;
    };
    // The guard's own light shows the guard.
    expect([guard.lit, guard.exposure]).toEqual([true, 1]);
    // 8 m down the beam: lit.
    expect([stand(30.5, 15.5).lit, s.exposure]).toEqual([true, 1]);
    // On its soft edge (0.45 rad off its aim): partly — as much as its cone's share there shows (the rule's coneShows).
    const beam = lampBeam(guard, FLASHLIGHT_LAMP, lampBeam0());
    stand(22.5 + 8 * Math.cos(0.45), 15.5 - 8 * Math.sin(0.45));
    expect(s.lit).toBe(false);
    expect(s.exposure).toBeGreaterThan(0.2);
    expect(s.exposure).toBeLessThan(1);
    expect(s.exposure).toBeCloseTo(coneShows(beamShare(beam, s.x, s.y, eyeHeight(s))), 9);
    // Well outside it: its spill is less than the moon.
    stand(22.5 + 8 * Math.cos(0.9), 15.5 - 8 * Math.sin(0.9));
    expect(s.exposure).toBeCloseTo(0.15, 12);
    // Past its reach it fades out.
    const past = FLASHLIGHT_LAMP.range + EXPOSURE.beamFade / 2;
    stand(beam.x + past, 15.5);
    expect(s.lit).toBe(false);
    const d = Math.hypot(s.x - beam.x, s.y - beam.y, eyeHeight(s) - beam.z);
    expect(s.exposure).toBeCloseTo((FLASHLIGHT_LAMP.range + EXPOSURE.beamFade - d) / EXPOSURE.beamFade, 6);
    // His own light on: lit wherever he stands.
    runTicks(sim, 1, () => new Map([[guard.id, cmd({ aimAngle: 0 })], [s.id, cmd({ buttons: BUTTON.Flashlight })]]));
    stand(34.5, 4.5);
    expect([s.lit, s.exposure]).toEqual([true, 1]);
  });

  test("it agrees with the dark rule: wherever a soldier is lit, its exposure is whole", () => {
    const sim = yard();
    const guard = addAt(sim, 4.5, 6.5, { team: 1, aim: 0.4 });
    runTicks(sim, 1, () => new Map([[guard.id, cmd({ aimAngle: 0.4, buttons: BUTTON.Flashlight })]]));
    const s = addAt(sim, 20.5, 4.5);
    let lit = 0;
    for (let y = 2.5; y < 18; y += 1.3) {
      for (let x = 2.5; x < 38; x += 1.7) {
        s.x = x;
        s.y = y;
        runTicks(sim, 1, () => new Map([[guard.id, cmd({ aimAngle: 0.4 })]]));
        if (s.lit) lit++;
        expect({ x, y, ok: s.lit ? s.exposure === 1 : s.exposure >= 0.15 - 1e-12 && s.exposure < 1 }).toEqual({ x, y, ok: true });
      }
    }
    expect(lit).toBeGreaterThan(8);
  });
});
