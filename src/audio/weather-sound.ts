/**
 * The weather's sound (weather round): rain as it is heard where the
 * listener stands, the drips off the roofs, the splash of a running step on
 * wet ground, and thunder. Continuous beds are built once, the first time it
 * rains (nothing plays, nothing runs in clear weather), and follow the mix
 * (audio/weather-mix.ts) by moving params only when a value changes.
 *
 * - **Hiss**: rain falling all round — high-passed noise.
 * - **Patter**: drops striking the ground close by — a generated texture of
 *   thousands of tiny damped pings (makeRainTexture), looped.
 * - **Roof**: from under a roof, the rain drums on it — the same texture,
 *   slowed and darkened, over a low rumble; the rain outside is muffled.
 * - **Canvas**: rain on an awning close by — the texture, brighter.
 * - **Drips**: plinks off a roof's edge close by, a few a second.
 * - **Splash**: a running step on wet ground splashes (on the step's own
 *   voice, so it is placed, delayed and budgeted with it).
 * - **Crunch**: a running step in lying snow packs it down.
 * - **Thunder**: a strike's crack and roll, delayed by its distance.
 */
import { loopLength } from "./buffers";
import type { AudioCore, Voice } from "./engine";
import { between } from "./synth-kit";
import type { WeatherSoundMix } from "./weather-mix";

const HISS_LEVEL = 0.055;
const PATTER_LEVEL = 0.07;
const ROOF_LEVEL = 0.11;
const CANVAS_LEVEL = 0.075;
const DRIP_LEVEL = 0.05;
/** A near strike's thunder at full strength (into the sound effects, like a blast). */
const THUNDER_LEVEL = 0.62;
/** Closer than this (m) a strike cracks before it rumbles. */
const CRACK_WITHIN = 900;
/** Seconds for a bed to swell or settle. */
const SWELL = 1.2;
/** Below this rain mix level a continuous bed fades to 0 and shuts down after `SHUTDOWN_AFTER` s. */
const BED_QUIET = 0.002;
const SHUTDOWN_AFTER = SWELL * 2;
/** The drop texture: seconds long, and drops per second in it. */
const TEXTURE_SECONDS = 2.7;
const TEXTURE_RATE = 900;

/** Disconnect ad-hoc bus nodes once every scheduled source feeding them has ended. */
function disconnectOnEnd(sources: readonly AudioScheduledSourceNode[], nodes: readonly AudioNode[]): void {
  let left = sources.length;
  const cleanup = (): void => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  };
  if (left === 0) {
    cleanup();
    return;
  }
  const done = (): void => {
    if (--left <= 0) cleanup();
  };
  for (const s of sources) {
    if (typeof s.addEventListener === "function") s.addEventListener("ended", done, { once: true });
    else s.onended = done;
  }
}

/**
 * Rain on a hard floor, as a buffer: at random moments a drop strikes — a
 * tiny damped ring at its own pitch (1.4–7 kHz), most of them faint, a few
 * big. Looped under the hiss it reads as rain close by. (Its length is one
 * that loops whole — audio/buffers.ts `loopLength`: the 129600 frames of
 * 2.7 s at 48 kHz are not, and silenced the desktop app within a second.)
 */
export function makeRainTexture(ctx: BaseAudioContext, seconds = TEXTURE_SECONDS, rate = TEXTURE_RATE, whole = true): AudioBuffer {
  const sr = ctx.sampleRate;
  // (`whole` false: the length it had first — RAIN_DEBUG.)
  const n = whole ? loopLength(sr, seconds) : Math.floor(seconds * sr);
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  const drops = Math.floor(seconds * rate);
  for (let k = 0; k < drops; k++) {
    const at = Math.floor(Math.random() * n);
    const big = Math.random() < 0.06;
    const amp = (big ? 0.5 : 0.12) * Math.pow(Math.random(), 1.6);
    const f = big ? between(900, 2400) : between(1400, 7000);
    const tau = (big ? between(1.2, 3.5) : between(0.25, 1.1)) / 1000;
    const len = Math.min(n - at, Math.floor(tau * 6 * sr));
    const w = (2 * Math.PI * f) / sr;
    for (let i = 0; i < len; i++) d[at + i]! += amp * Math.exp(-i / (tau * sr)) * Math.sin(w * i);
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]!));
  if (peak > 0) for (let i = 0; i < n; i++) d[i]! /= peak;
  return buf;
}

/**
 * Debug (`__scrim.ext.audio.oldRain`): the texture at the length it had before `loopLength` — 2.7 s cut to whole
 * frames, the 129600 at 48 kHz that silenced the desktop app. The app's sound check (desktop/sound-check.ts
 * `--old-rain`) plays its minute with it, to prove that it hears that fault and that the guard heals it.
 */
export const RAIN_DEBUG = { unwhole: false };

export class WeatherSound {
  private running = false;
  private sources: AudioScheduledSourceNode[] = [];
  private hiss: GainNode | null = null;
  private patter: GainNode | null = null;
  private roof: GainNode | null = null;
  private canvas: GainNode | null = null;
  private outside: BiquadFilterNode | null = null;
  private texture: AudioBuffer | null = null;
  private textureCtx: BaseAudioContext | null = null;
  private readonly applied = { hiss: -1, patter: -1, roof: -1, canvas: -1, cutoff: -1 };
  private quietSince = -Infinity;
  private nextDrip = 0;

  constructor(private readonly core: AudioCore) {}

  get active(): boolean {
    return this.running;
  }

  /** Follow the mix; build rain beds on demand, shut them down once faded to 0, and schedule roof drips. */
  update(mix: WeatherSoundMix, now = this.core.now): void {
    const ctx = this.core.ctx;
    if (!ctx) return;
    const rainOn = mix.hiss > BED_QUIET || mix.patter > BED_QUIET || mix.roof > BED_QUIET || mix.canvas > BED_QUIET;
    if (rainOn) {
      this.quietSince = -Infinity;
      if (!this.running) this.start(ctx, now);
    }
    if (this.running) {
      this.level(this.hiss, "hiss", mix.hiss * HISS_LEVEL, now);
      this.level(this.patter, "patter", mix.patter * PATTER_LEVEL, now);
      this.level(this.roof, "roof", mix.roof * ROOF_LEVEL, now);
      this.level(this.canvas, "canvas", mix.canvas * CANVAS_LEVEL, now);
      if (this.outside && Math.abs(this.applied.cutoff - mix.cutoff) > mix.cutoff * 0.03) {
        this.applied.cutoff = mix.cutoff;
        this.outside.frequency.setTargetAtTime(mix.cutoff, now, 0.25);
      }
      if (!rainOn) {
        if (this.quietSince === -Infinity || now < this.quietSince) this.quietSince = now;
        else if (now - this.quietSince >= SHUTDOWN_AFTER) this.shutdown(now, 0.05);
      }
    }
    if (mix.drips > 0.05 && now >= this.nextDrip) {
      this.drip(now + 0.02);
      this.nextDrip = now + -Math.log(1 - Math.random() * 0.999) / mix.drips;
    }
  }

  /** A running step on wet ground: a splash on the step's own voice (`level` 0..1, `puddles` 0..1 for a deeper slosh). */
  splash(v: Voice | null, level: number, puddles: number): void {
    if (!v || level < 0.03 || !this.core.ctx) return;
    this.core.burst(v.input, v.t, { freq: between(2000, 2800), freq1: 1300, q: 0.8, attack: 0.002, decay: between(0.05, 0.09), gain: 0.55 * level });
    if (puddles > 0.2) this.core.burst(v.input, v.t + 0.01, { freq: between(480, 700), freq1: 300, q: 1.2, attack: 0.004, decay: 0.12, gain: 0.4 * puddles * level });
  }

  /**
   * A running step in lying snow (`depth` 0..1): the crunch of packing snow — a rapid run of tiny crackles over
   * a soft, low thump — on the step's own voice.
   */
  crunch(v: Voice | null, depth: number): void {
    if (!v || depth < 0.2 || !this.core.ctx) return;
    const n = 4 + Math.floor(Math.random() * 4);
    let t = v.t;
    for (let k = 0; k < n; k++) {
      this.core.burst(v.input, t, { freq: between(1300, 3600), q: between(1.5, 4), attack: 0.0008, decay: between(0.004, 0.012), gain: between(0.25, 0.6) * depth });
      t += between(0.006, 0.016);
    }
    this.core.burst(v.input, v.t, { brown: true, type: "lowpass", freq: 320, q: 0.7, attack: 0.004, decay: 0.08, gain: 0.35 * depth });
  }

  /**
   * Thunder: at context time `at` (its flash plus the distance at 343 m/s), from a strike `distance` m off,
   * `strength` 0..1, panned toward it. A close one tears the air with a crack and a boom before it rolls; a far
   * one only rolls, lower, longer and softer. Straight into the effects bus (it is never budgeted away).
   */
  thunder(at: number, distance: number, strength: number, pan: number): void {
    const ctx = this.core.ctx;
    if (!ctx) return;
    const out = ctx.createGain();
    out.gain.value = THUNDER_LEVEL * Math.pow(Math.max(0.05, strength), 0.8);
    const air = ctx.createBiquadFilter();
    air.type = "lowpass";
    air.frequency.value = Math.max(260, 5200 / (1 + distance / 700));
    air.Q.value = 0.5;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    out.connect(air).connect(p).connect(this.core.sfx);
    const close = distance < CRACK_WITHIN;
    const swells = 4 + Math.floor(Math.random() * 4);
    let left = swells + (close ? 2 : 0);
    const onEnded = (): void => {
      if (--left > 0) return;
      for (const n of [out, air, p]) {
        try { n.disconnect(); } catch {}
      }
    };
    let t = at;
    if (close) {
      this.core.burst(out, t, { freq: 2600, freq1: 500, q: 0.45, attack: 0.003, decay: 0.28, gain: 1.1, onEnded });
      this.core.burst(out, t + 0.01, { brown: true, type: "lowpass", freq: 220, freq1: 55, q: 0.7, attack: 0.012, decay: 1.5, gain: 1.7, onEnded });
      t += 0.18;
    }
    // The roll: swells coming in over seconds (the stroke's far parts are farther), lower the farther off.
    const length = Math.min(9, 2.4 + distance / 800);
    const low = distance < 2500 ? 1 : 0.7;
    for (let k = 0; k < swells; k++) {
      const s = t + Math.pow(Math.random(), 1.4) * length * 0.75;
      const f = between(110, 300) * low;
      this.core.burst(out, s, { brown: true, type: "lowpass", freq: f, freq1: f * 0.6, q: 0.6, attack: between(0.08, 0.45), decay: between(0.9, 2.4), gain: between(0.45, 1) * (k === 0 && !close ? 1 : 0.8), onEnded });
    }
  }

  stop(): void {
    const ctx = this.core.ctx;
    this.nextDrip = 0;
    if (!ctx || !this.running) return;
    this.shutdown(ctx.currentTime, SWELL);
  }

  private shutdown(t: number, tail: number): void {
    const sources = this.sources;
    const roots: AudioNode[] = [];
    if (this.outside) roots.push(this.outside);
    if (this.roof) roots.push(this.roof);
    if (this.canvas) roots.push(this.canvas);
    for (const g of [this.hiss, this.patter, this.roof, this.canvas]) g?.gain.setTargetAtTime(0, t, Math.max(0.005, tail / 4));
    disconnectOnEnd(sources, roots);
    for (const s of sources) s.stop(t + tail);
    this.sources = [];
    this.hiss = this.patter = this.roof = this.canvas = null;
    this.outside = null;
    for (const k of Object.keys(this.applied) as (keyof WeatherSound["applied"])[]) this.applied[k] = -1;
    this.quietSince = -Infinity;
    this.running = false;
  }

  /** Debug: the beds stop and the texture is forgotten — the next rain makes another (as RAIN_DEBUG says). */
  retexture(): void {
    this.stop();
    this.texture = null;
    this.textureCtx = null;
  }

  private start(ctx: BaseAudioContext, at: number): void {
    this.running = true;
    this.quietSince = -Infinity;
    if (!this.texture || this.textureCtx !== ctx) {
      this.texture = makeRainTexture(ctx, TEXTURE_SECONDS, TEXTURE_RATE, !RAIN_DEBUG.unwhole);
      this.textureCtx = ctx;
    }
    // The rain outside, muffled from under a roof.
    this.outside = ctx.createBiquadFilter();
    this.outside.type = "lowpass";
    this.outside.frequency.value = 16000;
    this.outside.Q.value = 0.5;
    this.outside.connect(this.core.ambience);
    this.hiss = this.bed(ctx, this.outside);
    this.loop(ctx, this.core.noise, 1, at, [["highpass", 1700, 0.5], ["lowpass", 9000, 0.4]], this.hiss);
    this.patter = this.bed(ctx, this.outside);
    this.loop(ctx, this.texture, 1, at, [["highpass", 700, 0.5]], this.patter);
    this.roof = this.bed(ctx, this.core.ambience);
    this.loop(ctx, this.texture, 0.55, at, [["lowpass", 1400, 0.7]], this.roof);
    this.loop(ctx, this.core.brown, 1, at, [["lowpass", 260, 0.6]], this.roof, 0.6);
    this.canvas = this.bed(ctx, this.core.ambience);
    this.loop(ctx, this.texture, 1.35, at, [["bandpass", 3200, 0.9]], this.canvas);
  }

  private bed(ctx: BaseAudioContext, into: AudioNode): GainNode {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(into);
    return g;
  }

  /** A looping source through a chain of filters into `out` (at `gain`). */
  private loop(ctx: BaseAudioContext, buffer: AudioBuffer, rate: number, at: number, filters: readonly (readonly [BiquadFilterType, number, number])[], out: AudioNode, gain = 1): void {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    let node: AudioNode = src;
    for (const [type, freq, q] of filters) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      node = node.connect(f);
    }
    const g = ctx.createGain();
    g.gain.value = gain;
    node.connect(g).connect(out);
    src.start(at, Math.random() * buffer.duration);
    this.core.sources++;
    this.sources.push(src);
  }

  private level(g: GainNode | null, key: keyof WeatherSound["applied"], value: number, now: number): void {
    if (!g || Math.abs(this.applied[key] - value) < 1e-4) return;
    this.applied[key] = value;
    g.gain.setTargetAtTime(value, now, SWELL / 3);
  }

  /** A drip off a roof's edge: a small falling-pitch plink, somewhere to the side. */
  private drip(t: number): void {
    const ctx = this.core.ctx;
    if (!ctx) return;
    const out = ctx.createGain();
    out.gain.value = DRIP_LEVEL * between(0.4, 1);
    const pan = ctx.createStereoPanner();
    pan.pan.value = between(-0.7, 0.7);
    out.connect(pan).connect(this.core.ambience);
    const f = between(1300, 2700);
    let left = 2;
    const onEnded = (): void => {
      if (--left > 0) return;
      for (const n of [out, pan]) {
        try { n.disconnect(); } catch {}
      }
    };
    this.core.tone(out, t, { f0: f, f1: f * 0.62, glide: 0.035, attack: 0.002, decay: between(0.04, 0.08), gain: 1, onEnded });
    this.core.burst(out, t, { freq: f * 2.2, q: 2, attack: 0.001, decay: 0.012, gain: 0.3, onEnded });
  }
}
