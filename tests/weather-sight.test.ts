/**
 * How far everyone sees in mist, rain and snow (weather round): one limit,
 * the sim's `rules.visibility`, for the bots (sim/bot-senses.ts), the
 * player's fog of war on the CPU (client/visibility.ts, client/sight.ts) and
 * on the GPU (the eye row marches no farther: glsl/occlusion.ts reads
 * uWeather2.w, which the frame fills from the same rules).
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { canSeePoint, eyeRow, rowSeesAt, sightAlong, SIGHT_EPS } from "../src/client/sight";
import { eyeSight, Visibility } from "../src/client/visibility";
import { Rng } from "../src/core/rng";
import { DUST_YARD, SPOTS } from "../src/maps/dust-yard";
import type { FrameView } from "../src/render/frame";
import { packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { EYE_SIGHT_MAX, OCC_ANGLES } from "../src/render/occlusion-layout";
import { inBotView, visibleEnemy } from "../src/sim/bot-senses";
import { lineOfSight, soldiersSee } from "../src/sim/los";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { AIM_HEIGHT, EYE_HEIGHT } from "../src/sim/types";
import { CLEAR_VISIBILITY } from "../src/sim/weather";
import { clearWeatherView } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { skyAt } from "../src/client/sky";

const DUST_DATA = parseMap(DUST_YARD);
const DUST = new GameMap(DUST_DATA);

function misty(visibility: number, at: { x: number; y: number } = SPOTS.courtyard): { sim: Sim; v: Visibility } {
  const sim = new Sim(DUST_DATA, { seed: 5, rules: { botsAi: false, visibility } });
  const me = sim.addSoldier({ name: "me", team: 0 });
  sim.addSoldier({ name: "Viper", team: 1, isBot: true });
  me.x = at.x;
  me.y = at.y;
  const v = new Visibility();
  v.update(sim, me.id);
  return { sim, v };
}

describe("one sight limit for everyone", () => {
  test("the eye sees as far as the rules let anyone see, never past EYE_SIGHT_MAX", () => {
    expect(eyeSight({ visibility: CLEAR_VISIBILITY })).toBe(EYE_SIGHT_MAX);
    expect(eyeSight({ visibility: 12 })).toBe(12);
    expect(misty(12).v.sight).toBe(12);
  });

  test("canSee and canSeeSoldier are the sim's rules plus the same distance, all over Dust Yard", () => {
    const rng = new Rng(21);
    for (const vis of [9, 14, 25]) {
      const { sim, v } = misty(vis);
      let near = 0;
      let far = 0;
      for (let i = 0; i < 1500; i++) {
        const x = rng.range(1, DUST.w - 1);
        const y = rng.range(1, DUST.h - 1);
        const d = Math.hypot(x - v.eyeX, y - v.eyeY);
        const within = d <= vis;
        if (within) near++;
        else far++;
        const z = [0, AIM_HEIGHT, EYE_HEIGHT][i % 3]!;
        // … and its screen, a rule of its own (sim/perception/screen.ts): nothing off it is seen, in mist or not.
        const on = Math.abs(x - v.view!.x) <= v.view!.halfWidth && Math.abs(y - v.view!.y) <= v.view!.halfHeight;
        expect(v.canSee(x, y, z)).toBe(on && within && lineOfSight(sim.map, [], v.eyeX, v.eyeY, x, y, EYE_HEIGHT, z));
        expect(v.canSeeSoldier(x, y)).toBe(on && within && soldiersSee(sim.map, [], v.eyeX, v.eyeY, x, y));
      }
      expect(near).toBeGreaterThan(20);
      expect(far).toBeGreaterThan(200);
    }
  });

  test("seeing stays mutual: the bot sees the player exactly when the player sees the bot (on its screen, facing him)", () => {
    const rng = new Rng(8);
    let seen = 0;
    let hidden = 0;
    for (let i = 0; i < 400; i++) {
      const sim = new Sim(DUST_DATA, { seed: 5, rules: { botsAi: false, godMode: true, visibility: 10 } });
      const me = sim.addSoldier({ name: "me", team: 0 });
      const bot = sim.addSoldier({ name: "Viper", team: 1, isBot: true });
      me.x = SPOTS.courtyard.x + rng.range(-4, 4);
      me.y = SPOTS.courtyard.y + rng.range(-3, 3);
      const a = rng.range(-Math.PI, Math.PI);
      const d = rng.range(2, 16);
      bot.x = me.x + Math.cos(a) * d;
      bot.y = me.y + Math.sin(a) * d;
      if (sim.map.isSolid(Math.floor(me.x), Math.floor(me.y)) || sim.map.isSolid(Math.floor(bot.x), Math.floor(bot.y))) continue;
      // The bot faces the player and aims at him (so its screen and field of view hold him when it can see him).
      bot.aim = Math.atan2(me.y - bot.y, me.x - bot.x);
      bot.aimDist = 0;
      const v = new Visibility();
      v.update(sim, me.id);
      const player = v.canSeeSoldier(bot.x, bot.y);
      const botSees = visibleEnemy(sim, bot) !== null;
      expect({ d: d.toFixed(2), botSees }).toEqual({ d: d.toFixed(2), botSees: player && inBotView(bot, sim.rules, me.x, me.y) });
      if (player) seen++;
      else hidden++;
    }
    expect(seen).toBeGreaterThan(40);
    expect(hidden).toBeGreaterThan(40);
  });
});

describe("the eye row in mist", () => {
  test("no texel reaches past the limit; within it, the row is the clear row's", () => {
    const e = SPOTS.well;
    const clear = eyeRow(DUST, e.x + 1, e.y + 1, [], OCC_ANGLES);
    const mist = eyeRow(DUST, e.x + 1, e.y + 1, [], OCC_ANGLES, undefined, 11);
    for (let i = 0; i < OCC_ANGLES; i++) {
      expect(mist[i * 4]!).toBeLessThanOrEqual(11 + 1e-9);
      expect(mist[i * 4]!).toBeCloseTo(Math.min(clear[i * 4]!, 11), 6);
      if (clear[i * 4 + 3]! > 0 && clear[i * 4 + 1]! < 11) {
        expect(mist[i * 4 + 1]).toBeCloseTo(clear[i * 4 + 1]!, 6);
        expect(mist[i * 4 + 3]).toBeCloseTo(clear[i * 4 + 3]!, 6);
      }
    }
  });

  test("the shader's reading of the row agrees with canSee in mist, but on edges", () => {
    const rng = new Rng(3);
    let checked = 0;
    let disagree = 0;
    let beyond = 0;
    for (let k = 0; k < 12; k++) {
      const ex = rng.range(8, DUST.w - 8);
      const ey = rng.range(8, DUST.h - 8);
      if (DUST.heightAt(Math.floor(ex), Math.floor(ey)) > 0) continue;
      const limit = rng.range(8, 20);
      const row = eyeRow(DUST, ex, ey, [], OCC_ANGLES, undefined, limit);
      for (let j = 0; j < 300; j++) {
        const b = rng.range(-Math.PI, Math.PI);
        const d = rng.range(0.5, limit * 1.6);
        const x = ex + Math.cos(b) * d;
        const y = ey + Math.sin(b) * d;
        const top = DUST.heightAt(Math.floor(x), Math.floor(y));
        if (top > 1) continue;
        const z = top > 0 ? top : [0, AIM_HEIGHT, EYE_HEIGHT][j % 3]!;
        const want = d <= limit && lineOfSight(DUST, [], ex, ey, x, y, EYE_HEIGHT, z);
        const got = rowSeesAt(row, Math.atan2(y - ey, x - ex), d, EYE_HEIGHT, z);
        checked++;
        if (d > limit + SIGHT_EPS) beyond++;
        if (want === got) continue;
        disagree++;
        // Only on an edge: a neighbouring texel, a small step along the ray, or the limit itself.
        const step = (Math.PI * 2) / OCC_ANGLES;
        const exact = (dj: number, dd: number) => dd <= limit && canSeePoint(DUST, ex, ey, ex + Math.cos(b + dj * step) * dd, ey + Math.sin(b + dj * step) * dd, [], z, limit);
        expect([-1, 1].some((dj) => exact(dj, d) !== want) || exact(0, d - SIGHT_EPS * 2) !== want || exact(0, d + SIGHT_EPS * 2) !== want).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(1500);
    expect(beyond).toBeGreaterThan(400);
    expect(disagree / checked).toBeLessThan(0.03);
  });

  test("sightAlong stops at the limit the radar and the debug view pass it", () => {
    const e = SPOTS.courtyard;
    const r = sightAlong(DUST, e.x, e.y, 0, 1, [], undefined, undefined, 5);
    expect(r.hard).toBeLessThanOrEqual(5 + 1e-9);
    expect(sightAlong(DUST, e.x, e.y, 0, 1, []).hard).toBeGreaterThan(5);
  });

  test("the GPU's eye row marches the frame's sight (uWeather2.w), which the frame fills from the rules", () => {
    expect(OCCLUSION_FS).toContain("marchRow(uEye.xy, d, eyeSightMax(), uEye.z)");
    expect(OCCLUSION_FS).toContain("uWeather2.w");
    const view: FrameView = {
      time: 0,
      dt: 0,
      camera: { x: 0, y: 0, viewHeight: 15, height: 20.4 },
      sky: skyAt(18),
      fog: { enabled: 1, eyeX: 0, eyeY: 0, eyeZ: 1.6, outsideDim: 0.5, desaturate: 0.6, cool: 0.3, aim: 0, focusCos: 0.26, focusDim: 0.2 },
      lights: [],
      shocks: [],
      smokes: [],
      entities: [],
      glow: { count: 0, data: new Float32Array(0) },
      lit: { count: 0, data: new Float32Array(0) },
      decals: [],
      clearDecals: false,
      post: createPost(),
    };
    const d = new Float32Array(UBO_FLOATS);
    packFrame(view, d, { width: 16, height: 9, mapW: 4, mapH: 4 });
    expect(d[UBO_OFFSET.uWeather2 + 3]).toBe(EYE_SIGHT_MAX);
    view.weather = { ...clearWeatherView(), sight: eyeSight({ visibility: 11.5 }), extinction: 0.34 };
    packFrame(view, d, { width: 16, height: 9, mapW: 4, mapH: 4 });
    expect(d[UBO_OFFSET.uWeather2 + 3]).toBeCloseTo(11.5, 5);
    expect(d[UBO_OFFSET.uWeather + 3]).toBeCloseTo(0.34, 5);
  });
});
