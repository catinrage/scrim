/**
 * Sounds placed all round the head (the owner, 2026-10-06: "a player can tell by listening alone that someone is
 * coming close, and from which direction"): a voice whose cue says so (CUE_INFO `around`: a running footstep) is
 * panned by an HRTF panner instead of the stereo pan by screen x, so ahead and behind differ as well as left and
 * right — as far as the browser's HRTF set tells them apart.
 *
 * The listener is the overhead camera's: it faces the screen's top (Web Audio's −z) with the camera above it (+y),
 * so screen right is right in the ears and screen up is ahead (`faceTheScreen`, once a context is made). A source is
 * put on the unit circle round it, the way it lies on the floor (audio/spatial.ts `dirX`, `dirY`): only its direction
 * is the panner's to give. How loud it is for its distance, its walls and its air are the placement's (its gain and
 * low-pass, before and after the panner), so the panner adds no fall-off of its own (`rolloffFactor` 0).
 *
 * No loop and no buffer: nothing here touches the desktop app's looped-buffer trap (audio/guard.ts, G12).
 */

/** Where the listener looks (Web Audio's own frame): forward toward the screen's top, up toward the camera. */
const FORWARD = [0, 0, -1] as const;
const UP = [0, 1, 0] as const;

/** Set a param's value now, where the browser has the param (an older one has only the setter methods). */
function put(param: AudioParam | undefined, value: number): boolean {
  if (!param) return false;
  param.value = value;
  return true;
}

/**
 * Turn `ctx`'s listener to the overhead camera (screen-up ahead), and make one HRTF panner at once so the browser
 * loads its HRTF set before the first footstep needs it. Safe on a context without a listener or panners (a test's).
 */
export function faceTheScreen(ctx: BaseAudioContext): void {
  const l = (ctx as { listener?: AudioListener }).listener;
  if (l) {
    const params = put(l.forwardX, FORWARD[0]) && put(l.forwardY, FORWARD[1]) && put(l.forwardZ, FORWARD[2]);
    if (params) {
      put(l.upX, UP[0]);
      put(l.upY, UP[1]);
      put(l.upZ, UP[2]);
    } else l.setOrientation?.(FORWARD[0], FORWARD[1], FORWARD[2], UP[0], UP[1], UP[2]);
  }
  if (typeof ctx.createPanner === "function") aroundPanner(ctx, 0, -1);
}

/**
 * An HRTF panner placing a voice the way (`dirX`, `dirY`) lies from the ear on the floor — a unit vector, `dirX` toward
 * the screen's right, `dirY` toward its bottom —, at the listener's height. It changes the voice's direction alone.
 */
export function aroundPanner(ctx: BaseAudioContext, dirX: number, dirY: number): PannerNode {
  const node = ctx.createPanner();
  node.panningModel = "HRTF";
  node.distanceModel = "inverse";
  node.refDistance = 1;
  node.rolloffFactor = 0;
  // (Screen down is behind: Web Audio's +z, the listener facing −z.)
  if (!(put(node.positionX, dirX) && put(node.positionY, 0) && put(node.positionZ, dirY))) node.setPosition?.(dirX, 0, dirY);
  return node;
}
