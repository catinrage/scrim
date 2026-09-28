/**
 * Where the fallen lie (soldier → effects): every frame the soldier system
 * publishes each fallen body — where its pelvis came to rest and how far a
 * blast has carried, turned and lifted it since (rig/corpse-push.ts) — so the
 * blood it bleeds can follow it (client/blood-pool.ts). Keyed by the soldier
 * and its death count, which stay the same when the soldier respawns and its
 * body is kept as a corpse. Module state, like rig/anchors.ts; a body not
 * published in a frame is gone.
 */
import type { CorpseMotion } from "./corpse-push";

export interface FallenBody {
  /** Where its pelvis lay before anything shoved it (world m). */
  px: number;
  py: number;
  /** How far blasts have carried it since (world m), turned it about its pelvis (rad), lifted it (m). */
  dx: number;
  dy: number;
  yaw: number;
  z: number;
  /** Still flying, sliding or rocking. */
  moving: boolean;
}

interface Entry extends FallenBody {
  frame: number;
}

const fallen = new Map<string, Entry>();
let frame = 0;

/** The key of soldier `soldierId`'s body from its `deaths`-th death (the sim's count, raised as it dies). */
export const fallenKey = (soldierId: number, deaths: number): string => `${soldierId}:${deaths}`;

/** A new frame of publishing starts. */
export function beginFallen(): void {
  frame++;
}

/** Body `key` lies with its pelvis at (px, py) (world), carried by motion `m`. */
export function publishFallen(key: string, px: number, py: number, m: CorpseMotion): void {
  let e = fallen.get(key);
  if (!e) fallen.set(key, (e = { px, py, dx: 0, dy: 0, yaw: 0, z: 0, moving: false, frame }));
  e.px = px;
  e.py = py;
  e.dx = m.x;
  e.dy = m.y;
  e.yaw = m.yaw;
  e.z = m.z;
  e.moving = m.moving;
  e.frame = frame;
}

/** Forget the bodies not published since beginFallen(). */
export function endFallen(): void {
  for (const [key, e] of fallen) if (e.frame !== frame) fallen.delete(key);
}

/** Body `key` as last published, or null (not fallen yet, or gone). */
export function fallenAt(key: string): FallenBody | null {
  return fallen.get(key) ?? null;
}

/** Forget every body (a restart; tests). */
export function clearFallen(): void {
  fallen.clear();
}
