/**
 * A tripwire's laser (ROADMAP Phase 5: "the beam is visible: faint by day;
 * bright at night; glowing in smoke, dust and mist"): a thin red line from
 * the box's lens across the corridor to where it strikes the far wall (the
 * sim's beam: its length along the wall's normal) — or the first body that
 * stands in it (sim/deployables/triggers.ts `beamCut`, the bodies where the
 * picture has them) —, and the dot it paints there.
 *
 * - Its core is an emissive streak drawn over the scene (the lit tracer
 *   core), barely there in daylight and glowing at night; a soft glow line
 *   over it blooms in the dark.
 * - Where it passes through smoke (the sim's clouds: their extent and flood),
 *   mist or blowing dust, the haze catches it: soft red glows along it, as
 *   thick as the haze.
 * - The dot on the far wall (or on whoever is in the way) flickers a little (speckle); at night it lights
 *   the wall round it.
 * An enemy's beam the eye cannot see at either end is not drawn.
 */
import { areaExtent } from "../../sim/areas/area";
import { floodsPoint } from "../../sim/areas/flood";
import type { MineEntity } from "../../sim/deployables/mine";
import { beamCut, type BeamCut, type BodyPlace } from "../../sim/deployables/triggers";
import { friendly } from "../../sim/teams/teams";
import type { MineLook } from "../looks";
import { GLOW_KIND, type FrameParticle } from "../particles";
import { darkness } from "../sky";
import type { ClientContext, FrameInfo } from "../system";
import type { Known, KnownEntity, KnownSoldier } from "../../sim/known";
import type { Pose } from "../interpolate";
import { ownSoldier } from "../../sim/view";

/** The lens's height and reach out of the box over its mount point (m, life size: the model's laser housing). */
const LENS = { z: 0.052, out: 0.052 } as const;
/**
 * The beam is a chain of glow streaks (glsl/particles.ts kind 3: flat along 60 % of their half length, fading to
 * nothing at their ends), centres 1.6 half lengths apart so the fades of neighbours add up to an even line; the
 * first and last are pulled in so the line is whole from the lens to the wall and stops there. About SEG m apart.
 */
const SEG = 0.55;
const MAX_SEGS = 24;
/** Haze along the beam: soft glows `size` m across, `step` m apart (at most `most`), where smoke, mist or dust catch it. */
const HAZE = { size: 0.2, step: 0.12, most: 64 } as const;
/** How much of the haze the weather's mist and dust make (the smoke's is its density). */
const WEATHER_HAZE = { mist: 0.55, dust: 0.45 } as const;

const streak: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Streak };
const dot: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Glow };
const side = { id: -1, team: -1 };
const cloud = { radius: 0, density: 0 };
const cut: BeamCut = { id: -1, t: 0 };
const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };

/** Draw mine `m`'s beam (armed, with a beam) as its look says, cut by the first body in it as this frame has them; `frame.time` flickers its dot. */
export function drawBeam(ctx: ClientContext, frame: FrameInfo, m: Known<MineEntity>, look: MineLook): void {
  const beam = look.beam;
  if (!beam) return;
  const s = look.scale;
  const x0 = m.x + m.nx * LENS.out * s;
  const y0 = m.y + m.ny * LENS.out * s;
  const z = m.z + LENS.z * s;
  const placed = (body: KnownSoldier | KnownEntity, at: BodyPlace): void => {
    const z = "kind" in body ? body.z : body.crouch;
    frame.interp.pose(body.id, at.x, at.y, z, at.angle, frame.alpha, pose);
    at.x = pose.x;
    at.y = pose.y;
    at.angle = pose.angle;
  };
  const len = Math.max(0, beamCut(ctx.sim.world, m, cut, placed).t - LENS.out * s);
  if (len <= 0.05) return;
  const x1 = x0 + m.nx * len;
  const y1 = y0 + m.ny * len;
  if (!seen(ctx, m, x0, y0, x1, y1, z)) return;
  laserBeam(ctx, x0, y0, m.nx, m.ny, len, z, beam, frame.time, m.id);
}

/** A laser's line as it is seen: its colour (HDR), its half width (m), how bright by day and by night, how much haze catches it. */
export type LaserLook = NonNullable<MineLook["beam"]>;

/**
 * A laser's line from (x0, y0), `z` up, along the unit (nx, ny) for `len` m, and the dot where it ends (appended:
 * a sentry's aim laser is the same light, client/build/draw-sentry.ts): the core, its glow, the dot speckling
 * (`time`, `seed`), and the haze that catches it. Whether the eye may see it is the caller's.
 */
export function laserBeam(ctx: ClientContext, x0: number, y0: number, nx: number, ny: number, len: number, z: number, beam: LaserLook, time: number, seed: number): void {
  const x1 = x0 + nx * len;
  const y1 = y0 + ny * len;
  const dark = darkness(ctx.settings.timeOfDay);
  const bright = beam.day + (beam.night - beam.day) * dark;
  const c = beam.color;
  // The core, thin and even from the lens to the wall; its glow, blooming at night. In smoke the haze carries it
  // (a streak in smoke is scattered into a blob: the veil, glsl/smoke-veil.ts).
  const clear = hazy(ctx) ? clearAt : null;
  chain(ctx, x0, y0, nx, ny, len, z, beam.width, c, bright, clear);
  chain(ctx, x0, y0, nx, ny, len, z, beam.width * 4, c, 0.05 + 0.3 * dark, clear);
  // The dot on the far wall, speckling.
  const flick = 0.8 + 0.2 * Math.sin(time * 37 + seed) * Math.sin(time * 23.7);
  set(dot, x1 - nx * 0.01, y1 - ny * 0.01, z, 0.04 + 0.02 * dark, c, (0.6 + 1.2 * dark) * flick, 1);
  ctx.glow.emit(dot);
  set(dot, x1 - nx * 0.01, y1 - ny * 0.01, z, 0.15, c, (0.1 + 0.35 * dark) * flick, 1);
  ctx.glow.emit(dot);
  // Where smoke, mist or blowing dust catch it: a soft glow along it, as thick as the haze.
  const k = beam.haze * (0.35 + 0.65 * dark);
  if (k > 0 && clear) glowAlong(ctx, x0, y0, nx, ny, len, z, c, 0.09 * k);
}

/** Soft glows close together along the beam where it passes through haze, as bright as the haze is thick. */
function glowAlong(ctx: ClientContext, x0: number, y0: number, nx: number, ny: number, len: number, z: number, c: readonly number[], k: number): void {
  const n = Math.min(HAZE.most, Math.max(2, Math.ceil(len / HAZE.step)));
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * len;
    const x = x0 + nx * t;
    const y = y0 + ny * t;
    const h = hazeAt(ctx, x, y);
    if (h <= 0.02) continue;
    set(dot, x, y, z + 0.02, HAZE.size * (0.75 + 0.35 * Math.min(1, h)), c, k * h, 1);
    ctx.glow.emit(dot);
  }
}

/** How much of the beam's core shows at (x, y): less the thicker the haze (the haze glows instead). */
const clearAt = (ctx: ClientContext, x: number, y: number): number => Math.max(0.25, 1 - 0.55 * hazeAt(ctx, x, y));

/**
 * Overlapping streaks from (x0, y0) along (nx, ny) for `len` m at height `z`: half width `width`, colour `c` × `k`
 * (× `at(x, y)` at each streak's middle, when given: nothing where it is 0).
 */
function chain(ctx: ClientContext, x0: number, y0: number, nx: number, ny: number, len: number, z: number, width: number, c: readonly number[], k: number, at: ((ctx: ClientContext, x: number, y: number) => number) | null): void {
  const n = Math.min(MAX_SEGS, Math.max(1, Math.ceil(len / SEG)));
  // Half length h: n gaps of 1.6 h, and 0.6 h at each end (each end streak's flat part reaching the end).
  const h = len / (1.6 * n + 1.2);
  streak.dirX = nx;
  streak.dirY = ny;
  // Its quad reaches (1 + stretch) × size along the streak: `h` each way.
  streak.stretch = Math.max(0, h / width - 1);
  for (let i = 0; i <= n; i++) {
    const t = 0.6 * h + i * 1.6 * h;
    const x = x0 + nx * t;
    const y = y0 + ny * t;
    const w = at ? at(ctx, x, y) : 1;
    if (w <= 0.01) continue;
    set(streak, x, y, z, width, c, k * w, 1);
    ctx.glow.emit(streak);
  }
}

/** Is there any haze about: mist, blowing dust, or a smoke cloud? */
function hazy(ctx: ClientContext): boolean {
  return weatherHaze(ctx) > 0.01 || ctx.sim.world.sightBlockers().length > 0;
}

const weatherHaze = (ctx: ClientContext): number => WEATHER_HAZE.mist * ctx.weather.mix.mist + WEATHER_HAZE.dust * ctx.weather.dust;

/** How much haze is at (x, y): the weather's, and the smoke of every cloud whose flood holds the point. */
function hazeAt(ctx: ClientContext, x: number, y: number): number {
  let haze = weatherHaze(ctx);
  for (const a of ctx.sim.world.sightBlockers()) {
    areaExtent(a, cloud);
    if (cloud.density > 0 && Math.hypot(x - a.x, y - a.y) < cloud.radius && floodsPoint(a.flood, x, y)) haze += cloud.density * 1.4;
  }
  return Math.min(1.6, haze);
}

/** An enemy's beam is drawn only where the local eye sees one of its ends (its lens or its dot). */
function seen(ctx: ClientContext, m: Known<MineEntity>, x0: number, y0: number, x1: number, y1: number, z: number): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled) return true;
  const me = ownSoldier(ctx.sim, ctx.localId);
  side.id = m.owner;
  side.team = m.team;
  if (!me || friendly(ctx.sim.state, me, side)) return true;
  return vis.canSee(x0, y0, z) || vis.canSee(x1, y1, z) || vis.canSee((x0 + x1) / 2, (y0 + y1) / 2, z);
}

/** Each scratch particle's own colour (FrameParticle's is read-only to the particles; emit copies it). */
const COLORS = new Map<FrameParticle, [number, number, number]>();

function set(p: FrameParticle, x: number, y: number, z: number, size: number, c: readonly number[], k: number, alpha: number): void {
  p.x = x;
  p.y = y;
  p.z = z;
  p.size = size;
  let col = COLORS.get(p);
  if (!col) {
    col = [0, 0, 0];
    COLORS.set(p, col);
    p.color = col;
  }
  col[0] = c[0]! * k;
  col[1] = c[1]! * k;
  col[2] = c[2]! * k;
  p.alpha = alpha;
}
