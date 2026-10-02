/**
 * Sun, sky and environment for the frame (world+light track):
 *  - the time of day from the settings (client/sky.ts turns hours into light),
 *    and the moonlight (the sandbox's: a darker night; night vision's tube
 *    amplifies it back, post.nvGain, so it shows the world as under a full moon);
 *  - eye adaptation: stepping from the blazing yard under a roof opens the
 *    eye up over about a second (post.exposure; the sky system owns it);
 *  - heat haze over the sunlit sand at noon (up to HAZE_SHOCKS haze shocks).
 *  - a mode's night eye (client/night-eye.ts): the picture of its night lifted for an eye used to the dark — the
 *    sim's night untouched;
 * Runs first, so later systems can read out.sky.
 */
import { damp } from "../../core/math";
import type { ShockView } from "../../render/frame";
import type { GameMap } from "../../sim/game-map";
import { modeHudOf } from "../looks/mode-huds";
import { applyNightEye, groundLight, nightEyeGain } from "../night-eye";
import { darkness, FULL_MOON, moonScale, moonShare, skyAt, skyExposure } from "../sky";
import type { ClientSystem } from "../system";
import { distToRect, viewRect } from "../world-props";
import { worldStats } from "./world-debug";
import { ownSoldier } from "../../sim/view";

/** Haze shocks the sky may add at noon (of the frame's MAX_SHOCKS; explosions need the rest). */
export const HAZE_SHOCKS = 2;
/** How much a roof over the eye opens the exposure up by day (none at night: under a roof the lanterns do the work). */
const SHADE_BOOST = 0.45;
/** Eye adaptation time constants (1/s): the eye darkens faster than it opens up. */
const ADAPT_TO_LIGHT = 3.2;
const ADAPT_TO_DARK = 1.5;
/** A jump longer than this (m) in one frame is a teleport: the eye adapts at once. */
const TELEPORT = 3;

/** 0..1: how roofed the ground around (x, y) is (a soft 5×5 average), so adaptation eases in at an arcade's mouth. */
export function coverAround(map: GameMap, x: number, y: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  let sum = 0;
  let wsum = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const cx = tx + dx + 0.5 - x;
      const cy = ty + dy + 0.5 - y;
      const w = Math.exp(-(cx * cx + cy * cy) / 1.4);
      wsum += w;
      if (map.isCovered(tx + dx, ty + dy) || (map.isSolid(tx + dx, ty + dy) && map.isCovered(tx, ty))) sum += w;
    }
  }
  return sum / wsum;
}

/** The exposure the eye settles on at an hour, standing in `cover` (0..1) shade. */
export function targetExposure(hours: number, cover: number): number {
  return skyExposure(hours) * (1 + SHADE_BOOST * cover * (1 - darkness(hours)));
}

/** Open, uncovered sand tiles on a coarse grid: where the noon haze may shimmer. */
function hotSpots(map: GameMap): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = 2; y < map.h - 2; y += 5) {
    for (let x = 2; x < map.w - 2; x += 6) {
      let open = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!map.isSolid(x + dx, y + dy) && !map.isCovered(x + dx, y + dy)) open++;
      if (open === 9) out.push({ x: x + 0.5, y: y + 0.5 });
    }
  }
  return out;
}

export function skySystem(): ClientSystem {
  /** This hour's sky under a full moon (scratch): what night vision amplifies a night eye's picture back to. */
  const fullMoon = skyAt(0);
  let adapt = -1;
  let lastX = 0;
  let lastY = 0;
  let spots: { x: number; y: number }[] = [];
  const haze: ShockView[] = Array.from({ length: HAZE_SHOCKS }, () => ({ x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 as const }));
  return {
    name: "sky",
    attach(ctx) {
      spots = hotSpots(ctx.sim.map);
    },
    update(ctx, frame) {
      const me = ownSoldier(ctx.sim, ctx.localId);
      const x = me?.x ?? ctx.camera.x;
      const y = me?.y ?? ctx.camera.y;
      const target = targetExposure(ctx.settings.timeOfDay, coverAround(ctx.sim.map, x, y));
      const jumped = Math.hypot(x - lastX, y - lastY) > TELEPORT;
      lastX = x;
      lastY = y;
      if (adapt < 0 || jumped) adapt = target;
      else adapt = damp(adapt, target, target > adapt ? ADAPT_TO_DARK : ADAPT_TO_LIGHT, frame.realDt);
    },
    draw(ctx, frame, out) {
      const hours = ctx.settings.timeOfDay;
      const sky = skyAt(hours, out.sky, ctx.settings.moonlight);
      // Night vision amplifies a moonless night back to a full moon's picture (glsl/post.ts nightVision).
      out.post.nvGain = 1 / moonScale(hours, ctx.settings.moonlight);
      // The mode's night eye: its night drawn brighter than the sim's moon makes it, and night vision's gain with it.
      const eye = modeHudOf(ctx.sim.state.mode.id).nightEye;
      const night = eye ? moonShare(hours) : 0;
      if (eye && night > 0) {
        applyNightEye(sky, eye, night);
        out.post.nvGain = Math.min(out.post.nvGain, nightEyeGain(groundLight(skyAt(hours, fullMoon, FULL_MOON)), groundLight(sky)));
      }
      const t = frame.time;
      // The wind (sky.windX, windY, gust) is the weather system's: the sim's one wind (systems/weather.ts).
      if (adapt > 0) out.post.exposure = adapt;
      worldStats.exposure = out.post.exposure;
      if (sky.heat <= 0.05 || spots.length === 0) return;
      const cam = ctx.camera.view();
      const view = viewRect(cam.x, cam.y, cam.viewHeight, ctx.aspect());
      const near = spots.filter((s) => distToRect(view, s.x, s.y) === 0);
      near.sort((a, b) => Math.hypot(a.x - cam.x, a.y - cam.y) - Math.hypot(b.x - cam.x, b.y - cam.y));
      for (let i = 0; i < Math.min(HAZE_SHOCKS, near.length); i++) {
        const h = haze[i]!;
        h.x = near[i]!.x;
        h.y = near[i]!.y;
        h.radius = 5;
        h.strength = sky.heat * (0.8 + 0.2 * Math.sin(t * 0.7 + i));
        out.shocks.push(h);
      }
    },
  };
}
