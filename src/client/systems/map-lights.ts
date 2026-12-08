/**
 * Lamps carried by map props (world+light track): lanterns hanging in the
 * arcade (steady, with a slight warm flicker; weaker by day, so the arcade
 * stays shade with warm pools under each lantern), tired lamps in the tunnel
 * (dimmer, with dips), bulkheads on outside walls (a lantern's light, hung
 * out from the wall), and the yard's floodlight (a cone that switches on
 * as the sun gets low). Every lamp casts shadows through its occlusion row.
 * Lamps whose light cannot reach the view are culled here; the FrameBuilder
 * then budgets all lights to MAX_LIGHTS (flashes and explosions win).
 *
 * Whether a lamp burns is the sim's (sim/lamps/lamps.ts: its switch, its
 * fuse box): one that is off gives no light — its pool goes — and one that
 * comes back on stutters first (client/lamp-power.ts, stepped here once a
 * frame; the props' bulbs read the same).
 */
import type { RGB } from "../../core/math";
import { smoothstep } from "../../core/math";
import { LIGHT_FALLOFF } from "../../render/frame-uniforms";
import { FLOOD_CONE } from "../../sim/lamps/lamps";
import { BULKHEAD_OUT, PROP_INFO, STREET_ARM, type PropPlacement } from "../../sim/map-types";
import type { LightInput } from "../frame-builder";
import { lampPower } from "../lamp-power";
import { darkness, sunElevation } from "../sky";
import type { ClientSystem } from "../system";
import { distToRect, lampFlicker, viewRect, type ViewRect } from "../world-props";
import { worldStats } from "./world-debug";

/** Brightness of each kind of lamp (× its PROP_INFO colour); the floodlight's and the street lamp's at full night. */
export const LAMP_POWER = { lantern: 2.6, tiredLantern: 1.9, floodlight: 14, street: 11 } as const;
/** A tunnel lantern is placed smaller (scale < 1): it is old and tired. */
const TIRED_SCALE = 0.95;
/**
 * A floodlight's cone: the sim's (sim/lamps/lamps.ts FLOOD_CONE: pitched down from its pole's top, its soft edge
 * core/light-cone.ts's) — so a body lit by the dark rule stands where the floor is drawn lit.
 */
const FLOOD_LEVEL = Math.cos(FLOOD_CONE.pitch);
const FLOOD_COS = { inner: Math.cos(FLOOD_CONE.inner), outer: Math.cos(FLOOD_CONE.outer) } as const;
/** Share of the floodlight's power while the sun is still up (golden hour): on, but no match for the sun. */
const FLOOD_DAY_POWER = 0.15;

/**
 * How much the floodlights are on at an hour (0..1): off in full sun, on
 * from golden hour (the sun below ~26°) through the night to dawn. The moon
 * rides high, so night is told by darkness(), not by the elevation.
 */
export function floodlightsOn(hours: number): number {
  const elevation = sunElevation(hours);
  return Math.max(darkness(hours), 1 - smoothstep(26, 40, elevation));
}

/** Share of a lantern's night power it gives while the sun is up: by day the arcade stays shade, with warm pools. */
const LANTERN_DAY_POWER = 0.4;

/** The lanterns' power at an hour, as a share of their LAMP_POWER. */
export function lanternPower(hours: number): number {
  return LANTERN_DAY_POWER + (1 - LANTERN_DAY_POWER) * darkness(hours);
}

/**
 * An arcade lantern's light at full night: it carries less far (× its
 * PROP_INFO radius), falls off faster (the distance² falloff, LIGHT_FALLOFF by
 * day) and burns hotter close in (× its power), so the pools under the
 * lanterns stand apart with floor between them darker than by day, and a
 * muzzle flash visibly lights the room (PLAN §3 "Night"; the pools overlapped
 * at 4.6 m, four tiles apart). By day the arcade keeps its shade with warm
 * pools. The tunnel's tired lamps keep their own reach.
 */
export const LANTERN_NIGHT = { reach: 0.76, falloff: 1.1, gain: 1.8 } as const;

/** A lantern's reach, falloff and gain at an hour (day → LANTERN_NIGHT with the darkness). */
export function lanternShape(hours: number): { reach: number; falloff: number; gain: number } {
  const d = darkness(hours);
  return {
    reach: 1 + (LANTERN_NIGHT.reach - 1) * d,
    falloff: LIGHT_FALLOFF + (LANTERN_NIGHT.falloff - LIGHT_FALLOFF) * d,
    gain: 1 + (LANTERN_NIGHT.gain - 1) * d,
  };
}

/** The floodlights' power at an hour, as a share of LAMP_POWER.floodlight. */
export function floodlightPower(hours: number): number {
  return floodlightsOn(hours) * (FLOOD_DAY_POWER + (1 - FLOOD_DAY_POWER) * darkness(hours));
}

const scaled = (c: readonly [number, number, number], k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Below this share of its light a lamp is dark: no light request for it. */
const DARK = 0.004;

/**
 * The lamps lit at `hours` and `time` whose light reaches `view`, as light
 * requests (appended to `out`). `power`: how much of its light each gives now
 * (0: switched off or cut — none at all; the stutter of one coming on;
 * client/lamp-power.ts), every lamp whole when absent.
 */
export function lampLights(
  props: readonly PropPlacement[],
  hours: number,
  time: number,
  view: ViewRect,
  out: LightInput[] = [],
  also: readonly ViewRect[] = NO_RECTS,
  power?: (p: PropPlacement) => number,
): LightInput[] {
  // Out of reach of the view — and of any other view the frame draws (`also`: portals' windows, client/sub-views.ts).
  const far = (x: number, y: number, reach: number): boolean => distToRect(view, x, y) > reach && also.every((r) => distToRect(r, x, y) > reach);
  const flood = floodlightPower(hours);
  const lantern = lanternPower(hours);
  const shape = lanternShape(hours);
  for (const p of props) {
    const light = PROP_INFO[p.kind].light;
    if (!light) continue;
    // Switched off, or its power cut: no light at all (the sim's lamps: nobody stands lit in a dead lamp's pool).
    const on = power ? power(p) : 1;
    if (on <= DARK) continue;
    const isFlood = p.kind === "floodlight";
    if (p.kind === "streetlight") {
      // Street lamps come on with the floodlights, dimly while the sun is still up.
      if (flood <= 0.01) continue;
      const radius = light.radius * p.scale;
      if (far(p.x, p.y, radius + STREET_ARM)) continue;
      const k = LAMP_POWER.street * flood * on * lampFlicker(time * 0.3, p.seed, false);
      out.push({ x: p.x + Math.cos(p.rot) * STREET_ARM * p.scale, y: p.y + Math.sin(p.rot) * STREET_ARM * p.scale, z: light.height * p.scale, color: scaled(light.color, k), radius, shadows: true, scenery: true });
      continue;
    }
    const tired = p.scale < TIRED_SCALE;
    // The arcade's lanterns take the night shape; the tunnel's tired lamps already leave dark stretches.
    const night = !isFlood && !tired;
    const radius = light.radius * Math.max(p.scale, 0.8) * (night ? shape.reach : 1);
    if (far(p.x, p.y, radius)) continue;
    if (isFlood) {
      if (flood <= 0.01) continue;
      const k = LAMP_POWER.floodlight * flood * on * lampFlicker(time * 0.2, p.seed, false);
      out.push({
        x: p.x + Math.cos(p.rot) * 0.35,
        y: p.y + Math.sin(p.rot) * 0.35,
        z: light.height,
        color: scaled(light.color, k),
        radius: radius * 1.2,
        cone: { x: Math.cos(p.rot) * FLOOD_LEVEL, y: Math.sin(p.rot) * FLOOD_LEVEL, inner: FLOOD_COS.inner, outer: FLOOD_COS.outer },
        shadows: true,
        scenery: true,
      });
      continue;
    }
    const k = (tired ? LAMP_POWER.tiredLantern : LAMP_POWER.lantern * shape.gain) * lantern * on * lampFlicker(time, p.seed, tired);
    // A bulkhead burns as a lantern does, out from the wall it hangs on (sim/lamps/lamps.ts: where the dark rule has it).
    const hung = p.kind === "bulkhead" ? BULKHEAD_OUT : 0;
    out.push({ x: p.x + Math.cos(p.rot) * hung, y: p.y + Math.sin(p.rot) * hung, z: light.height, color: scaled(light.color, k), radius, shadows: true, falloff: night ? shape.falloff : LIGHT_FALLOFF, scenery: true });
  }
  return out;
}

const NO_RECTS: readonly ViewRect[] = [];

export function mapLightsSystem(): ClientSystem {
  const scratch: LightInput[] = [];
  let off: (() => void) | null = null;
  return {
    name: "map-lights",
    attach(ctx) {
      // A restart: every lamp as the sim has it again, steady (no stutter for what the reset lit).
      off = ctx.sim.events.on("reset", () => lampPower(ctx.sim).reset());
    },
    update(ctx, frame) {
      // The sim's lamps, eased for the eye: this frame's power of each (the props' bulbs read it too).
      lampPower(ctx.sim).follow(ctx.sim, frame.time);
    },
    draw(ctx, frame, out) {
      const cam = ctx.camera.view();
      const view = viewRect(cam.x, cam.y, cam.viewHeight, ctx.aspect(), 1);
      const power = lampPower(ctx.sim);
      scratch.length = 0;
      for (const l of lampLights(ctx.sim.map.data.props, ctx.settings.timeOfDay, frame.time, view, scratch, ctx.subViews?.rects, (p) => power.ofProp(p.id))) out.lights.add(l);
      worldStats.lamps = scratch.length;
    },
    dispose() {
      off?.();
      off = null;
    },
  };
}
