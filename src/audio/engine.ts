/**
 * Web Audio core, ported from Sonic Sense's `audio/engine.ts`: buses, a
 * generated reverb, spatial channels and small synthesis helpers. Every sound
 * in the game is synthesized at runtime.
 *
 * Echo Strike adds: distance delay and air absorption (a channel is placed by
 * `spatial.ts`), wall-echo taps on a channel (`echoes.ts`), a voice budget
 * (`voices.ts`: a stolen voice fades out in 20 ms), a master low-pass the
 * flashbang closes (everything muffled) with a `post` bus after it for the
 * ringing, master / sfx / ambience volumes, and a brick-wall limiter so a
 * firefight never clips. It runs on a live AudioContext (unlocked by the first
 * user gesture) or on an OfflineAudioContext (tools/render-sounds.ts).
 *
 *   sfx ─┐                                         post (ringing) ─┐
 *   ambience ─┼─► mix ─► muffle low-pass ─► master (volume) ◄─────────┘ ─► compressor ─► limiter ─► out
 *   reverb ───┘
 */
import { clamp } from "../core/math";
import type { EchoTap } from "./echoes";
import type { Placement } from "./spatial";
import { VoiceBudget, type VoiceKind } from "./voices";

export interface Voice {
  /** Connect sources here. */
  input: GainNode;
  /** The voice's output (stealing fades this). */
  out: GainNode;
  /** Start time (context seconds), distance delay included. */
  t: number;
}

export interface Volumes {
  master: number;
  sfx: number;
  ambience: number;
}

export interface ChannelOptions {
  /** Reverb send (the room's enclosure adds to it). */
  reverb: number;
  /** Seconds it rings (voice budget). */
  dur: number;
  priority?: boolean;
}

const MASTER_LEVEL = 0.8;
/** Sounds start this far ahead of `currentTime`, so their first samples are never cut. */
const LEAD = 0.006;
const STEAL_FADE = 0.02;
/** Master low-pass wide open, and fully shut by a flashbang (Hz). */
const MUFFLE_OPEN = 20000;
const MUFFLE_SHUT = 280;
const TAP_PAN_SPREAD = 0.5;

type Ctor = new (opts?: AudioContextOptions) => AudioContext;

export class AudioCore {
  ctx: BaseAudioContext | null = null;
  sfx!: GainNode;
  ambience!: GainNode;
  reverbIn!: GainNode;
  /** After the muffle: the flashbang ringing (it must not muffle itself). */
  post!: GainNode;
  noise!: AudioBuffer;
  brown!: AudioBuffer;
  readonly budget = new VoiceBudget<GainNode>();
  /** Oscillators and noise sources started so far (debug stats). */
  sources = 0;
  private master!: GainNode;
  private muffleLp!: BiquadFilterNode;
  private offline = false;
  private volumes: Volumes = { master: 0.8, sfx: 1, ambience: 0.7 };
  private muffle = 0;

  /** True when sounds can be scheduled (a running live context, or an offline one). */
  get ready(): boolean {
    const ctx = this.ctx;
    return ctx !== null && (this.offline || ctx.state === "running");
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  get state(): string {
    return this.ctx?.state ?? "locked";
  }

  /** Create (first call) and resume the live context. Call from a user gesture; safe to repeat. */
  unlock(): void {
    if (!this.ctx) {
      const w = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
      const C = w.AudioContext ?? w.webkitAudioContext;
      if (!C) return;
      this.build(new C({ latencyHint: "interactive" }));
    }
    const ctx = this.ctx as AudioContext | null;
    if (ctx && !this.offline && ctx.state === "suspended") void ctx.resume().catch(() => {});
  }

  /** Render into a given context (an OfflineAudioContext for the WAV tool). */
  useContext(ctx: BaseAudioContext): void {
    this.offline = typeof AudioContext === "undefined" || !(ctx instanceof AudioContext);
    this.build(ctx);
  }

  /** Release the live context (the system's dispose). */
  close(): void {
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && !this.offline) void (ctx as AudioContext).close().catch(() => {});
  }

  setVolumes(v: Volumes): void {
    this.volumes.master = clamp(v.master, 0, 1);
    this.volumes.sfx = clamp(v.sfx, 0, 1);
    this.volumes.ambience = clamp(v.ambience, 0, 1);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master * MASTER_LEVEL, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.ambience.gain.setTargetAtTime(this.volumes.ambience, t, 0.05);
  }

  /** Close the master low-pass: 0 open, 1 everything muffled (flashbang). `at` defaults to now. */
  setMuffle(amount: number, at = this.now, smoothing = 0.06): void {
    const a = clamp(amount, 0, 1);
    if (!this.ctx || Math.abs(a - this.muffle) < 0.005) return;
    this.muffle = a;
    // Exponential in frequency, so the muffle feels even as it lifts.
    const f = MUFFLE_OPEN * Math.pow(MUFFLE_SHUT / MUFFLE_OPEN, a);
    this.muffleLp.frequency.setTargetAtTime(f, at, smoothing);
  }

  get muffled(): number {
    return this.muffle;
  }

  /**
   * A channel placed in the world: `p` gives its delay, gain, air low-pass
   * and pan. Returns null when the voice budget drops it.
   */
  channel(kind: VoiceKind, p: Placement, opts: ChannelOptions, enclosure = 0): Voice | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const t = ctx.currentTime + LEAD + p.delay;
    const out = ctx.createGain();
    if (!this.budget.admit(kind, ctx.currentTime, t + opts.dur, out, opts.priority)) return null;
    const stolen = this.budget.stolen;
    if (stolen) this.fadeOut(stolen);
    const input = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = p.cutoff;
    lp.Q.value = 0.5;
    const pan = ctx.createStereoPanner();
    pan.pan.value = p.pan;
    out.gain.value = p.gain;
    input.connect(lp).connect(pan).connect(out).connect(this.sfx);
    const sendLevel = opts.reverb * (0.6 + enclosure) * (p.muffled ? 0.5 : 1);
    if (sendLevel > 0.005) {
      const send = ctx.createGain();
      send.gain.value = sendLevel;
      out.connect(send).connect(this.reverbIn);
    }
    return { input, out, t };
  }

  /**
   * Fade a voice out; live, also cut it from the mix once silent, so the audio
   * thread stops pulling its still-scheduled sources (a stolen HE tail keeps
   * running for seconds otherwise).
   */
  private fadeOut(out: GainNode): void {
    const ctx = this.ctx!;
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(0, ctx.currentTime, STEAL_FADE / 3);
    if (!this.offline) setTimeout(() => out.disconnect(), STEAL_FADE * 4000);
  }

  /** Wall echoes: delayed, darkened copies of the voice, panned toward each wall (at most `max` taps). */
  echoes(v: Voice, taps: readonly EchoTap[], p: Placement, level = 1, max = taps.length): void {
    const ctx = this.ctx;
    if (!ctx || level <= 0) return;
    for (let i = 0; i < taps.length && i < max; i++) {
      const tap = taps[i]!;
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = Math.min(0.5, tap.delay);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = Math.min(tap.cutoff, p.cutoff);
      const g = ctx.createGain();
      g.gain.value = tap.gain * level;
      const pan = ctx.createStereoPanner();
      pan.pan.value = clamp(p.pan + tap.pan * TAP_PAN_SPREAD, -1, 1);
      v.input.connect(delay).connect(lp).connect(g).connect(pan).connect(v.out);
    }
  }

  /** Fade out every sounding voice (sandbox restart). */
  stopAll(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.budget.drain((g) => this.fadeOut(g));
  }

  /** Oscillator with an exponential pitch glide and a percussive envelope. */
  tone(
    out: AudioNode,
    t: number,
    opts: { type?: OscillatorType; f0: number; f1?: number; glide?: number; attack?: number; decay: number; gain: number; detune?: number },
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(opts.f0, t);
    if (opts.f1 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, opts.f1), t + (opts.glide ?? opts.decay));
    if (opts.detune) osc.detune.value = opts.detune;
    const env = ctx.createGain();
    const attack = opts.attack ?? 0.004;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + attack + opts.decay);
    osc.connect(env).connect(out);
    this.sources++;
    osc.start(t);
    osc.stop(t + attack + opts.decay + 0.05);
  }

  /** Filtered noise burst (white, or brown for rumble). */
  burst(
    out: AudioNode,
    t: number,
    opts: { type?: BiquadFilterType; freq: number; freq1?: number; q?: number; attack?: number; decay: number; gain: number; brown?: boolean },
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = opts.brown ? this.brown : this.noise;
    src.loop = true;
    const offset = Math.random() * (src.buffer.duration - 0.5);
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? "bandpass";
    const attack = opts.attack ?? 0.002;
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.freq1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(1, opts.freq1), t + attack + opts.decay);
    f.Q.value = opts.q ?? 1;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + attack + opts.decay);
    src.connect(f).connect(env).connect(out);
    this.sources++;
    src.start(t, offset);
    src.stop(t + attack + opts.decay + 0.05);
  }

  /** A struck resonant object: sine partials (ratio to `f`) that ring down, higher ones faster. */
  ring(out: AudioNode, t: number, f: number, partials: readonly number[], decay: number, gain: number): void {
    partials.forEach((ratio, i) => {
      this.tone(out, t, { f0: f * ratio, attack: 0.001, decay: decay / (1 + i * 0.6), gain: gain / (1 + i * 0.7) });
    });
  }

  /** A tiny mechanical click (a few ms of band-passed noise). */
  click(out: AudioNode, t: number, freq: number, gain: number, decay = 0.012, q = 4): void {
    this.burst(out, t, { freq, q, attack: 0.0008, decay, gain });
  }

  private build(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    this.muffle = 0;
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
    this.master = ctx.createGain();
    this.master.gain.value = this.volumes.master * MASTER_LEVEL;
    this.master.connect(comp).connect(limiter).connect(ctx.destination);

    this.muffleLp = ctx.createBiquadFilter();
    this.muffleLp.type = "lowpass";
    this.muffleLp.frequency.value = MUFFLE_OPEN;
    this.muffleLp.Q.value = 0.4;
    this.muffleLp.connect(this.master);
    const mix = ctx.createGain();
    mix.connect(this.muffleLp);
    this.post = ctx.createGain();
    this.post.connect(this.master);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.volumes.sfx;
    this.sfx.connect(mix);
    this.ambience = ctx.createGain();
    this.ambience.gain.value = this.volumes.ambience;
    this.ambience.connect(mix);

    this.noise = this.makeNoise(false);
    this.brown = this.makeNoise(true);
    const reverb = ctx.createConvolver();
    reverb.buffer = this.makeImpulse(1.9);
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 0.8;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.reverbIn.connect(reverb).connect(wet).connect(this.sfx);
  }

  private makeNoise(brown: boolean): AudioBuffer {
    const ctx = this.ctx!;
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
  private makeImpulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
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
}
