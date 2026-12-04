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
 * Reusable HRTF PannerNodes are pooled per BaseAudioContext (bounded to MAX_AROUND_POOL) so rapid footsteps reuse
 * HRIR FFT convolvers instead of allocating a fresh PannerNode on every step.
 *
 * No loop and no buffer: nothing here touches the desktop app's looped-buffer trap (audio/guard.ts, G12).
 */

/** Maximum pooled HRTF PannerNodes kept per AudioContext (covers active spatial step + body voice caps). */
export const MAX_AROUND_POOL = 16;

/** Where the listener looks (Web Audio's own frame): forward toward the screen's top, up toward the camera. */
const FORWARD = [0, 0, -1] as const;
const UP = [0, 1, 0] as const;

const pools = new WeakMap<BaseAudioContext, PannerNode[]>();
const pooled = new WeakSet<PannerNode>();

/** Set a param's value now, where the browser has the param (an older one has only the setter methods). */
function put(param: AudioParam | undefined, value: number): boolean {
  if (!param) return false;
  param.value = value;
  return true;
}

/** Configure (or reset on reuse) an HRTF panner's model, position and default orientation. */
function configure(node: PannerNode, dirX: number, dirY: number): PannerNode {
  node.panningModel = "HRTF";
  node.distanceModel = "inverse";
  node.refDistance = 1;
  node.rolloffFactor = 0;
  // (Screen down is behind: Web Audio's +z, the listener facing −z.)
  if (!(put(node.positionX, dirX) && put(node.positionY, 0) && put(node.positionZ, dirY))) node.setPosition?.(dirX, 0, dirY);
  if (!(put(node.orientationX, 1) && put(node.orientationY, 0) && put(node.orientationZ, 0))) node.setOrientation?.(1, 0, 0);
  return node;
}

/**
 * Turn `ctx`'s listener to the overhead camera (screen-up ahead), and warm one HRTF panner at once (seeded into the
 * pool) so the browser loads its HRTF set before the first footstep needs it. Safe on a context without a listener
 * or panners (a test's).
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
  if (typeof ctx.createPanner === "function") releaseAroundPanner(ctx, aroundPanner(ctx, 0, -1));
}

/**
 * A fresh HRTF panner placing a voice the way (`dirX`, `dirY`) lies from the ear on the floor — a unit vector, `dirX`
 * toward the screen's right, `dirY` toward its bottom —, at the listener's height. Used for long-lived loops.
 */
export function aroundPanner(ctx: BaseAudioContext, dirX: number, dirY: number): PannerNode {
  return configure(ctx.createPanner(), dirX, dirY);
}

/**
 * Acquire a pooled HRTF PannerNode for `ctx` configured at (`dirX`, `dirY`), or null when `ctx` has no `createPanner`
 * (minimal test fakes fall back cleanly to StereoPanner). Return it via `releaseAroundPanner` once finished.
 */
export function acquireAroundPanner(ctx: BaseAudioContext, dirX: number, dirY: number): PannerNode | null {
  if (typeof ctx.createPanner !== "function") return null;
  const free = pools.get(ctx);
  const node = free?.pop();
  if (node) {
    pooled.delete(node);
    return configure(node, dirX, dirY);
  }
  return configure(ctx.createPanner(), dirX, dirY);
}

/** Disconnect `node` and return it to `ctx`'s pool (up to MAX_AROUND_POOL; safe/idempotent to call more than once). */
export function releaseAroundPanner(ctx: BaseAudioContext, node: PannerNode): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected.
  }
  if (pooled.has(node)) return;
  let free = pools.get(ctx);
  if (!free) pools.set(ctx, (free = []));
  if (free.length >= MAX_AROUND_POOL) return;
  free.push(node);
  pooled.add(node);
}
