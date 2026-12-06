/**
 * How batch 4's intel, power and stealth works are drawn (client/build/drawers.ts):
 *
 * - **power** (Generator): spins the cooling fan, lights its running lamp, glows softly at night, and draws its
 *   10 m power radius ring on the plan ghost.
 * - **camera** (Camera Post): draws the sweeping `camera-head` model on top of the pole turned to `st.yaw`, renders
 *   a subtle green (clear) or red (alert / enemy spotted) status indicator glow + faint vision-cone sweep edges, and
 *   draws its vision cone on the plan ghost.
 * - **listener** (Listening Post): lights its processor bar, pulses a subtle acoustic sonar ring when hostile steps
 *   or shots are detected (plus a friendly team blip at the detected source), and draws its 16 m ring on the ghost.
 * - **decoy** (Decoy Projector): pulses its cyan holographic emitter core & ring as fake sound impulses fire, and
 *   draws its phantom radius ring on the plan ghost.
 */
import type { CameraWork, DecoyWork, ListenerWork, PowerWork } from "../../sim/build/types";
import type { CameraState } from "../../sim/build/work-camera";
import type { DecoyWorkState } from "../../sim/build/work-decoy";
import type { ListenerState } from "../../sim/build/work-listener";
import type { PowerState } from "../../sim/build/work-power";
import { friendly } from "../../sim/teams/teams";
import { ownSoldier } from "../../sim/view";
import { CAMERA_HEAD_MODEL, CAMERA_HEAD_Z } from "../looks/buildings/intel-models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { teamLook } from "../looks/team-looks";
import { GLOW_KIND, type FrameParticle, type Particles } from "../particles";
import { BUILDING_ORDER } from "../renderers/building";
import { darkness } from "../sky";
import { planLine } from "./ghost";
import type { WorkDrawer } from "./view";

type Rgb = readonly [number, number, number];

const RING_SIDES = 36;
const NO_TEAM: Rgb = [0.42, 0.42, 0.4];
const GREEN_LED: Rgb = [0.2, 1.9, 0.45];
const RED_LED: Rgb = [2.4, 0.22, 0.14];
const CYAN_HOLO: Rgb = [0.25, 1.25, 2.6];

const glow: FrameParticle = { x: 0, y: 0, z: 0, size: 0.12, color: [1, 1, 1], alpha: 1, kind: GLOW_KIND.Glow };

/** Draw a circle of `radius` m on the floor in `color` using `planLine`. */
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

/** Emit a small indicator glow particle at `(x, y, z)`. */
function emitGlow(particles: Particles, x: number, y: number, z: number, color: Rgb, size: number, alpha: number): void {
  glow.x = x;
  glow.y = y;
  glow.z = z;
  glow.size = size;
  glow.color = color as [number, number, number];
  glow.alpha = alpha;
  particles.emit(glow);
}

// ------------------------------------------------------------------ Generator (`power`)

export function powerDrawer(): WorkDrawer<PowerWork> {
  return {
    kind: "power",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as PowerState;
      const live = v.whole && st.on;
      anim[1] = live ? 0.85 + 0.15 * Math.sin(frame.time * 5 + v.e.id) : 0;
      anim[2] = live ? (frame.time * 18 + v.e.id) % (Math.PI * 2) : 0;
    },
    draw(ctx, frame, v, _work, state) {
      const st = state as PowerState;
      if (!v.whole || !st.on) return;
      const c = Math.cos(v.angle);
      const s = Math.sin(v.angle);
      const lx = v.x + c * 0.49 - s * 0.11;
      const ly = v.y + s * 0.49 + c * 0.11;
      const pulse = 0.75 + 0.25 * Math.sin(frame.time * 4 + v.e.id);
      const night = 0.35 + 0.65 * darkness(ctx.settings.timeOfDay);
      emitGlow(ctx.glow, lx, ly, 0.74, GREEN_LED, 0.12, 0.55 * pulse * night);
    },
    plan(ctx, spot, work, color) {
      drawRing(ctx.glow, spot.x, spot.y, work.radius, color, 0.28, 0.02);
    },
  };
}

// ------------------------------------------------------------------ Camera Post (`camera`)

const headPlace = placeOf();
const headAnim: [number, number, number, number] = [0, 0, 0, 0];

export function cameraDrawer(): WorkDrawer<CameraWork> {
  const extras = new Map<number, Float32Array>();
  return {
    kind: "camera",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as CameraState;
      anim[1] = v.whole && st.live ? 0.65 + 0.35 * Math.sin(frame.time * (st.alert ? 12 : 3) + v.e.id) : 0;
    },
    draw(ctx, frame, v, work, state, out, cam) {
      if (!v.whole) return;
      const st = state as CameraState;
      const yaw = st.live ? st.yaw : v.angle;
      let ex = extras.get(v.e.id);
      if (!ex) extras.set(v.e.id, (ex = new Float32Array(12)));
      const paint = teamLook(ctx.sim.state, v.e.team)?.color ?? NO_TEAM;
      ex[6] = 0;
      ex[8] = paint[0];
      ex[9] = paint[1];
      ex[10] = paint[2];
      ex[11] = v.hurt * 0.62;
      headAnim[0] = 0;
      headAnim[1] = st.live ? (st.alert ? 1 : 0.7) : 0;
      headAnim[2] = headAnim[3] = 0;
      headPlace.x = v.x;
      headPlace.y = v.y;
      headPlace.z = CAMERA_HEAD_Z;
      headPlace.yaw = yaw;
      headPlace.pitch = 0.18;
      headPlace.roll = 0;
      headPlace.scale = 1;
      headPlace.anim = headAnim;
      headPlace.anim2 = ex;
      headPlace.baseX = v.x;
      headPlace.baseY = v.y;
      headPlace.floor = 0;
      headPlace.shadow = 0;
      drawModel(out, cam, modelRow(CAMERA_HEAD_MODEL.id), headPlace, BUILDING_ORDER.body + 0.02);
      if (!st.live) return;
      // Subtle green (clear) or red (spotted) sweeping status indicator & faint vision-cone edges.
      const color = st.alert ? RED_LED : GREEN_LED;
      const blink = st.alert ? 0.65 + 0.35 * Math.sin(frame.time * 14) : 0.55 + 0.2 * Math.sin(frame.time * 3 + v.e.id);
      const cx = Math.cos(yaw);
      const sy = Math.sin(yaw);
      emitGlow(ctx.glow, v.x + cx * 0.08, v.y + sy * 0.08, CAMERA_HEAD_Z + 0.16, color, st.alert ? 0.18 : 0.13, blink * 0.85);
      const edgeLen = Math.min(4.5, work.range * 0.25);
      for (const side of [-1, 1]) {
        const a = yaw + side * work.arc;
        planLine(ctx.glow, v.x, v.y, v.x + Math.cos(a) * edgeLen, v.y + Math.sin(a) * edgeLen, color, st.alert ? 0.34 : 0.16, 0.015);
      }
    },
    plan(ctx, spot, work, color) {
      const len = Math.min(8, work.range);
      for (const side of [-1, 1]) {
        const a = spot.angle + side * work.arc;
        planLine(ctx.glow, spot.x, spot.y, spot.x + Math.cos(a) * len, spot.y + Math.sin(a) * len, color, 0.42, 0.02);
        const wide = spot.angle + side * (work.arc + work.sweep);
        planLine(ctx.glow, spot.x, spot.y, spot.x + Math.cos(wide) * (len * 0.75), spot.y + Math.sin(wide) * (len * 0.75), color, 0.16, 0.014);
      }
    },
    forget(id) {
      extras.delete(id);
    },
    reset() {
      extras.clear();
    },
  };
}

// ------------------------------------------------------------------ Listening Post (`listener`)

export function listenerDrawer(): WorkDrawer<ListenerWork> {
  return {
    kind: "listener",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as ListenerState;
      const live = v.whole && st.live;
      anim[1] = live ? 0.45 + 0.55 * Math.max(st.pulse, 0.25 * (0.5 + 0.5 * Math.sin(frame.time * 2.5 + v.e.id))) : 0;
    },
    draw(ctx, _frame, v, _work, state) {
      const st = state as ListenerState;
      if (!v.whole || !st.live) return;
      emitGlow(ctx.glow, v.x + 0.08 * Math.cos(v.angle), v.y + 0.08 * Math.sin(v.angle), 1.56, GREEN_LED, 0.11 + 0.08 * st.pulse, 0.45 + 0.5 * st.pulse);
      if (st.pulse <= 0.02) return;
      // Expanding acoustic sonar ring around the dish.
      const r = 0.45 + (1 - st.pulse) * 2.2;
      drawRing(ctx.glow, v.x, v.y, r, GREEN_LED, st.pulse * 0.45, 0.016);
      // For teammates, show a subtle blip ring where the sound was heard.
      const me = ownSoldier(ctx.sim, ctx.localId);
      if (me && friendly(ctx.sim.state, me, { id: v.e.owner, team: v.e.team })) {
        drawRing(ctx.glow, st.lastX, st.lastY, 0.35 + (1 - st.pulse) * 1.1, GREEN_LED, st.pulse * 0.55, 0.02);
      }
    },
    plan(ctx, spot, work, color) {
      drawRing(ctx.glow, spot.x, spot.y, work.range, color, 0.24, 0.018);
    },
  };
}

// ------------------------------------------------------------------ Decoy Projector (`decoy`)

export function decoyDrawer(): WorkDrawer<DecoyWork> {
  return {
    kind: "decoy",
    pose(_ctx, frame, v, _work, state, anim) {
      const st = state as DecoyWorkState;
      const live = v.whole && st.live;
      anim[1] = live ? 0.4 + 0.6 * Math.max(st.pulse, 0.3 * (0.5 + 0.5 * Math.sin(frame.time * 4 + v.e.id))) : 0;
    },
    draw(ctx, frame, v, _work, state) {
      const st = state as DecoyWorkState;
      if (!v.whole || !st.live) return;
      const idle = 0.45 + 0.15 * Math.sin(frame.time * 4 + v.e.id);
      emitGlow(ctx.glow, v.x, v.y, 0.84, CYAN_HOLO, 0.16 + 0.12 * st.pulse, Math.min(1, idle + 0.5 * st.pulse));
      if (st.pulse <= 0.02) return;
      drawRing(ctx.glow, v.x, v.y, 0.3 + (1 - st.pulse) * 1.6, CYAN_HOLO, st.pulse * 0.5, 0.016);
    },
    plan(ctx, spot, work, color) {
      drawRing(ctx.glow, spot.x, spot.y, work.range, color, 0.28, 0.018);
    },
  };
}
