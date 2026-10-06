/**
 * The night eye (client/night-eye.ts): a mode's night drawn for an eye used to the dark — in the picture only.
 * Heist has one (client/looks/heist/night.ts): its frame's sky carries more light than its sliver of moon gives,
 * while the sim's night — its hour, its moonlight, its gloom — is what the mode set. A mode without one, and the
 * sandbox at the very same hour and moonlight, is drawn exactly as the sky has it.
 */
import { describe, expect, test } from "bun:test";
import { HEIST_NIGHT_EYE } from "../src/client/looks/heist/night";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { applyNightEye, groundLight, nightEyeGain, type NightEye } from "../src/client/night-eye";
import { AO_STRENGTH, FULL_MOON, moonScale, skyAt, TIME_PRESETS } from "../src/client/sky";
import { DEPOT } from "../src/maps/depot";
import { DUST_YARD } from "../src/maps/dust-yard";
import { HEIST_NIGHT } from "../src/sim/teams/mode-heist";
import { headlessGame } from "./game-fixtures";

const NIGHT = TIME_PRESETS.night;
const EYE: NightEye = { moon: [0.02, 0.03, 0.05], sky: [0.02, 0.03, 0.04], ground: [0.01, 0.01, 0.02], covered: 0.7, ao: 0.9 };

/** The sky of a frame a headless game draws. */
function frameOf(opts: Parameters<typeof headlessGame>[0]) {
  const { game, renderer } = headlessGame({ bots: [0, 0], ...opts });
  game.advance(1 / 60);
  const frame = renderer.frames.at(-1)!;
  return { game, sky: frame.sky, post: frame.post };
}

describe("a night eye on a sky", () => {
  test("by day nothing changes; at night every light is at least the eye's, the roofs' share and the wall bases' are the eye's", () => {
    for (const h of [9.5, 12, 15.5, 18]) expect(applyNightEye(skyAt(h, undefined, 0), EYE, 0)).toEqual(skyAt(h, undefined, 0));
    const dark = applyNightEye(skyAt(NIGHT, undefined, 0), EYE, 1);
    expect(dark.sunColor).toEqual([...EYE.moon]);
    expect(dark.skyColor).toEqual([...EYE.sky]);
    expect(dark.groundColor).toEqual([...EYE.ground]);
    expect(dark).toMatchObject({ coveredAmbient: EYE.covered, aoStrength: EYE.ao });
    // Where the moon stands and what the hour is are the sky's still.
    expect(dark.sunDir).toEqual(skyAt(NIGHT).sunDir);
    expect(dark.timeOfDay).toBe(NIGHT);
  });

  test("a night already brighter than the eye keeps its light: a full moon is not dimmed", () => {
    const full = skyAt(NIGHT);
    const seen = applyNightEye(skyAt(NIGHT), EYE, 1);
    for (let i = 0; i < 3; i++) {
      expect(seen.sunColor[i]).toBe(Math.max(full.sunColor[i]!, EYE.moon[i]!));
      expect(seen.skyColor[i]).toBe(Math.max(full.skyColor[i]!, EYE.sky[i]!));
    }
    expect(groundLight(seen)).toBeGreaterThanOrEqual(groundLight(full));
  });

  test("at dusk it comes in with the night's share of the light", () => {
    const half = applyNightEye(skyAt(NIGHT, undefined, 0), EYE, 0.5);
    expect(half.sunColor[1]).toBeCloseTo(EYE.moon[1] * 0.5, 9);
    expect(half.coveredAmbient).toBeCloseTo((skyAt(NIGHT).coveredAmbient + EYE.covered) / 2, 9);
    expect(half.aoStrength).toBeCloseTo((AO_STRENGTH + EYE.ao) / 2, 9);
  });

  test("night vision's gain brings the picture back to a full moon's, and never dims one", () => {
    expect(nightEyeGain(0.08, 0.02)).toBeCloseTo(4, 9);
    expect(nightEyeGain(0.08, 0.2)).toBe(1);
    expect(nightEyeGain(0.08, 0)).toBe(1);
  });
});

describe("Heist's night eye", () => {
  test("only the night's modes have one: Heist, and Nightfall (client/looks/nightfall/night.ts)", () => {
    expect(Object.values(MODE_HUDS).filter((m) => m.nightEye).map((m) => m.id)).toEqual(["heist", "nightfall"]);
    expect(MODE_HUDS.heist!.nightEye).toBe(HEIST_NIGHT_EYE);
  });

  test("its light: several times its sliver of moon's, under a full moon's; cool; a room with no lamp on darker than the yard", () => {
    const eye = HEIST_NIGHT_EYE;
    const sim = groundLight(skyAt(HEIST_NIGHT.hour, undefined, HEIST_NIGHT.moonlight));
    const full = groundLight(skyAt(HEIST_NIGHT.hour));
    const seen = groundLight(applyNightEye(skyAt(HEIST_NIGHT.hour, undefined, HEIST_NIGHT.moonlight), eye, 1));
    expect(seen).toBeGreaterThan(sim * 3);
    expect(seen).toBeLessThan(full);
    for (const c of [eye.moon, eye.sky, eye.ground]) expect(c[2] > c[1] && c[1] > c[0]).toBe(true);
    // Deep under a roof the scene takes two fifths of the roofs' share of the sky's ambient, and no moon.
    const luma = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    const room = luma(eye.sky) * eye.covered * 0.4;
    expect(room).toBeLessThan(seen * 0.5);
    expect(room).toBeGreaterThan(seen * 0.1);
  });

  test("a heist's frame is drawn with it — and the sim's night is the mode's own", () => {
    const { game, sky, post } = frameOf({ map: DEPOT, mode: "heist" });
    const plain = skyAt(HEIST_NIGHT.hour, undefined, HEIST_NIGHT.moonlight);
    expect([...sky.sunColor]).toEqual([...HEIST_NIGHT_EYE.moon]);
    expect([...sky.skyColor]).toEqual([...HEIST_NIGHT_EYE.sky]);
    expect(sky).toMatchObject({ coveredAmbient: HEIST_NIGHT_EYE.covered, aoStrength: HEIST_NIGHT_EYE.ao });
    expect(groundLight(sky)).toBeGreaterThan(groundLight(plain) * 3);
    // Night vision amplifies what is drawn, not what the sim's moon would have given.
    expect(post.nvGain).toBeCloseTo(groundLight(skyAt(HEIST_NIGHT.hour)) / groundLight(sky), 9);
    expect(post.nvGain!).toBeLessThan(1 / moonScale(HEIST_NIGHT.hour, HEIST_NIGHT.moonlight));
    // The sim: the mode's hour and moon, the gloom that follows, the dark the lamps and flashlights go by.
    expect(game.sim.state.env).toMatchObject({ hour: HEIST_NIGHT.hour, moonlight: HEIST_NIGHT.moonlight });
    expect(game.sim.rules.gloom).toBeCloseTo(1 - HEIST_NIGHT.moonlight, 9);
    expect(game.sim.rules.dark).toBeCloseTo(1, 1);
  }, 60_000);

  test("the sandbox at the same hour and moonlight, and another mode's night, are drawn as the sky has them", () => {
    const settings = { timeOfDay: HEIST_NIGHT.hour, moonlight: HEIST_NIGHT.moonlight };
    const plain = skyAt(HEIST_NIGHT.hour, undefined, HEIST_NIGHT.moonlight);
    for (const opts of [{ map: DEPOT, settings }, { map: DUST_YARD, mode: "tdm", settings }]) {
      const { sky, post } = frameOf(opts);
      expect([...sky.sunColor]).toEqual([...plain.sunColor]);
      expect([...sky.skyColor]).toEqual([...plain.skyColor]);
      expect([...sky.groundColor]).toEqual([...plain.groundColor]);
      expect(sky).toMatchObject({ coveredAmbient: plain.coveredAmbient, aoStrength: AO_STRENGTH });
      expect(post.nvGain).toBe(1 / moonScale(HEIST_NIGHT.hour, HEIST_NIGHT.moonlight));
    }
    // And a full moon's night is the night as it always was.
    expect([...frameOf({ map: DUST_YARD, settings: { timeOfDay: NIGHT, moonlight: FULL_MOON } }).sky.sunColor]).toEqual([...skyAt(NIGHT).sunColor]);
  }, 60_000);
});
