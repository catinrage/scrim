/**
 * The weather round's scenarios (docs/tracks/weather.md). Frames of every
 * weather at golden hour and at night, close-ups, clips, the GPU cost, and
 * checks that the fog of war and the bots agree on how far the mist lets
 * anyone see.
 *
 * - `weather`: each preset (clear, windy, mist, rain, storm, snow, blizzard)
 *   settled with the ground it leaves (wet, puddles, snow), at golden hour
 *   and at night, over the courtyard, with Viper standing by.
 *   WEATHER_ONLY=rain,snow limits the presets; WEATHER_TIMES=golden limits
 *   the hours.
 * - `weather-clip`: a real-time clip of one weather (WEATHER_CLIP=rain,
 *   default rain) with the player walking; run with SHOT_VIDEO=1.
 * - `weather-perf`: GPU time per pass at 1920×1080 in each weather (golden
 *   hour; WEATHER_PERF_TIME=night), the courtyard with four soldiers,
 *   alternating rounds (WEATHER_PERF_ROUNDS, default 3), medians.
 * - `weather-thunder`: a storm at golden hour and at night; a strike by
 *   hand, and frames at its flash, its flicker and after (the hard shadows
 *   it throws, the rain and the mist lit, the screen's edge glowing).
 * - `weather-perf-ab`: what the weather costs the scene pass in clear
 *   weather, in one GPU session, alternating rounds (WEATHER_PERF_ROUNDS,
 *   default 5), medians: the scene as drawn (the weather-free program,
 *   glsl/scene.ts SCENE_CLEAR_FS), the scene with the weather's code
 *   (SCENE_FS, what rain or mist draws) and the scene with every weather
 *   call stripped (as before the weather round), via
 *   __echo.ext.perf.sceneVariant. The other passes add nothing when there is
 *   no weather (render/weather.ts draws nothing).
 * - `weather-sight`: the GPU's eye row against the CPU's (client/sight.ts)
 *   in clear air and in mist, where both stop at the sim's visibility; fails
 *   if more than 1 % of texels differ, or if the mist's limit is not reached.
 *
 * Bots are puppets or stand still, so the stills are the same every run.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { arm, fireShots, hold, js, warmUp } from "./effects-kit";
import { frameAt, play, put, stage } from "./signature-kit";

export type Preset = "clear" | "windy" | "mist" | "rain" | "storm" | "snow" | "blizzard";
export const PRESETS: readonly Preset[] = ["clear", "windy", "mist", "rain", "storm", "snow", "blizzard"];

/** The ground each preset leaves when it has been going a while. */
const GROUND: Readonly<Record<Preset, { wet: number; puddles: number; snowCover: number }>> = {
  clear: { wet: 0, puddles: 0, snowCover: 0 },
  windy: { wet: 0, puddles: 0, snowCover: 0 },
  mist: { wet: 0.35, puddles: 0, snowCover: 0 },
  rain: { wet: 1, puddles: 0.75, snowCover: 0 },
  storm: { wet: 1, puddles: 0.95, snowCover: 0 },
  snow: { wet: 0, puddles: 0, snowCover: 0.8 },
  blizzard: { wet: 0, puddles: 0, snowCover: 1 },
};

/** The courtyard frame: the palm, the well's square, the arcade's awnings to the north. */
const YARD: [number, number, number] = [29, 14.5, 15];
const CLOSE: [number, number, number] = [30.5, 15.2, 8];
/** The arcade's front: awnings, the covered floor behind them, the courtyard in front. */
const ARCADE: [number, number, number] = [26.5, 9.8, 7];
/** The floodlit east of the yard. */
const FLOOD: [number, number, number] = [39.5, 14.5, 13];

/** Extra frames a preset gets at an hour: rain shows off its roofs and its reflections, snow its footprints. */
async function extras(page: Page, snap: (n: string) => Promise<void>, time: string, preset: Preset, me: number): Promise<void> {
  const wet = preset === "rain" || preset === "storm";
  const white = preset === "snow" || preset === "blizzard";
  if (wet || white || preset === "mist") await frameAt(page, snap, `${time}-${preset}-arcade`, ARCADE);
  if (time === "night" && (wet || preset === "mist")) await frameAt(page, snap, `${time}-${preset}-flood`, FLOOD);
  if (time === "night" && wet) {
    // A burst in the wet: every flash lights the rain and streaks across the puddles.
    await arm(page, "carbine");
    await run(page, "__echo.setAim(33, 14.5)");
    await fireShots(page, 1);
    await frameAt(page, snap, `${time}-${preset}-fire`, CLOSE);
    await hold(page, 0.6);
    await run(page, "__echo.setAim(31, 14.8)");
  }
  if (white) {
    // Tracks in the snow: a walk across the square.
    await put(page, me, 27.5, 16.5, 0);
    await hold(page, 1.6, { moveX: 1, moveY: 0.2 });
    await hold(page, 0.4);
    await frameAt(page, snap, `${time}-${preset}-prints`, CLOSE);
    await put(page, me, 27.5, 15.5, 0.2);
  }
}

/** Set the panel's weather, jump straight to it with its ground, and let a second of it play. */
export async function weatherNow(page: Page, preset: Preset, o: { intensity?: number; ground?: Partial<(typeof GROUND)[Preset]> } = {}): Promise<void> {
  const g = { ...GROUND[preset], ...o.ground };
  await run(
    page,
    `(() => { const w = __echo.ext.weather; const k = ${js(preset)};
      w.set({ weather: k, weatherIntensity: ${o.intensity ?? 0.75}, windStrength: { clear: 2, windy: 9, mist: 0.8, rain: 3.5, storm: 11, snow: 2.5, blizzard: 14 }[k] });
      w.settle(${js(g)}); })()`,
  );
  await hold(page, 1);
}

/** Log the weather's state (mix, ground, the sim's rules). */
export async function logWeather(page: Page, label: string): Promise<void> {
  const s = (await run(page, "JSON.stringify(__echo.ext.weather.state())")) as string;
  console.log(`[weather] ${label}: ${s}`);
}

/** Row 0 on the GPU against the CPU reference (eye only): texels that differ, and how many stop at the sight limit. */
async function eyeRowCheck(page: Page, label: string): Promise<void> {
  const r = JSON.parse(
    (await run(
      page,
      `(() => { const g = __echo.game; g.render();
        const gpu = g.renderer.occlusion.readRows();
        const cpu = __echo.ext.world.cpuRows([]);
        const sight = Math.min(48, g.sim.rules.visibility);
        let bad = 0, worst = 0, limited = 0;
        for (let i = 0; i < 512; i++) {
          for (let c = 0; c < 4; c++) {
            const k = i * 4 + c; const d = Math.abs(gpu[k] - cpu[k]);
            if (d > 0.06 + Math.abs(cpu[k]) * 0.004) bad++;
            worst = Math.max(worst, d);
          }
          if (Math.abs(gpu[i * 4] - sight) < 0.01) limited++;
        }
        return JSON.stringify({ bad, n: 2048, worst: +worst.toFixed(3), limited, sight: +sight.toFixed(2) }); })()`,
    )) as string,
  ) as { bad: number; n: number; worst: number; limited: number; sight: number };
  console.log(`[weather] ${label}: eye row ${r.bad}/${r.n} texels differ (worst ${r.worst} m), ${r.limited} stop at the sight limit ${r.sight} m`);
  if (r.bad > r.n * 0.01) fail(`${label}: the GPU's eye row disagrees with the CPU on ${r.bad} texels`);
  if (r.sight < 15 && r.limited < 40) fail(`${label}: only ${r.limited} texels stop at the mist's limit`);
}

const pick = <T extends string>(env: string | undefined, all: readonly T[]): T[] => (env ? (env.split(",").filter((x) => (all as readonly string[]).includes(x)) as T[]) : [...all]);

export const WEATHER_SCENARIOS: Scenarios = {
  async weather(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true, fog: true });
    // Lightning only by hand, so the stills are the same every run.
    await run(page, "__echo.ext.weather.lightning(false)");
    await put(page, me!, 27.5, 15.5, 0.2);
    await put(page, viper!, 33.5, 13.2, Math.PI);
    await run(page, "__echo.setAim(31, 14.8)");
    await warmUp(page);
    for (const time of pick(process.env.WEATHER_TIMES, ["golden", "night"] as const)) {
      await run(page, `__echo.timeOfDay(${js(time)})`);
      for (const preset of pick(process.env.WEATHER_ONLY, PRESETS)) {
        await weatherNow(page, preset);
        await logWeather(page, `${time} ${preset}`);
        await frameAt(page, snap, `${time}-${preset}`, YARD);
        await frameAt(page, snap, `${time}-${preset}-close`, CLOSE);
        await extras(page, snap, time, preset, me!);
      }
    }
  },

  async "weather-perf"(page, snap) {
    const [me, viper] = await stage(page, { time: (process.env.WEATHER_PERF_TIME as "golden" | "night") ?? "golden", keepBots: 1, ai: false, god: true, fog: true });
    await put(page, me!, 27.5, 15.5, 0.2);
    await put(page, viper!, 33.5, 13.2, Math.PI);
    await run(page, "__echo.setAim(31, 14.8)");
    await hold(page, 0.3);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await run(page, `(() => { const r = __echo.game.renderer; r.renderScale = 1; r.resize(true); __echo.camera({ x: 29, y: 14.5, viewHeight: 15 }); })()`);
    await warmUp(page);
    await run(page, "__echo.ext.perf.settle(6000)");
    const presets = pick(process.env.WEATHER_ONLY, PRESETS);
    const rounds = Number(process.env.WEATHER_PERF_ROUNDS ?? 3);
    const results: Record<string, Record<string, number[]>> = {};
    for (let r = 0; r < rounds; r++) {
      for (const preset of presets) {
        await weatherNow(page, preset);
        await run(page, "__echo.game.render()");
        if (r === 0) await snap(`perf-${preset}`);
        const b = JSON.parse((await run(page, `__echo.ext.perf.bench(120).then(JSON.stringify)`)) as string) as {
          gpu: { median: number; medians: Record<string, number> } | null;
        };
        if (!b.gpu) {
          fail("no GPU timer queries");
          return;
        }
        const into = (results[preset] ??= {});
        (into.total ??= []).push(b.gpu.median);
        for (const [pass, ms] of Object.entries(b.gpu.medians)) (into[pass] ??= []).push(ms);
      }
    }
    const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
    for (const [name, passes] of Object.entries(results)) {
      console.log(`[weather] perf ${name}: ${Object.entries(passes).map(([k, v]) => `${k} ${median(v).toFixed(3)} (${v.map((x) => x.toFixed(3)).join("/")})`).join(" · ")}`);
    }
  },

  async "weather-thunder"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true, fog: true });
    await put(page, me!, 27.5, 15.5, 0.2);
    await put(page, viper!, 33.5, 13.2, Math.PI);
    await run(page, "__echo.ext.weather.lightning(false)");
    await run(page, "__echo.setAim(31, 14.8)");
    await warmUp(page);
    for (const time of pick(process.env.WEATHER_TIMES, ["golden", "night"] as const)) {
      await run(page, `__echo.timeOfDay(${js(time)})`);
      await weatherNow(page, "storm");
      await frameAt(page, snap, `${time}-storm-before`, YARD);
      // A strike 600 m off to the north-west: its light comes from there, the shadows fall to the south-east.
      await run(page, "__echo.ext.weather.strike(600, -2.4)");
      await hold(page, 1 / 64);
      await frameAt(page, snap, `${time}-storm-flash`, YARD);
      await frameAt(page, snap, `${time}-storm-flash-close`, CLOSE);
      await hold(page, 5 / 64);
      await frameAt(page, snap, `${time}-storm-flicker`, YARD);
      await hold(page, 0.5);
      await frameAt(page, snap, `${time}-storm-after`, YARD);
      // A far strike: a dimmer flash, low from the east.
      await run(page, "__echo.ext.weather.strike(4200, 0.3)");
      await hold(page, 1 / 64);
      await frameAt(page, snap, `${time}-storm-far-flash`, YARD);
      await hold(page, 1);
    }
  },

  async "weather-perf-ab"(page) {
    const [me] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true, fog: true });
    await put(page, me!, 27.5, 15.5, 0.2);
    await hold(page, 0.3);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await run(page, `(() => { const r = __echo.game.renderer; r.renderScale = 1; r.resize(true); __echo.camera({ x: 29, y: 14.5, viewHeight: 15 }); })()`);
    await warmUp(page);
    await weatherNow(page, "clear");
    // Every weather call out of the scene shader: the scene as it was before the weather round.
    const strip = [
      ["applySnow(m, h.pos, h.n, h.face == 0);", ""],
      ["applySnow(m, h.pos, h.n, true);", ""],
      ["applyBlowing(m, h.pos, h.face == 0, h.ti, true);", ""],
      ["applyBlowing(m, h.pos, true, h.ti, false);", ""],
      ["applyWeatherSurface(m, h.pos, h.n, h.face == 0, h.ti, true);", ""],
      ["applyWeatherSurface(m, h.pos, h.n, true, h.ti, false);", ""],
      ["return applyMist(col, pos);", "return col;"],
      ["return applyMist(col, vec3(p, z));", "return col;"],
      ["spec += col * specLobe(n, H, L, V, gloss);", "spec += col * pow(max(dot(n, H), 0.0), gloss);"],
      ["vec3 spec = uSunCol.rgb * sun * specLobe(n, H, L, V, gloss);", "vec3 spec = uSunCol.rgb * sun * pow(max(dot(n, H), 0.0), gloss);"],
    ];
    const variants = [
      ["as drawn in clear weather", "null"],
      ["with the weather's code", "[]"],
      ["with the weather calls stripped", js(strip)],
    ] as const;
    for (const [, v] of variants) await run(page, `__echo.ext.perf.sceneVariant(${v})`);
    await run(page, "__echo.ext.perf.sceneVariant(null)");
    await run(page, "__echo.ext.perf.settle(6000)");
    const rounds = Number(process.env.WEATHER_PERF_ROUNDS ?? 5);
    const out: Record<string, number[]> = Object.fromEntries(variants.map(([name]) => [name, []]));
    for (let r = 0; r < rounds; r++) {
      for (const [name, v] of variants) {
        await run(page, `__echo.ext.perf.sceneVariant(${v})`);
        const b = JSON.parse((await run(page, `__echo.ext.perf.bench(160).then(JSON.stringify)`)) as string) as { gpu: { medians: Record<string, number> } | null };
        if (!b.gpu) return fail("no GPU timer queries");
        out[name]!.push(b.gpu.medians.scene ?? 0);
      }
    }
    await run(page, "__echo.ext.perf.sceneVariant(null)");
    const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
    for (const [name, v] of Object.entries(out)) console.log(`[weather] scene pass ${name}: median ${median(v).toFixed(3)} ms (${v.map((x) => x.toFixed(3)).join(" / ")})`);
  },

  async "weather-sight"(page, snap) {
    const [me] = await stage(page, { time: "golden", keepBots: 0, ai: false, god: true, fog: true });
    await put(page, me!, 27.5, 15.5, 0.2);
    await warmUp(page);
    await weatherNow(page, "clear");
    await eyeRowCheck(page, "clear");
    for (const i of [0.4, 0.75, 1]) {
      await weatherNow(page, "mist", { intensity: i });
      await eyeRowCheck(page, `mist ${i}`);
      await frameAt(page, snap, `mist-${i}`, null);
    }
    await weatherNow(page, "blizzard");
    await eyeRowCheck(page, "blizzard");
  },

  async "weather-clip"(page) {
    const preset = (process.env.WEATHER_CLIP ?? "rain") as Preset;
    const [me] = await stage(page, { time: (process.env.WEATHER_TIME as "golden" | "night") ?? "golden", keepBots: 1, ai: false, god: true, fog: true });
    await put(page, me!, 24.5, 15.5, 0);
    await warmUp(page);
    await weatherNow(page, preset);
    await play(page, 8, "g.forced = { moveX: t < 4 ? 0.6 : -0.6, moveY: 0 }; g.aimOverride = { x: me.x + 4, y: me.y - 1 };");
  },
};
