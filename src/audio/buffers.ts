/**
 * The engine's generated buffers and curves: white and brown noise for the
 * bursts, the courtyard reverb's impulse response, and the soft clipper's
 * transfer curve (pure, tested in tests/audio-buffers.test.ts).
 */

/** Three seconds of white noise, or brown (a leaky random walk: rumble). */
export function makeNoise(ctx: BaseAudioContext, brown: boolean): AudioBuffer {
  const len = ctx.sampleRate * 3;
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
 * A sunlit courtyard rather than Sonic Sense's cave: a few hard early
 * reflections off stone, then a shorter, brighter tail that darkens as it dies.
 */
export function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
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
