/**
 * Heist Security & Extraction Beacon client visuals (M14):
 *
 * - Draws subtle sweeping security camera sight cones (clipped against walls via `traceTiles`
 *   so cones never bleed through solid geometry) and wall-mounted status LEDs (cyan-green clear,
 *   amber warning, red locked, dim off when fuse box cuts power).
 * - Draws intact breakable glass window shimmers and shattered glass glints.
 * - Highlights extraction zones with a pulsing golden-emerald beacon once loot is carried or secured.
 */
import { AREA, type AreaEntity } from "../../sim/areas/area";
import { EXTRACTION_AREA } from "../../sim/content/areas";
import { CAMERA, WINDOW } from "../../sim/heist/security";
import { heistOf, heistOn } from "../../sim/heist/state";
import { HEIST_OBJECTIVE, type SecurityCamera, type WindowEntity } from "../../sim/heist/types";
import { traceTiles } from "../../sim/hitscan";
import type { Known } from "../../sim/known";
import { planLine } from "../build/ghost";
import { GLOW_KIND, type FrameParticle, type Particles } from "../particles";
import type { ClientContext, ClientSystem } from "../system";

type Rgb = readonly [number, number, number];

const CAM_CLEAR: Rgb = [0.22, 1.35, 1.1];
const CAM_WARN: Rgb = [2.2, 1.45, 0.2];
const CAM_LOCK: Rgb = [2.5, 0.24, 0.16];
const CAM_OFF: Rgb = [0.28, 0.3, 0.34];
const GLASS_INTACT: Rgb = [0.55, 0.95, 1.35];
const GLASS_BROKEN: Rgb = [0.7, 0.9, 1.1];
const BEACON_COLOR: Rgb = [0.32, 2.0, 0.85];
const BEACON_GOLD: Rgb = [2.3, 1.85, 0.4];

const CONE_RAYS = 7;
const RING_SIDES = 28;

const glow: FrameParticle = { x: 0, y: 0, z: 0, size: 0.12, color: [1, 1, 1], alpha: 1, kind: GLOW_KIND.Glow };

function emitGlow(particles: Particles, x: number, y: number, z: number, color: Rgb, size: number, alpha: number): void {
  glow.x = x;
  glow.y = y;
  glow.z = z;
  glow.size = size;
  glow.color = color as [number, number, number];
  glow.alpha = alpha;
  particles.emit(glow);
}

function drawRing(particles: Particles, x: number, y: number, radius: number, color: Rgb, alpha: number, width = 0.022): void {
  let ax = x + radius;
  let ay = y;
  for (let i = 1; i <= RING_SIDES; i++) {
    const a = (i / RING_SIDES) * Math.PI * 2;
    const bx = x + Math.cos(a) * radius;
    const by = y + Math.sin(a) * radius;
    planLine(particles, ax, ay, bx, by, color, alpha, width);
    ax = bx;
    ay = by;
  }
}

function drawCameraCone(ctx: ClientContext, cam: Readonly<SecurityCamera>, time: number): void {
  const ledColor = !cam.powered ? CAM_OFF : cam.lock >= CAMERA.warnAt ? CAM_LOCK : cam.lock > 0 ? CAM_WARN : CAM_CLEAR;
  const blink = !cam.powered ? 0.25 : cam.lock > 0 ? 0.65 + 0.35 * Math.sin(time * 14) : 0.6 + 0.2 * Math.sin(time * 3 + cam.id);
  emitGlow(ctx.glow, cam.x, cam.y, cam.z, ledColor, cam.lock > 0 ? 0.22 : 0.14, blink * 0.85);
  if (!cam.powered) return;

  const map = ctx.sim.map;
  const maxReach = Math.min(cam.range, 9.5);
  const edgeAlpha = cam.lock >= CAMERA.warnAt ? 0.34 : cam.lock > 0 ? 0.26 : 0.14;
  const arcAlpha = edgeAlpha * 0.75;

  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i <= CONE_RAYS; i++) {
    const t = i / CONE_RAYS;
    const a = cam.yaw - cam.arc + t * 2 * cam.arc;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const hit = traceTiles(map, cam.x, cam.y, dx, dy, maxReach);
    const len = hit ? Math.max(0.4, Math.hypot(hit.x - cam.x, hit.y - cam.y) - 0.05) : maxReach;
    const ex = cam.x + dx * len;
    const ey = cam.y + dy * len;
    if (i === 0 || i === CONE_RAYS) {
      planLine(ctx.glow, cam.x, cam.y, ex, ey, ledColor, edgeAlpha, 0.018);
    }
    if (i > 0) {
      planLine(ctx.glow, prevX, prevY, ex, ey, ledColor, arcAlpha, 0.014);
    }
    prevX = ex;
    prevY = ey;
  }
}

function drawWindow(ctx: ClientContext, w: Readonly<Known<WindowEntity>>, time: number): void {
  const perp = w.angle + Math.PI / 2;
  const dx = Math.cos(perp) * 0.42;
  const dy = Math.sin(perp) * 0.42;
  if (!w.broken) {
    const shimmer = 0.26 + 0.08 * Math.sin(time * 2.2 + w.id);
    planLine(ctx.glow, w.x - dx, w.y - dy, w.x + dx, w.y + dy, GLASS_INTACT, shimmer, 0.032);
    emitGlow(ctx.glow, w.x, w.y, 1.05, GLASS_INTACT, 0.14, shimmer * 0.7);
  } else {
    emitGlow(ctx.glow, w.x - dx * 0.6, w.y - dy * 0.6, 0.15, GLASS_BROKEN, 0.07, 0.25);
    emitGlow(ctx.glow, w.x + dx * 0.5, w.y + dy * 0.5, 0.15, GLASS_BROKEN, 0.06, 0.22);
  }
}

function drawExtractionBeacon(ctx: ClientContext, area: Readonly<Known<AreaEntity>>, time: number, urgent: boolean): void {
  const pulse = (time * (urgent ? 1.15 : 0.7) + area.id * 0.3) % 1;
  const ringR = 0.4 + pulse * Math.max(1.2, area.radius);
  const fade = (1 - pulse) * (urgent ? 0.55 : 0.35);
  const col = urgent ? BEACON_GOLD : BEACON_COLOR;
  drawRing(ctx.glow, area.x, area.y, area.radius, BEACON_COLOR, urgent ? 0.42 : 0.28, 0.024);
  drawRing(ctx.glow, area.x, area.y, ringR, col, fade, 0.02);
  emitGlow(ctx.glow, area.x, area.y, 0.55 + pulse * 1.4, col, 0.42, fade * 0.9);
}

export function heistSecuritySystem(): ClientSystem {
  return {
    name: "heist-security",
    draw(ctx, frame) {
      // Breakable glass windows (drawn in any mode that places them).
      for (const w of ctx.sim.world.all(WINDOW)) {
        drawWindow(ctx, w, frame.time);
      }
      const st = heistOf(ctx.sim.state);
      if (!st) return;
      // Sweeping security cameras.
      if (st.cameras && st.cameras.length > 0) {
        for (const cam of st.cameras) drawCameraCone(ctx, cam, frame.time);
      }
      // Extraction zone beacon highlight once loot is carried or secured.
      if (heistOn(st) && (st.objective === HEIST_OBJECTIVE.Out || st.secured > 0)) {
        const urgent = st.secured > 0;
        for (const a of ctx.sim.world.all(AREA)) {
          if (a.def === EXTRACTION_AREA.id) drawExtractionBeacon(ctx, a, frame.time, urgent);
        }
      }
    },
  };
}
