/**
 * The weather as the world draws it (weather round, world registry, right
 * after the sky so everything after it reads the weather's sky):
 *  - the one wind (sim/weather.ts windAt on the sim's rules, at the frame's
 *    interpolated sim time): the frame's wind and gust, which the palms'
 *    sway, the awnings' flutter, the smoke's frayed rim and the dust read;
 *  - the overcast: the sun dims, shadows blur, the sky turns to cloud and
 *    the eye opens up (client/weather-sky.ts).
 * The Game steps the weather itself (ctx.weather) and pushes its rules into
 * the sim. Debug: `__echo.ext.weather` — set(fields), settle(ground?),
 * state().
 */
import type { WindNow } from "../../sim/weather";
import { windAt } from "../../sim/weather";
import { registerDebug } from "../debug-ext";
import type { SandboxSettings } from "../settings";
import { darkness } from "../sky";
import type { ClientSystem } from "../system";
import type { GroundState, WeatherSettings } from "../weather";
import { gustOf, overcastExposure, overcastSky } from "../weather-sky";

type WeatherFields = Partial<Pick<SandboxSettings, keyof WeatherSettings>>;

export function weatherSystem(): ClientSystem {
  const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
  // The exposure the sky set this frame (it may not set one on a frame drawn before any update: never compound).
  let exposureIn = 1;
  let exposureOut = Number.NaN;
  return {
    name: "weather",
    attach(ctx) {
      registerDebug("weather", {
        /** Change the panel's weather fields (weather, weatherIntensity, windStrength, windFrom); it blends in. */
        set: (fields: WeatherFields) => {
          Object.assign(ctx.settings, fields);
          return { ...fields };
        },
        /** Jump straight to the panel's weather, and set the ground (wet, puddles, snowCover) if given. */
        settle: (ground?: Partial<GroundState>) => {
          ctx.weather.settle(ctx.settings, ground);
          return { mix: { ...ctx.weather.mix }, ground: { ...ctx.weather.ground } };
        },
        state: () => {
          const w = ctx.weather;
          const r = ctx.sim.rules;
          return {
            mix: { ...w.mix },
            target: { ...w.target },
            ground: { ...w.ground },
            dust: w.dust,
            blowingSnow: w.blowingSnow,
            extinction: w.extinction,
            rules: { windX: r.windX, windY: r.windY, visibility: r.visibility, stepHearing: r.stepHearing },
            wind: { ...windAt(r, ctx.sim.state.time) },
          };
        },
      });
    },
    draw(ctx, frame, out) {
      const sky = out.sky;
      windAt(ctx.sim.rules, frame.time, wind);
      sky.windX = wind.x;
      sky.windY = wind.y;
      sky.gust = gustOf(wind.speed);
      const overcast = ctx.weather.mix.overcast;
      if (out.post.exposure !== exposureOut) exposureIn = out.post.exposure;
      if (overcast > 0) {
        overcastSky(sky, overcast);
        out.post.exposure = exposureIn * overcastExposure(overcast, 1 - darkness(ctx.settings.timeOfDay));
      } else out.post.exposure = exposureIn;
      exposureOut = out.post.exposure;
    },
  };
}
