/**
 * Fog of war for the renderer (world+light track, PLAN §3 "Line of sight"):
 * fills DrawLists.fog each frame from the local soldier's interpolated eye
 * and aim. The GPU writes the eye's line of sight into occlusion row 0 and
 * LIGHTING's applyFog() darkens, greys and cools what lies beyond it; a soft
 * 150° focus cone dims what is behind the aim. Client systems ask
 * ctx.visibility.canSee() (the same ray, on the CPU).
 */
import type { FogView } from "../../render/frame";
import { EYE_HEIGHT } from "../../sim/types";
import type { Pose } from "../interpolate";
import type { ClientSystem } from "../system";
import { worldStats } from "./world-debug";
import { ownSoldier } from "../../sim/view";

/** The look of the unseen world, and of the focus cone. */
export const FOG_LOOK = {
  /** Darker by this much, desaturated this much, this cool (0..1): a grey, so it does not pass for a sun shadow. */
  outsideDim: 0.5,
  desaturate: 0.85,
  cool: 0.3,
  /** Full angle of the forward focus cone (degrees) and how much dimmer it is behind. */
  focusAngle: 150,
  focusDim: 0.16,
} as const;

/** Write the fog-of-war view for an eye at (x, y), `z` up (EYE_HEIGHT standing, lower crouched), aiming at `aim` (radians). */
export function setFog(f: FogView, enabled: boolean, x: number, y: number, aim: number, z: number = EYE_HEIGHT): void {
  f.enabled = enabled ? 1 : 0;
  f.eyeX = x;
  f.eyeY = y;
  f.eyeZ = z;
  f.aim = aim;
  f.outsideDim = FOG_LOOK.outsideDim;
  f.desaturate = FOG_LOOK.desaturate;
  f.cool = FOG_LOOK.cool;
  f.focusCos = Math.cos(((FOG_LOOK.focusAngle / 2) * Math.PI) / 180);
  f.focusDim = FOG_LOOK.focusDim;
}

export function fogSystem(): ClientSystem {
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  return {
    name: "fog",
    draw(ctx, frame, out) {
      const me = ownSoldier(ctx.sim, ctx.localId);
      if (!me) {
        // Nobody plays (the shell's backdrop): no fog of war, and the eye is where the camera looks — the air's haze
        // (mist, rain, snow: glsl/weather-mist.ts) thickens with the distance from it, not from the map's corner.
        const view = ctx.camera.view();
        out.fog.enabled = 0;
        out.fog.eyeX = view.x;
        out.fog.eyeY = view.y;
        return;
      }
      frame.interp.pose(me.id, me.x, me.y, me.crouch, me.aim, frame.alpha, pose);
      // Looking through a camera in the sky (a drone's: client/systems/drone-view.ts): its eye, no focus cone.
      const sky = ctx.camera.eye;
      if (sky) {
        pose.x = sky.x;
        pose.y = sky.y;
      }
      const aim = Math.atan2(frame.aim.y - pose.y, frame.aim.x - pose.x);
      // The eye's row from its stance's height (crouched: less floor seen behind a low wall), as Visibility's.
      const eyeZ = ctx.visibility.eyeZ;
      setFog(out.fog, ctx.sim.rules.fogOfWar, pose.x, pose.y, aim, eyeZ);
      // Bound to its own view (the mortar's targeting view: client/visibility.ts `bound`), as the systems see it.
      out.fog.view = ctx.visibility.view ?? null;
      if (sky) out.fog.focusDim *= 1 - ctx.camera.sky;
      worldStats.eyeX = pose.x;
      worldStats.eyeY = pose.y;
      worldStats.eyeZ = eyeZ;
    },
  };
}
