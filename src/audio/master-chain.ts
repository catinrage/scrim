/**
 * The engine's master chain (audio/engine.ts), from the master's volume to
 * the output:
 *
 *   master ─► high-pass ─► compressor ─► limiter ─► clipper ─► destination
 *
 * A subsonic high-pass (the brown noise tails and gliding thumps carry energy
 * below hearing that would only drive the compressor), the mix's compressor,
 * a limiter so a firefight never clips, and a soft clipper that rounds off
 * the odd sample the limiter lets through. Made when the engine is, and made
 * anew when its guard finds it faulty (audio/guard.ts): its filter and its
 * compressors never forget a sample that was no number.
 */
import { softClipCurve } from "./buffers";

/** Below this (Hz) nothing is heard, only headroom lost. */
const SUBSONIC = 25;
/** The soft clipper is straight up to this level, then bends smoothly toward CLIP_CEILING. */
const CLIP_KNEE = 0.85;
/** No sample leaves the chain above this (the clipper's shoulder approaches it, and never reaches it). */
export const CLIP_CEILING = 0.99;

/** Make the chain after `master`, into the context's output; its last node (the clipper). */
export function masterChain(ctx: BaseAudioContext, master: AudioNode): AudioNode {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.08;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 10;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.25;
  const subsonic = ctx.createBiquadFilter();
  subsonic.type = "highpass";
  subsonic.frequency.value = SUBSONIC;
  subsonic.Q.value = Math.SQRT1_2;
  const clipper = ctx.createWaveShaper();
  clipper.curve = softClipCurve(CLIP_KNEE, CLIP_CEILING);
  clipper.oversample = "2x";
  master.connect(subsonic).connect(comp).connect(limiter).connect(clipper).connect(ctx.destination);
  return clipper;
}
