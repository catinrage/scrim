/**
 * Fog of war for the renderer (world+light track, PLAN §3 "Line of sight"):
 * fills DrawLists.fog each frame from the local soldier's interpolated eye
 * and aim. The GPU writes the eye's line of sight into occlusion row 0 and
 * LIGHTING's applyFog() darkens, greys and cools what lies beyond it; a soft
 * 150° focus cone dims what is behind the aim. Client systems ask
 * ctx.visibility.canSee() (the same ray, on the CPU).
 */
import type { FogView, SharedEyeView } from "../../render/frame";
import { MAX_SHARED_EYES } from "../../render/frame-uniforms";
import { blindness } from "../../sim/damage/status";
import type { KnownSoldier } from "../../sim/known";
import { WHITEOUT } from "../../sim/perception/player";
import { playerScreen } from "../../sim/perception/screen";
import type { BotView } from "../../sim/perception/view";
import { eyeAt } from "../../sim/stance";
import { friendly, sharesSight } from "../../sim/teams/teams";
import { EYE_HEIGHT } from "../../sim/types";
import { ownSoldier } from "../../sim/view";
import type { Pose } from "../interpolate";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { worldStats } from "./world-debug";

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
  f.sharedEyes = undefined;
}

const allyPose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
const allyPool: { x: number; y: number; z: number; view: BotView }[] = Array.from({ length: MAX_SHARED_EYES }, () => ({
  x: 0,
  y: 0,
  z: EYE_HEIGHT,
  view: { x: 0, y: 0, halfWidth: 0, halfHeight: 0 },
}));
const allyCandidates: KnownSoldier[] = [];
const sharedOut: SharedEyeView[] = [];

/**
 * Populate `fog.sharedEyes` with up to `MAX_SHARED_EYES` living non-blinded allies when Dota-style
 * `rules.sharedVision` is enabled, preferring those closest to the camera so on-screen allies always lift fog.
 */
export function fillSharedEyes(ctx: ClientContext, frame: FrameInfo, anchor: Readonly<KnownSoldier>, fog: FogView): void {
  const st = ctx.sim.state;
  if (fog.enabled <= 0 || !st.rules.sharedVision || !sharesSight(st, anchor.team)) {
    fog.sharedEyes = undefined;
    return;
  }
  allyCandidates.length = 0;
  for (const s of st.soldiers) {
    if (!s.alive || s.id === anchor.id || s.summon || !friendly(st, anchor, s) || blindness(s) >= WHITEOUT) continue;
    allyCandidates.push(s);
  }
  if (allyCandidates.length === 0) {
    fog.sharedEyes = undefined;
    return;
  }
  if (allyCandidates.length > MAX_SHARED_EYES) {
    const cam = ctx.camera.view();
    allyCandidates.sort((a, b) => (a.x - cam.x) ** 2 + (a.y - cam.y) ** 2 - ((b.x - cam.x) ** 2 + (b.y - cam.y) ** 2));
  }
  const n = Math.min(allyCandidates.length, MAX_SHARED_EYES);
  sharedOut.length = n;
  for (let i = 0; i < n; i++) {
    const s = allyCandidates[i]!;
    frame.interp.pose(s.id, s.x, s.y, s.crouch, s.aim, frame.alpha, allyPose);
    const slot = allyPool[i]!;
    slot.x = allyPose.x;
    slot.y = allyPose.y;
    slot.z = eyeAt(allyPose.z) + s.lift;
    playerScreen(ctx.sim, s, slot.view);
    sharedOut[i] = slot;
  }
  fog.sharedEyes = sharedOut;
  // Lift the directional behind-head focus dim when living allies share vision across the map.
  fog.focusDim = 0;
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
        out.fog.sharedEyes = undefined;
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
      fillSharedEyes(ctx, frame, me, out.fog);
      worldStats.eyeX = pose.x;
      worldStats.eyeY = pose.y;
      worldStats.eyeZ = eyeZ;
    },
  };
}
