/**
 * Aiming at a drone overhead (docs/tracks/drone.md). The camera looks straight down in perspective, so a drone 10 m
 * up is drawn well out from the point on the ground under it: aimed at the ground under the pointer, rounds would pass
 * far beneath it. When the pointer is on a drone the local player may shoot at — flying, seen, not its own nor (friendly
 * fire aside) a friend's — the aim takes it: the aim point is the drone's own spot and the command aims up at its
 * height (`Command.aimZ`), so rounds rise to it (sim/shot-line.ts). The HUD rings it (ui/air-lock.ts).
 *
 * What the aim has taken is the match's own (client/local-aim.ts keeps it, `ClientContext.airAim` shows it): nothing
 * of it is kept here.
 */
import { DRONE, flying } from "../sim/drone/drone";
import { ownSoldier, type SimView } from "../sim/view";
import { friendly } from "../sim/teams/teams";
import type { Camera } from "./camera";
import { inPlayBoxUv, isNonStandardAspect } from "./view-box";
import type { Interpolator, Pose } from "./interpolate";
import { DRONE_LOOKS } from "./looks/drone-looks";
import type { VisibilityQuery } from "./visibility";

/** The drone the aim has taken: its id, where it is (between ticks) and its height. */
export interface AirAim {
  id: number;
  x: number;
  y: number;
  z: number;
}

/** The pointer takes a drone within this many pixels of its middle, or its drawn size if that is larger. */
export const LOCK_PX = 16;
/** Its drawn half span (m, at its drawn scale): the rotors' tips from its middle. */
const SPAN = 0.5;

/** A drone's pose between ticks (scratch: read at once). */
const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };

/**
 * The drone under the pointer at (px, py) on a `w` × `h` view (CSS px) the local player may shoot at, the nearest to
 * the pointer (null: none).
 */
export function pickAirTarget(sim: SimView, camera: Camera, vis: VisibilityQuery, localId: number, px: number, py: number, w: number, h: number, interp: Interpolator, alpha: number): AirAim | null {
  let current: AirAim | null = null;
  const me = ownSoldier(sim, localId);
  if (!me?.alive || me.seat >= 0) return null;
  const aspect = w / Math.max(1, h);
  const clipBox = camera.clipPlayBox && !camera.override && isNonStandardAspect(aspect);
  let best = Infinity;
  for (const e of sim.world.all(DRONE)) {
    if (!flying(e.mode) && e.mode !== "fall") continue;
    if (!sim.rules.friendlyFire && friendly(sim.state, me, e)) continue;
    interp.pose(e.id, e.x, e.y, e.z, e.angle, alpha, pose);
    if (!vis.canSee(pose.x, pose.y, pose.z)) continue;
    const at = camera.worldToScreen(pose.x, pose.y, aspect, pose.z);
    if (clipBox && !inPlayBoxUv(at.x, at.y, aspect)) continue;
    const edge = camera.worldToScreen(pose.x + SPAN * (DRONE_LOOKS.find(e.def)?.scale ?? 1), pose.y, aspect, pose.z);
    const reach = Math.max(LOCK_PX, Math.abs(edge.x - at.x) * w);
    const d = Math.hypot(at.x * w - px, at.y * h - py);
    if (d > reach || d >= best) continue;
    best = d;
    current = { id: e.id, x: pose.x, y: pose.y, z: pose.z };
  }
  return current;
}
