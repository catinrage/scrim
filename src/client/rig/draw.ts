/**
 * Draw calls for the soldier track's bodies: a soldier (its shadow, then the
 * body), a corpse, a training dummy, a dropped weapon, and a flashlight's
 * cone light. The soldier system (client/systems/soldiers.ts) decides what
 * to draw; these only turn a pose into entities.
 */
import type { DrawLists } from "../frame-builder";
import type { CameraView } from "../../render/frame";
import type { DroppedWeapon } from "../../sim/state";
import type { Team } from "../../sim/types";
import type { RigPose } from "./body";
import type { DummyRig } from "./dummy";
import { coverQuad, EXTRA_FLOATS, packCapsules, packPose, poseExtent, shadowCapsules, WEAPON_KIND, type Capsule } from "./pack";
import { DRAW_SCALE } from "./space";
import { v3, type V3 } from "./vec";
import type { Anchor } from "./anchors";

/** Draw order: drops on the floor, shadows, corpses and dummies, then soldiers (the local one last). */
export const ORDER = { drop: 3, shadow: 4, corpse: 4.5, dummy: 5, soldier: 6, local: 6.5 } as const;

/** Reusable uExtra arrays for one body (the renderer reads them when the frame is drawn). */
export interface BodyBuffers {
  pose: Float32Array;
  shadow: Float32Array;
}

export const bodyBuffers = (): BodyBuffers => ({ pose: new Float32Array(EXTRA_FLOATS), shadow: new Float32Array(EXTRA_FLOATS) });

export interface SoldierLook {
  team: Team;
  local: boolean;
  seed: number;
  /** 0..1 fade (fog of war, a corpse going). */
  alpha: number;
  /** Rim light strength (scaled up by the shader at night). */
  rim: number;
  flashlight: boolean;
}

/** The ground ring under a body (entity-soldier-shadow.ts): none, the team's, the local player's. */
export const RING = { None: 0, Team: 1, Local: 2 } as const;

/** Sun shadow and contact shadow of a set of capsules standing at (x, y), and its ground ring. */
export function drawShadow(out: DrawLists, cam: CameraView, caps: readonly Capsule[], x: number, y: number, contact: number, alpha: number, ring: number, team: Team, buf: Float32Array): void {
  const n = packCapsules(caps, buf);
  const sun = out.sky.sunDir;
  const pts: V3[] = [v3(x, y, 0)];
  if (sun[2] > 0.03) {
    const slope = Math.hypot(sun[0], sun[1]) / sun[2];
    const d = Math.hypot(sun[0], sun[1]) || 1;
    for (const c of caps) {
      for (const p of [c.a, c.b]) pts.push(v3(p.x - (sun[0] / d) * slope * p.z, p.y - (sun[1] / d) * slope * p.z, 0));
    }
  }
  const pad = Math.max(contact, 0.2 / Math.max(sun[2], 0.2)) + 0.1;
  const rot = Math.atan2(-sun[1], -sun[0]);
  const q = coverQuad(pts, pad, rot, cam.x, cam.y, cam.height);
  out.entities.add("soldier-shadow", q.cx, q.cy, 0, q.rot, q.hw, q.hh, ORDER.shadow, [x, y, contact, ring], [n, alpha, team, 0], undefined, undefined, buf);
}

/** A soldier (standing or dead) from its pose. */
export function drawSoldier(out: DrawLists, cam: CameraView, pose: RigPose, look: SoldierLook, buf: BodyBuffers, time: number, order: number, shadow = true): void {
  const ring = pose.fallen > 0.5 ? RING.None : look.local ? RING.Local : RING.Team;
  const x = pose.x * DRAW_SCALE.xy;
  const y = pose.y * DRAW_SCALE.xy;
  if (shadow) drawShadow(out, cam, shadowCapsules(pose), x, y, (0.45 + pose.fallen * 0.5) * DRAW_SCALE.xy, look.alpha, ring, look.team, buf.shadow);
  packPose(pose, buf.pose);
  const q = coverQuad(poseExtent(pose), 0.16 * DRAW_SCALE.xy, pose.aim, cam.x, cam.y, cam.height);
  const body = out.entities.add(
    "soldier",
    q.cx,
    q.cy,
    0,
    q.rot,
    q.hw,
    q.hh,
    order,
    [x, y, look.team, look.local ? 1 : 0],
    [time, look.alpha, look.seed, pose.fallen],
    [look.rim, look.flashlight ? 1 : 0, 0, 0],
    undefined,
    buf.pose,
  );
  body.depth = true;
}

/** A training dummy standing (or lying) at (x, y). */
export function drawDummy(out: DrawLists, cam: CameraView, rig: DummyRig, x: number, y: number, facing: number, seed: number, time: number, buf: Float32Array): void {
  const caps = rig.capsules(x, y, facing);
  drawShadow(out, cam, caps, x, y, 0.36, 1, RING.None, 0, buf);
  const pts = caps.flatMap((c) => [c.a, c.b]);
  pts.push(v3(x, y, 0));
  const q = coverQuad(pts, 0.36, facing, cam.x, cam.y, cam.height);
  out.entities.add("dummy", q.cx, q.cy, 0, q.rot, q.hw, q.hh, ORDER.dummy, [x, y, facing, 1], [rig.tiltDir, rig.tilt, time, seed]).depth = true;
}

/** A weapon lying (or tumbling) on the floor (drawn at the soldiers' scale, rig/space.ts). */
export function drawDrop(out: DrawLists, cam: CameraView, d: DroppedWeapon, pos: { x: number; y: number; z: number; angle: number }): void {
  const kind = WEAPON_KIND[d.item.id];
  const len = 0.6 * DRAW_SCALE.xy;
  const q = coverQuad([v3(pos.x, pos.y, pos.z), v3(pos.x, pos.y, pos.z + 0.12)], len, pos.angle, cam.x, cam.y, cam.height);
  out.entities.add("weapon", q.cx, q.cy, 0, q.rot, q.hw, q.hh, ORDER.drop, [pos.x, pos.y, pos.z, pos.angle], [kind, 0, 0, 0]).depth = true;
}

/** Flashlight: a warm-white cone with shadows, from the weapon's light along the barrel. */
export const FLASHLIGHT = {
  color: [2.3, 2.15, 1.85] as const,
  radius: 14,
  inner: Math.cos(0.2),
  outer: Math.cos(0.42),
  priority: 3,
} as const;

export function addFlashlight(out: DrawLists, muzzle: Anchor): void {
  const d = Math.hypot(muzzle.dirX, muzzle.dirY) || 1;
  out.lights.add({
    x: muzzle.x - (muzzle.dirX / d) * 0.25,
    y: muzzle.y - (muzzle.dirY / d) * 0.25,
    z: muzzle.z,
    color: FLASHLIGHT.color,
    radius: FLASHLIGHT.radius,
    cone: { x: muzzle.dirX / d, y: muzzle.dirY / d, inner: FLASHLIGHT.inner, outer: FLASHLIGHT.outer },
    shadows: true,
    priority: FLASHLIGHT.priority,
  });
}
