/**
 * A column of smoke rising off an area (a burning pool's, a flare's; its
 * numbers a PlumeLook, client/looks/area-looks.ts): puffs drawn every frame
 * (lit Smoke, lit as smoke is), each a life of its own — it leaves the area
 * somewhere fresh every life, rises, swells, drifts downwind and wanders a
 * little across the wind, and fades. Placed from the clock, it keeps no
 * particles, and it is drawn after the area's flames, so it veils them as
 * smoke over a fire does.
 *
 * It never drifts through a wall: a puff's drift stops short of the first
 * wall (or tall block) on its way from where it left — it climbs the wall's
 * face instead — and its quad is cut at the wall (glsl/wall-cut.ts).
 *
 * Over a fire (`PlumeExtras`): where rain falls on it, it turns to pale steam; at night, low over the flames, its
 * underside glows with their light (a warm glow under each low puff: smoke lit from below).
 */
import { hash2 } from "../../core/rng";
import type { AreaEntity } from "../../sim/areas/area";
import { TILES_ONLY, traceLine } from "../../sim/hitscan";
import type { WindNow } from "../../sim/weather";
import type { PlumeLook } from "../looks/area-looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { floodSoft } from "../smoke-flood";
import type { AreaEnv } from "./area-env";
import type { Known } from "../../sim/known";

const TAU = Math.PI * 2;
/** The height (m over the floor) a drift is traced at: over low cover, into walls and tall blocks. */
const TRACE_Z = 1.3;
/** How far short of a wall's face a puff's drift stops (m). */
const WALL_GAP = 0.35;
/** A puff leaves only where the area's look is at least this whole (clear of a wall's soft cut). */
const ON_FLOOD = 0.3;

const puff: FrameParticle & { color: [number, number, number] } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 0, kind: LIT_KIND.Smoke, seed: 0 };
const under: FrameParticle & { color: [number, number, number] } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Glow, seed: 0.5 };

/** What a plume over a fire adds (drawPlume): steam where rain falls on it, the flames' glow under it at night. */
export interface PlumeExtras {
  /** 0..1: how wet the fire is (rain on it, a soaked ground): its smoke turns toward `steam`, paler and thicker. */
  wet: number;
  steam: readonly [number, number, number];
  /** The light under it (HDR, at night; × the area's darkness): its low puffs glow so; zero: none. */
  glow: readonly [number, number, number];
  /** How dark the frame is (0 day .. 1 night). */
  dark: number;
}
/** Up to this share of its rise a puff glows from the flames under it. */
const GLOW_RISE = 0.4;

const lerp = (r: readonly [number, number], t: number): number => r[0] + (r[1] - r[0]) * t;
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Area a's plume this frame: its puffs leaving within `spread` m of its heart, over the floor at `ground`, as
 * thick as `s` (0..1: how hard it burns) on the wind `wind`. How many it drew.
 */
export function drawPlume(env: AreaEnv, a: Known<AreaEntity>, P: PlumeLook, spread: number, s: number, ground: number, wind: WindNow, fx?: PlumeExtras): number {
  const { ctx, time } = env;
  const map = ctx.sim.map;
  const speed = Math.hypot(wind.x, wind.y);
  const wx = speed > 1e-6 ? wind.x / speed : 1;
  const wy = speed > 1e-6 ? wind.y / speed : 0;
  const n = Math.max(1, Math.round(P.puffs * (0.4 + 0.6 * s)));
  let drawn = 0;
  for (let i = 0; i < n; i++) {
    const period = lerp(P.life, hash2(a.id, i, 41));
    const clock = time / period + hash2(a.id, i, 42);
    const life = Math.floor(clock);
    const u = clock - life;
    const h = a.id * 97 + i;
    const ang = hash2(h, life, 43) * TAU;
    const rr = spread * Math.sqrt(hash2(h, life, 44));
    const x0 = a.x + Math.cos(ang) * rr;
    const y0 = a.y + Math.sin(ang) * rr;
    if (floodSoft(a.flood, x0, y0) <= ON_FLOOD) continue;
    // Downwind, and wandering across it; stopped short of a wall on the way.
    const age = u * period;
    const along = speed * P.drift * age;
    const across = (hash2(h, life, 45) - 0.5) * P.wander * age;
    const vx = wx * along - wy * across;
    const vy = wy * along + wx * across;
    const len = Math.hypot(vx, vy);
    let k = 1;
    if (len > 0.02) {
      const hit = traceLine(map, x0, y0, TRACE_Z, vx / len, vy / len, 0, len + WALL_GAP, TILES_ONLY);
      if (hit) k = Math.max(0, hit.t - WALL_GAP) / len;
    }
    puff.x = x0 + vx * k;
    puff.y = y0 + vy * k;
    puff.z = ground + P.from + P.rise * age * (1 - 0.25 * u);
    puff.size = lerp(P.size, Math.sqrt(u));
    const c = 0.85 + 0.35 * hash2(h, life, 46);
    const w = fx ? fx.wet : 0;
    puff.color[0] = (P.color[0] + (w > 0 ? (fx!.steam[0] - P.color[0]) * w : 0)) * c;
    puff.color[1] = (P.color[1] + (w > 0 ? (fx!.steam[1] - P.color[1]) * w : 0)) * c;
    puff.color[2] = (P.color[2] + (w > 0 ? (fx!.steam[2] - P.color[2]) * w : 0)) * c;
    puff.alpha = P.alpha * (0.35 + 0.65 * s) * (1 + 0.3 * w) * smoothstep(0, 0.12, u) * (1 - smoothstep(0.45, 1, u));
    puff.seed = hash2(h, life, 47);
    ctx.lit.emit(puff);
    drawn++;
    // At night, low over the flames, the puff's underside glows with their light.
    const g = fx && fx.dark > 0.05 && u < GLOW_RISE ? 0.6 * fx.dark * s * (1 - u / GLOW_RISE) * puff.alpha : 0;
    if (g > 0.01) {
      under.x = puff.x;
      under.y = puff.y;
      under.z = puff.z - puff.size * 0.3;
      under.size = puff.size * 0.8;
      under.color[0] = fx!.glow[0] * g;
      under.color[1] = fx!.glow[1] * g;
      under.color[2] = fx!.glow[2] * g;
      ctx.glow.emit(under);
      drawn++;
    }
  }
  return drawn;
}
