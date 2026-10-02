/**
 * The weather as the world draws it (weather round, world registry, right
 * after the sky so everything after it reads the weather's sky):
 *  - the one wind (sim/weather.ts windAt on the sim's rules, at the frame's
 *    interpolated sim time): the frame's wind and gust, which the palms'
 *    sway, the awnings' flutter, the smoke's frayed rim and the dust read;
 *  - the overcast: the sun dims, shadows blur, the sky turns to cloud and
 *    the eye opens up (client/weather-sky.ts);
 *  - lightning: while a strike flashes it is the sun, from its side;
 *  - the roofs' drips (./weather-drips.ts), and the frame's WeatherView: the
 *    mix, the ground, the sight, the mist's and sand's drift, and how many
 *    drops, splashes and flakes the weather pass draws (PRECIP_BUDGET by
 *    graphics quality).
 * The weather itself is the sim's (sim/environment.ts: eased tick by tick,
 * its rules written there); ctx.weather presents it. Debug:
 * `__scrim.ext.weather` — set(fields), settle(ground?), strike(distance?,
 * angle?), lightning(auto), state().
 */
import { Rng } from "../../core/rng";
import type { WindNow } from "../../sim/weather";
import { windAt } from "../../sim/weather";
import { registerDebug } from "../debug-ext";
import { flashGain } from "../post";
import type { SandboxSettings } from "../settings";
import { darkness } from "../sky";
import type { ClientSystem } from "../system";
import { eyeSight } from "../visibility";
import { PRECIP_BUDGET, type GroundState, type WeatherSettings, type WeatherState } from "../weather";
import type { WeatherView } from "../../render/frame";
import { gustOf, lightningSky, overcastExposure, overcastSky } from "../weather-sky";
import { viewRect } from "../world-props";
import { DRAIN_SHARE, RoofDrips } from "./weather-drips";

type WeatherFields = Partial<Pick<SandboxSettings, keyof WeatherSettings>>;

/** The mist's banks drift at this share of the wind (low air is slower), the blowing sand and snow at about the wind's speed. */
const MIST_DRIFT = 0.55;
const SAND_DRIFT = 1.1;

export function weatherSystem(): ClientSystem {
  const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
  const rng = new Rng(0x7a1d5);
  let drips: RoofDrips | null = null;
  /** The wind integrated over game time (m): where the mist's and the blowing sand's patterns have drifted to. */
  const drift = { mistX: 0, mistY: 0, sandX: 0, sandY: 0 };
  // The exposure the sky set this frame (it may not set one on a frame drawn before any update: never compound).
  let exposureIn = 1;
  let exposureOut = Number.NaN;
  return {
    name: "weather",
    attach(ctx) {
      drips = new RoofDrips(ctx.sim.map);
      ctx.sim.events.on("reset", () => {
        drips?.clear();
        ctx.weather.lightning.clear();
      });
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
        /** A lightning strike now, `distance` m off toward `angle` (world, radians), or at random. */
        strike: (distance?: number, angle?: number) => ({ ...ctx.weather.lightning.strike(distance, angle) }),
        /** Let strikes come by themselves in a storm (true, the default) or only by hand (false: stills stay the same every run). */
        lightning: (auto: boolean) => (ctx.weather.lightning.auto = auto),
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
    update(ctx, frame) {
      if (frame.dt <= 0) return;
      windAt(ctx.sim.rules, frame.time, wind);
      drift.mistX += wind.x * MIST_DRIFT * frame.dt;
      drift.mistY += wind.y * MIST_DRIFT * frame.dt;
      drift.sandX += wind.x * SAND_DRIFT * frame.dt;
      drift.sandY += wind.y * SAND_DRIFT * frame.dt;
      // Rain runs off the roofs, and they keep dripping a while after it stops.
      const rain = ctx.weather.mix.rain;
      if (drips) {
        const cam = ctx.camera.view();
        drips.update(ctx.lit, rng, frame.dt, Math.max(rain, ctx.weather.drain * DRAIN_SHARE), wind.x, wind.y, viewRect(cam.x, cam.y, cam.viewHeight, ctx.aspect(), 1));
      }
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
      // Lightning: while a strike flashes it is the light of the world, from its side (client/weather-sky.ts).
      // (Dimmer with the player's weaker flashes: the strike still lights the world, without the glare.)
      const { amount: struck, strike } = ctx.weather.lightning.flash();
      const amount = struck * flashGain(ctx.settings);
      if (strike && amount > 0.004) lightningSky(sky, amount, strike.angle, strike.elevation, darkness(ctx.settings.timeOfDay), strike.distance);
      fillView(out.weather, ctx.weather, eyeSight(ctx.sim.rules), drift);
      const v = out.weather;
      v.flash = amount;
      if (strike) {
        const c = Math.cos(strike.elevation);
        v.flashDirX = Math.cos(strike.angle) * c;
        v.flashDirY = Math.sin(strike.angle) * c;
        v.flashDirZ = Math.sin(strike.elevation);
      }
      const budget = PRECIP_BUDGET[ctx.settings.weatherDetail] ?? PRECIP_BUDGET.high;
      out.weather.drops = Math.round(budget.drops * ctx.weather.mix.rain);
      out.weather.splashes = Math.round(budget.splashes * ctx.weather.mix.rain);
      out.weather.flakes = Math.round(budget.flakes * Math.min(1, ctx.weather.mix.snow * (1 + 0.35 * ctx.weather.blowingSnow)));
    },
  };
}

/** The renderer's weather for this frame (no allocation). */
function fillView(v: WeatherView, w: WeatherState, sight: number, drift: { mistX: number; mistY: number; sandX: number; sandY: number }): void {
  const m = w.mix;
  const g = w.ground;
  v.rain = m.rain;
  v.snow = m.snow;
  v.mist = m.mist;
  v.storm = m.storm;
  v.extinction = w.extinction;
  v.wet = g.wet;
  v.puddles = g.puddles;
  v.snowCover = g.snowCover;
  v.sight = sight;
  v.dust = w.dust;
  v.blowingSnow = w.blowingSnow;
  v.overcast = m.overcast;
  v.mistDriftX = drift.mistX;
  v.mistDriftY = drift.mistY;
  v.sandDriftX = drift.sandX;
  v.sandDriftY = drift.sandY;
}
