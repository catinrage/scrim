/**
 * The engine's generated buffers and curves: white and brown noise for the
 * bursts, the courtyard reverb's impulse response, and the soft clipper's
 * transfer curve (pure, tested in tests/audio-buffers.test.ts).
 *
 * Every buffer made for the audio takes its length from `loopLength`: one of
 * another length can silence the game when it is looped (see `loopsWhole`).
 */

/**
 * Does a buffer of `frames` at `sampleRate` loop whole? The desktop app's
 * browser (Chromium 152) finds a loop's end from the buffer's duration in
 * seconds; where that, taken back to frames, comes to more than the frames
 * there are (2.7 s at 48 kHz: 129600 / 48000 * 48000 is 129600.00000000001),
 * it plays one frame past the end as it wraps. A source that feeds a filter
 * alone renders into the filter's own block, so that frame is the filter's
 * last output: the filter hears itself and runs away — full scale within a
 * second, then not a number, which the master's compressor never recovers
 * from. The rain's texture did this (measured in the app: every length whose
 * product lands above it ran away at its first wrap, no other did).
 */
export const loopsWhole = (frames: number, sampleRate: number): boolean => (frames / sampleRate) * sampleRate <= frames;

/** The length (frames) of a buffer of `seconds` at `sampleRate` that loops whole: the length asked for, or the first after it that does. */
export function loopLength(sampleRate: number, seconds: number): number {
  let frames = Math.floor(seconds * sampleRate);
  while (!loopsWhole(frames, sampleRate)) frames++;
  return frames;
}

/** Keep an already synthesized loop on whole frames. Half a frame of
 * allowance prevents division and flooring from dropping the last sample. */
export function makeLoop(ctx: BaseAudioContext, pcm: Float32Array): AudioBuffer {
  const len = loopLength(ctx.sampleRate, (pcm.length + 0.5) / ctx.sampleRate);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const out = buffer.getChannelData(0);
  out.set(pcm);
  for (let i = pcm.length; i < len; i++) out[i] = pcm[i - pcm.length]!;
  return buffer;
}

/** Three seconds of white noise, or brown (a leaky random walk: rumble). */
export function makeNoise(ctx: BaseAudioContext, brown: boolean): AudioBuffer {
  const len = loopLength(ctx.sampleRate, 3);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else {
      data[i] = white;
    }
  }
  return buf;
}

/**
 * Debug: `seconds` of what breaks a master chain for good — every sample an infinity, one sign then the other (what a
 * filter makes of them, and their sum, is no number). The guard's test plays it into the mix (audio/meter.ts
 * `playFault`).
 */
export function makeFault(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = loopLength(ctx.sampleRate, seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = i % 2 === 0 ? Infinity : -Infinity;
  return buf;
}

/**
 * A sunlit courtyard rather than Sonic Sense's cave: a few hard early
 * reflections off stone, then a shorter, brighter tail that darkens as it dies.
 */
export function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = loopLength(rate, seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const decay = Math.pow(1 - t / seconds, 2) * Math.exp(-t * 2.4);
      const darken = 0.3 + 0.65 * Math.exp(-t * 3);
      lp += (Math.random() * 2 - 1 - lp) * darken;
      data[i] = lp * decay * (t < 0.008 ? 0 : 0.8);
    }
    for (let k = 0; k < 10; k++) {
      const t = 0.01 + Math.random() * 0.09;
      const idx = Math.floor(t * rate);
      if (idx < len) data[idx] = data[idx]! + (Math.random() < 0.5 ? -1 : 1) * (0.45 - t * 2.5);
    }
  }
  return buf;
}

/**
 * Transfer curve for a WaveShaper over [-1, 1]: the identity up to `knee`,
 * then a tanh shoulder that approaches (never reaches) `ceiling`.
 */
export function softClipCurve(knee: number, ceiling: number, points = 2049): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  const room = ceiling - knee;
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1)) * 2 - 1;
    const a = Math.abs(x);
    curve[i] = a <= knee ? x : Math.sign(x) * (knee + room * Math.tanh((a - knee) / room));
  }
  return curve;
}
