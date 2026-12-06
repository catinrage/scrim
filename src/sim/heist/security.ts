/**
 * Heist Security Pass (M14): sweeping security cameras & breakable glass windows.
 *
 * - **Sweeping Security Cameras** (`SecurityCamera` in `HeistState.cameras`):
 *   Mounted on walls covering key Depot corridors and vault approaches. Each camera
 *   pans deterministically using `smath.sin`, detects thieves through the sim's one
 *   perception service (`viewerFoes`: respects walls, low cover, smoke, and darkness),
 *   builds a `lock` level while a thief lingers in its beam, reports suspicion at
 *   `CAMERA.warnAt` (drawing guards), triggers the full alarm + police at `lock >= 1`,
 *   and **powers down when the fuse box is pulled** (`LAMP.Cut` on all map lamps).
 *
 * - **Breakable Glass Windows** (`WINDOW` entity kind):
 *   Placed over Depot side-room window sills (`SOLID.Low`). Pressing E or striking
 *   the glass shatters it: the tile turns into passable floor strewn with rubble
 *   (`changeTile`) for alternate entry/escape routes, and a loud shatter noise ring
 *   (`makeNoise`) draws nearby guards to investigate.
 */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import { changeTile } from "../damage/tiles";
import type { DamageInfo } from "../damage/types";
import { allDark, LAMP, lampsOn } from "../lamps/lamps";
import type { EntityPlacement } from "../map-placements";
import { SOLID, TILE_FLAG } from "../map-types";
import { makeNoise } from "../noise";
import { viewerFoes, type Viewer } from "../perception/viewer";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { LAYER, type EntityKindDef } from "../world/entity";
import { ALARM } from "./alarm";
import { callPolice } from "./police";
import { alarmOn, announce, thiefInPlay } from "./state";
import { HEIST_PHASE, HEIST_SIDE, type HeistState, type SecurityCamera, type WindowEntity } from "./types";

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export const CAMERA = {
  /** Default detection reach (m). */
  range: 11,
  /** Default half-angle of camera vision cone (rad). */
  arc: 24 * DEG,
  /** Default sweep half-amplitude (rad). */
  sweep: 36 * DEG,
  /** Default full sweep cycle period (s). */
  period: 9,
  /** Mount eye height (m). */
  z: 2.3,
  /** Seconds a thief must linger in the beam to trigger the full alarm. */
  lockTime: 1.4,
  /** Lock threshold (0..1) that raises suspicion and warns nearby guards. */
  warnAt: 0.45,
  /** Lock decay rate per second once the beam loses the thief or power is cut. */
  decay: 0.55,
  /** Noise reach (m) when a camera buzzes a suspicion alert. */
  warnNoise: 14,
  /** Noise reach (m) when a camera trips the alarm. */
  alarmNoise: 24,
} as const;

export const WINDOW_DEF = {
  /** Interaction reach from a soldier's centre (m). */
  reach: 1.7,
  /** Hit points of an intact glass pane (one melee swing or bullet breaks it). */
  hp: 20,
  /** Loud shatter noise reach (m) that draws nearby guards. */
  shatterNoise: 22,
} as const;

const num = (p: EntityPlacement, key: string, fallback: number): number => {
  const v = p.params?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
};

/** Initialize Heist security cameras from the map's `security-camera` placements. */
export function placeSecurityCameras(ctx: SimRead): SecurityCamera[] {
  const list = ctx.map.data.entities.filter((p) => p.kind === "security-camera");
  return list.map((p, idx) => {
    const phase = num(p, "phase", (idx * Math.PI) / 2) % TAU;
    const sweep = num(p, "sweep", CAMERA.sweep);
    return {
      id: idx + 1,
      x: p.x,
      y: p.y,
      z: num(p, "z", CAMERA.z),
      angle: p.angle,
      yaw: p.angle + sweep * smath.sin(phase),
      arc: num(p, "arc", CAMERA.arc),
      range: num(p, "range", CAMERA.range),
      sweep,
      period: Math.max(0.5, num(p, "period", CAMERA.period)),
      phase,
      powered: true,
      lock: 0,
      target: -1,
      warned: false,
    };
  });
}

/** True while depot main power is on; false when the fuse box has cut all map lamps (`LAMP.Cut`). */
export function camerasPowered(ctx: Pick<SimRead, "state" | "map">): boolean {
  const all = lampsOn(ctx.map, "");
  if (all.length === 0) return true;
  return !allDark(ctx.state, all, LAMP.Cut);
}

/** Highest active camera lock (0..1) targeting `soldierId`, or 0 if not locked. */
export function cameraLockOf(st: Readonly<HeistState>, soldierId: number): number {
  const cams = st.cameras;
  if (!cams || cams.length === 0) return 0;
  let max = 0;
  for (const c of cams) {
    if (c.powered && c.target === soldierId && c.lock > max) max = c.lock;
  }
  return max;
}

const cameraFoes: Soldier[] = [];

/** Record a camera suspicion without needing a specific guard id (draws nearby guards). */
function reportCameraSuspicion(ctx: SimContext, st: HeistState, cam: SecurityCamera, thief: Soldier): void {
  st.suspicions.push({ x: thief.x, y: thief.y, at: ctx.state.time, by: -1, why: "camera" });
  if (st.suspicions.length > ALARM.suspicions) st.suspicions.splice(0, st.suspicions.length - ALARM.suspicions);
  announce(ctx, "suspicious", { by: -1, target: thief.id, x: thief.x, y: thief.y, value: st.suspicions.length, note: "camera" });
  makeNoise(ctx, { x: cam.x, y: cam.y, z: cam.z, reach: CAMERA.warnNoise, by: thief.id, source: "security-camera", sourceId: -1 });
}

/** Raise or renew the alarm from a camera lock-on. */
function reportCameraAlarm(ctx: SimContext, st: HeistState, cam: SecurityCamera, thief: Soldier): void {
  const now = ctx.state.time;
  let sight = st.sights.find((s) => s.id === thief.id);
  const fresh = !sight || now - sight.at > ALARM.sightGap;
  if (!sight) {
    sight = { id: thief.id, at: now };
    st.sights.push(sight);
  }
  sight.at = now;
  st.seenX = thief.x;
  st.seenY = thief.y;
  st.seenAt = now;
  st.seenId = thief.id;
  st.seenBy = -1;
  if (fresh) {
    st.seen++;
    announce(ctx, "sighted", { by: -1, target: thief.id, x: thief.x, y: thief.y, value: st.seen, note: "camera" });
  }
  if (!alarmOn(st)) {
    const from = st.phase;
    st.alarms++;
    st.phase = HEIST_PHASE.Alarm;
    announce(ctx, "phase", { by: -1, target: thief.id, x: st.seenX, y: st.seenY, value: st.alarms, note: from });
    callPolice(ctx, st);
  }
  st.alarmUntil = now + st.alarmTime;
  makeNoise(ctx, { x: cam.x, y: cam.y, z: cam.z, reach: CAMERA.alarmNoise, by: thief.id, source: "security-camera", sourceId: -1 });
}

/** Advance all Heist security cameras by one sim tick. */
export function stepSecurityCameras(ctx: SimContext, st: HeistState): void {
  const cams = st.cameras;
  if (!cams || cams.length === 0) return;
  const powered = camerasPowered(ctx);
  for (const cam of cams) {
    cam.powered = powered;
    if (!powered) {
      cam.lock = Math.max(0, cam.lock - TICK_DT * CAMERA.decay);
      cam.target = -1;
      cam.warned = false;
      continue;
    }
    cam.phase += (TICK_DT * TAU) / cam.period;
    if (cam.phase >= TAU) cam.phase -= TAU;
    cam.yaw = cam.angle + cam.sweep * smath.sin(cam.phase);

    const eye: Viewer = {
      x: cam.x,
      y: cam.y,
      z: cam.z,
      facing: cam.yaw,
      arc: cam.arc,
      range: cam.range,
      owner: -1,
      team: HEIST_SIDE.Guards,
    };
    viewerFoes(ctx, eye, cameraFoes);

    let best: Soldier | null = null;
    let bestD2 = Infinity;
    for (const f of cameraFoes) {
      if (!thiefInPlay(st, f)) continue;
      const dx = f.x - cam.x;
      const dy = f.y - cam.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = f;
      }
    }

    if (best) {
      cam.target = best.id;
      cam.lock = Math.min(1, cam.lock + TICK_DT / CAMERA.lockTime);
      if (cam.lock >= CAMERA.warnAt && !cam.warned) {
        cam.warned = true;
        reportCameraSuspicion(ctx, st, cam, best);
      }
      if (cam.lock >= 1) {
        reportCameraAlarm(ctx, st, cam, best);
      }
    } else {
      cam.target = -1;
      cam.lock = Math.max(0, cam.lock - TICK_DT * CAMERA.decay);
      if (cam.lock < CAMERA.warnAt * 0.5) cam.warned = false;
    }
  }
}

// ------------------------------------------------------------------ Breakable Windows

/** Smash window `e`: its sill tile turns into open floor strewn with glass rubble and emits a loud sound ring. */
export function shatterWindow(ctx: SimContext, e: WindowEntity, by: number): boolean {
  if (e.broken) return false;
  e.broken = true;
  e.hp = 0;
  e.by = by;
  const map = ctx.map;
  if (map.inBounds(e.tx, e.ty)) {
    const idx = map.index(e.tx, e.ty);
    changeTile(
      ctx,
      e.tx,
      e.ty,
      {
        hp: 0,
        solid: SOLID.Floor,
        height: 0,
        wall: map.data.wall[idx]!,
        flags: map.flagsAt(e.tx, e.ty) | TILE_FLAG.Rubble,
      },
      true,
    );
  }
  makeNoise(ctx, { x: e.x, y: e.y, z: 1.1, reach: WINDOW_DEF.shatterNoise, by, source: "window", sourceId: e.id });
  announce(ctx, "window", { by, entityId: e.id, x: e.x, y: e.y, note: "shatter" });
  return true;
}

function hitWindow(ctx: SimContext, e: WindowEntity, info: DamageInfo): number {
  if (e.broken || info.damage <= 0) return 0;
  const dealt = Math.min(e.hp, info.damage);
  e.hp = Math.max(0, e.hp - dealt);
  if (e.hp <= 0) shatterWindow(ctx, e, info.attackerId);
  return dealt;
}

const WINDOW_EDGE = 0.02;

/** Reach point on the near edge of the window's sill tile (just outside the solid sill, like DOOR). */
function windowHandAt(s: { readonly x: number; readonly y: number }, e: Pick<WindowEntity, "tx" | "ty">, out: { x: number; y: number }): void {
  const x = Math.min(e.tx + 1, Math.max(e.tx, s.x));
  const y = Math.min(e.ty + 1, Math.max(e.ty, s.y));
  const dx = s.x - x;
  const dy = s.y - y;
  const d = Math.sqrt(dx * dx + dy * dy);
  out.x = d > WINDOW_EDGE ? x + (dx / d) * WINDOW_EDGE : s.x;
  out.y = d > WINDOW_EDGE ? y + (dy / d) * WINDOW_EDGE : s.y;
}

export const WINDOW: EntityKindDef<WindowEntity> = {
  id: "window",
  layers: LAYER.Interact | LAYER.Body,
  extent: () => WINDOW_DEF.reach,
  interpolate: false,
  roundScoped: false,
  body: (e) => (e.broken ? null : { shape: "circle", r: 0.45, hw: 0, z0: 0.5, z1: 2.0, profile: "structure" }),
  damage: hitWindow,
  interact: {
    reach: WINDOW_DEF.reach,
    hold: 0,
    prompt: "smash-window",
    can: (_ctx, s, e) => s.alive && !e.broken,
    at: windowHandAt,
    use: (ctx, s, e) => void shatterWindow(ctx, e, s.id),
  },
};

/** Place a breakable glass window on the sill tile at placement `p`. */
export function placeWindow(ctx: SimContext, p: EntityPlacement): WindowEntity {
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  return ctx.world.place(WINDOW, {
    x: tx + 0.5,
    y: ty + 0.5,
    z: 0.95,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: p.angle,
    owner: -1,
    team: -1,
    tx,
    ty,
    broken: false,
    hp: WINDOW_DEF.hp,
    by: -1,
  });
}
