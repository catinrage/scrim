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
 *
 * Bots are puppets or stand still, so the stills are the same every run.
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { hold, js, warmUp } from "./effects-kit";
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

/** Set the panel's weather, jump straight to it with its ground, and let a second of it play. */
export async function weatherNow(page: Page, preset: Preset, o: { intensity?: number; ground?: Partial<(typeof GROUND)[Preset]> } = {}): Promise<void> {
  const g = { ...GROUND[preset], ...o.ground };
  await run(
    page,
    `(() => { const w = __echo.ext.weather; const k = ${js(preset)};
      w.set({ weather: k, weatherIntensity: ${o.intensity ?? 0.85}, windStrength: { clear: 2, windy: 9, mist: 0.8, rain: 3.5, storm: 11, snow: 2.5, blizzard: 14 }[k] });
      w.settle(${js(g)}); })()`,
  );
  await hold(page, 1);
}

/** Log the weather's state (mix, ground, the sim's rules). */
export async function logWeather(page: Page, label: string): Promise<void> {
  const s = (await run(page, "JSON.stringify(__echo.ext.weather.state())")) as string;
  console.log(`[weather] ${label}: ${s}`);
}

const pick = <T extends string>(env: string | undefined, all: readonly T[]): T[] => (env ? (env.split(",").filter((x) => (all as readonly string[]).includes(x)) as T[]) : [...all]);

export const WEATHER_SCENARIOS: Scenarios = {
  async weather(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true, fog: true });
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
      }
    }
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
