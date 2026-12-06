/**
 * Work drawers for batch 4 (remainder) and batch 5 buildings (client/build/drawers.ts):
 *
 * - **smokestack** (Smoke Stack): amber burner glow + billowing stack-head puff burst and ghost cloud ring.
 * - **respawn** (Respawn Beacon): calm cyan-green ready pulse / amber danger or cooldown glow + spawn flash ring.
 * - **ward** (Rune Ward): luminous blue-violet runic ground ring with rotating arcane rune ticks and crystal glow.
 * - **mirror** (Sun Mirror): warm golden focused daylight cone clipped against walls (`traceTiles`) and dynamic light.
 * - **obelisk** (Bone Obelisk): eerie soul-emerald spire aura and expanding pulse wave on each cadence drain/bolster.
 */
import type { MirrorWork, ObeliskWork, RespawnWork, SmokeStackWork, WardWork } from "../../sim/build/types";
import type { MirrorState } from "../../sim/build/work-mirror";
import type { ObeliskState } from "../../sim/build/work-obelisk";
import type { RespawnState } from "../../sim/build/work-respawn";
import type { SmokeStackState } from "../../sim/build/work-smokestack";
import type { WardState } from "../../sim/build/work-ward";
import { traceTiles } from "../../sim/hitscan";
import { GLOW_KIND, type FrameParticle, type Particles } from "../particles";
import { planLine } from "./ghost";
import type { WorkDrawer } from "./view";

type Rgb = readonly [number, number, number];

const RING_SIDES = 36;
const AMBER: Rgb = [2.4, 1.35, 0.25];
const BEACON_READY: Rgb = [0.25, 1.85, 2.2];
const BEACON_WARN: Rgb = [2.3, 1.25, 0.2];
const WARD_BLUE: Rgb = [0.45, 0.95, 2.4];
const WARD_GILT: Rgb = [2.2, 1.75, 0.55];
const SUN_GOLD: Rgb = [2.8, 2.35, 1.15];
const SOUL_GREEN: Rgb = [0.35, 2.5, 0.95];

const glow: FrameParticle = { x: 0, y: 0, z: 0, size: 0.14, color: [1, 1, 1], alpha: 1, kind: GLOW_KIND.Glow };

function drawRing(particles: Particles, x: number, y: number, radius: number, color: Rgb, alpha: number, width = 0.018): void {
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

function emitGlow(particles: Particles, x: number, y: number, z: number, color: Rgb, size: number, alpha: number): void {
  glow.x = x;
  glow.y = y;
  glow.z = z;
  glow.size = size;
  glow.color = color as [number, number, number];
  glow.alpha = alpha;
  particles.emit(glow);
}

// ------------------------------------------------------------------ Smoke Stack (`smokestack`)

export function smokeStackDrawer(): WorkDrawer<SmokeStackWork> {
  return {
    kind: "smokestack",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as SmokeStackState;
      anim[1] = v.whole && st.live ? 0.55 + 0.45 * Math.max(st.puff, 0.3 * Math.sin(frame.time * 4 + v.e.id)) : 0;
    },
    draw(ctx, frame, v, _work, state) {
      const st = state as SmokeStackState;
      if (!v.whole || !st.live) return;
      const flicker = 0.6 + 0.25 * Math.sin(frame.time * 5 + v.e.id);
      emitGlow(ctx.glow, v.x, v.y, 1.92, AMBER, 0.14 + 0.1 * st.puff, flicker * (0.45 + 0.4 * st.puff));
      if (st.puff > 0.04) {
        drawRing(ctx.glow, v.x, v.y, 0.35 + (1 - st.puff) * 1.4, AMBER, st.puff * 0.3, 0.016);
      }
    },
    plan(ctx, spot, work, color) {
      const ox = spot.x + Math.cos(spot.angle) * work.offset;
      const oy = spot.y + Math.sin(spot.angle) * work.offset;
      drawRing(ctx.glow, ox, oy, work.radius, color, 0.24, 0.018);
    },
  };
}

// ------------------------------------------------------------------ Respawn Beacon (`respawn`)

export function respawnDrawer(): WorkDrawer<RespawnWork> {
  return {
    kind: "respawn",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as RespawnState;
      anim[1] = v.whole ? (st.ready ? 0.7 + 0.3 * Math.sin(frame.time * 3.5 + v.e.id) : 0.28) : 0;
    },
    draw(ctx, frame, v, work, state) {
      const st = state as RespawnState;
      if (!v.whole) return;
      const color = st.ready ? BEACON_READY : BEACON_WARN;
      const pulse = 0.65 + 0.35 * Math.sin(frame.time * (st.ready ? 3.5 : 8) + v.e.id);
      emitGlow(ctx.glow, v.x, v.y, 0.98, color, 0.2 + 0.18 * st.flash, Math.min(1, 0.55 * pulse + 0.45 * st.flash));
      drawRing(ctx.glow, v.x, v.y, work.radius, color, st.ready ? 0.22 : 0.14, 0.016);
      if (st.flash > 0.02) {
        drawRing(ctx.glow, v.x, v.y, 0.4 + (1 - st.flash) * 2.1, BEACON_READY, st.flash * 0.55, 0.022);
      }
    },
    plan(ctx, spot, work, color) {
      drawRing(ctx.glow, spot.x, spot.y, work.radius, color, 0.36, 0.018);
      drawRing(ctx.glow, spot.x, spot.y, work.danger, color, 0.14, 0.014);
    },
  };
}

// ------------------------------------------------------------------ Rune Ward (`ward`)

export function wardDrawer(): WorkDrawer<WardWork> {
  return {
    kind: "ward",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as WardState;
      anim[1] = v.whole && st.live ? 0.72 + 0.28 * Math.sin(frame.time * 3 + v.e.id) : 0;
    },
    draw(ctx, frame, v, work, state) {
      const st = state as WardState;
      if (!v.whole || !st.live) return;
      const active = st.allies > 0;
      const shimmer = 0.7 + 0.3 * Math.sin(frame.time * 3.2 + v.e.id);
      emitGlow(ctx.glow, v.x, v.y, 0.82, WARD_BLUE, active ? 0.28 : 0.2, shimmer * (active ? 0.85 : 0.6));
      // Glowing runic ground ring + 8 rotating arcane ticks around the perimeter.
      drawRing(ctx.glow, v.x, v.y, work.radius, WARD_BLUE, active ? 0.36 : 0.22, 0.02);
      const rot = frame.time * 0.35 + v.e.id;
      for (let i = 0; i < 8; i++) {
        const a = rot + (i * Math.PI) / 4;
        const c = Math.cos(a);
        const s = Math.sin(a);
        planLine(
          ctx.glow,
          v.x + c * (work.radius - 0.32),
          v.y + s * (work.radius - 0.32),
          v.x + c * (work.radius + 0.12),
          v.y + s * (work.radius + 0.12),
          WARD_GILT,
          active ? 0.42 : 0.24,
          0.016,
        );
      }
      if (st.pulse > 0.02) {
        drawRing(ctx.glow, v.x, v.y, 0.4 + (1 - st.pulse) * work.radius, WARD_GILT, st.pulse * 0.4, 0.018);
      }
    },
    plan(ctx, spot, work, color) {
      drawRing(ctx.glow, spot.x, spot.y, work.radius, color, 0.32, 0.02);
    },
  };
}

// ------------------------------------------------------------------ Sun Mirror (`mirror`)

const BEAM_RAYS = 6;

export function mirrorDrawer(): WorkDrawer<MirrorWork> {
  return {
    kind: "mirror",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as MirrorState;
      anim[1] = v.whole && st.live ? st.warm * (0.85 + 0.15 * Math.sin(frame.time * 6 + v.e.id)) : 0;
    },
    draw(ctx, frame, v, work, state) {
      const st = state as MirrorState;
      if (!v.whole || !st.live || st.warm < 0.2) return;
      const cx = Math.cos(v.angle);
      const sy = Math.sin(v.angle);
      const ox = v.x + cx * 0.24;
      const oy = v.y + sy * 0.24;
      const shimmer = 0.8 + 0.2 * Math.sin(frame.time * 5 + v.e.id);
      emitGlow(ctx.glow, ox, oy, work.z, SUN_GOLD, st.lit ? 0.34 : 0.24, st.warm * shimmer * 0.9);

      const map = ctx.sim.map;
      const reach = Math.min(work.range, 14);
      let prevX = 0;
      let prevY = 0;
      for (let i = 0; i <= BEAM_RAYS; i++) {
        const a = v.angle - work.arc + (i / BEAM_RAYS) * 2 * work.arc;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const hit = traceTiles(map, ox, oy, dx, dy, reach);
        const len = hit ? Math.max(0.4, Math.hypot(hit.x - ox, hit.y - oy) - 0.05) : reach;
        const ex = ox + dx * len;
        const ey = oy + dy * len;
        if (i === 0 || i === BEAM_RAYS || i === BEAM_RAYS / 2) {
          planLine(ctx.glow, ox, oy, ex, ey, SUN_GOLD, (st.lit ? 0.38 : 0.24) * st.warm, i === BEAM_RAYS / 2 ? 0.022 : 0.016);
        }
        if (i > 0) {
          planLine(ctx.glow, prevX, prevY, ex, ey, SUN_GOLD, 0.18 * st.warm, 0.014);
        }
        prevX = ex;
        prevY = ey;
      }
    },
    plan(ctx, spot, work, color) {
      const len = Math.min(10, work.range);
      for (const side of [-1, 1]) {
        const a = spot.angle + side * work.arc;
        planLine(ctx.glow, spot.x, spot.y, spot.x + Math.cos(a) * len, spot.y + Math.sin(a) * len, color, 0.4, 0.02);
      }
    },
  };
}

// ------------------------------------------------------------------ Bone Obelisk (`obelisk`)

export function obeliskDrawer(): WorkDrawer<ObeliskWork> {
  return {
    kind: "obelisk",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as ObeliskState;
      anim[1] = v.whole && st.live ? 0.55 + 0.45 * Math.max(st.pulse, 0.25 * Math.sin(frame.time * 2.5 + v.e.id)) : 0;
    },
    draw(ctx, frame, v, work, state) {
      const st = state as ObeliskState;
      if (!v.whole || !st.live) return;
      const idle = 0.5 + 0.2 * Math.sin(frame.time * 2.8 + v.e.id);
      emitGlow(ctx.glow, v.x, v.y, 1.56, SOUL_GREEN, 0.22 + 0.16 * st.pulse, Math.min(1, idle + 0.45 * st.pulse));
      emitGlow(ctx.glow, v.x, v.y, 2.35, SOUL_GREEN, 0.14 + 0.08 * st.pulse, Math.min(1, idle + 0.35 * st.pulse));
      drawRing(ctx.glow, v.x, v.y, work.radius, SOUL_GREEN, 0.14, 0.014);
      if (st.pulse > 0.02) {
        drawRing(ctx.glow, v.x, v.y, 0.5 + (1 - st.pulse) * work.radius, SOUL_GREEN, st.pulse * 0.55, 0.022);
      }
    },
    plan(ctx, spot, work, color) {
      drawRing(ctx.glow, spot.x, spot.y, work.radius, color, 0.28, 0.018);
    },
  };
}
