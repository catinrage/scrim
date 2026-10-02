/**
 * Web Audio core, ported from Sonic Sense's `audio/engine.ts`: buses, a
 * generated reverb, spatial channels and small synthesis helpers. Every sound
 * in the game is synthesized at runtime.
 *
 * Scrim adds: distance delay and air absorption (a channel is placed by
 * `spatial.ts`), wall-echo taps on a channel (`echoes.ts`), a voice budget
 * (`voices.ts`: a stolen voice fades out in 20 ms), a master low-pass the
 * flashbang closes (everything muffled) with a `post` bus after it for the
 * ringing, master / sfx / ambience volumes, a subsonic high-pass (the brown
 * noise tails and gliding thumps carry energy below hearing that would only
 * drive the compressor), a limiter so a firefight never clips, and a soft
 * clipper after it that rounds off the odd sample the limiter lets through.
 * A voice is disconnected once its budget time is up (or 80 ms after it is
 * stolen), so finished sounds leave the graph. It runs on a live AudioContext
 * (unlocked by the first user gesture) or on an OfflineAudioContext
 * (tools/render-sounds.ts). The live context is held still while the game is
 * (`hold`: paused, its tab hidden): suspended, so its clock stops and every
 * loop and tail waits where it is.
 *
 * The interface's sounds — the menus' ticks, a volume's preview — are not the
 * world's: they are heard over a paused match. Live, they have a chain and a
 * context of their own (audio/ui-bus.ts), which runs on while the world's is
 * held; nothing of the world is made into it. `ui` is its bus, `uiStart` its
 * clock, `uiReady` whether it can sound; the synthesis helpers below make
 * their sources in whichever context the node they are given lives in.
 *
 * The engine outlives a match (client/session): what a match sounds through
 * is its **mix** — the buses below up to the master — and when the match ends
 * the whole mix is taken off the output at once (`cut`: nothing made into it,
 * sounding or scheduled, is heard again) and a fresh one stands in its place.
 * The master chain, the noise and reverb buffers and the interface's chain stay.
 *
 *   sfx (snow's hush shelf) ─┐                      post (ringing) ─┐
 *   ambience ─┼─► mix ─► muffle low-pass ─────────────────────────────┴─► out ─► master (volume) ─► high-pass ─► compressor ─► limiter ─► clipper ─► destination
 *   reverb ───┘                                                         (the match's mix ends here)
 */
import { clamp } from "../core/math";
import { makeImpulse, makeNoise, softClipCurve } from "./buffers";
import type { EchoTap } from "./echoes";
import type { Placement } from "./spatial";
import { UiBus, type PreviewBus } from "./ui-bus";
import { VoiceBudget, type VoiceKind } from "./voices";

export interface Voice {
  /** Connect sources here. */
  input: GainNode;
  /** The voice's output (stealing fades this). */
  out: GainNode;
  /** Start time (context seconds), distance delay included. */
  t: number;
  /** Taken over by a newer sound and fading out: leave its gain alone. */
  stolen: boolean;
}

export interface Volumes {
  master: number;
  sfx: number;
  ambience: number;
  /** The interface's own level (absent: as it was). */
  ui?: number;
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
export const LEAD = 0.006;
const STEAL_FADE = 0.02;
/** Below this (Hz) nothing is heard, only headroom lost. */
const SUBSONIC = 25;
/** The soft clipper is straight up to this level, then bends smoothly toward CLIP_CEILING. */
const CLIP_KNEE = 0.85;
const CLIP_CEILING = 0.99;
const REVERB_SECONDS = 1.9;
/** Master low-pass wide open, and fully shut by a flashbang (Hz). */
const MUFFLE_OPEN = 20000;
const MUFFLE_SHUT = 280;
const TAP_PAN_SPREAD = 0.5;
/** Snow's hush: a high shelf this deep (dB) above this frequency (Hz) at full hush. */
const HUSH_FREQ = 2200;
const HUSH_DB = -11;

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
  /**
   * The interface's chain (audio/ui-bus.ts): the engine's, not a match's — a click is heard while one match is cut
   * and the next is made — and, live, on a context of its own: heard while the world's is held.
   */
  private readonly face = new UiBus();
  readonly budget = new VoiceBudget<Voice>();
  /** Oscillators and noise sources started so far (debug stats). */
  sources = 0;
  private master!: GainNode;
  /** The match's mix: where its buses leave for the master (`cut` takes it off, `fade` turns it down). */
  private mixOut!: GainNode;
  /** The reverb's impulse, made once (every mix has its own convolver over it: a tail ends with its match). */
  private impulse!: AudioBuffer;
  private muffleLp!: BiquadFilterNode;
  private offline = false;
  private volumes: Required<Volumes> = { master: 0.8, sfx: 1, ambience: 0.7, ui: 1 };
  private muffle = 0;
  /** Snow's hush (weather round): a high shelf on the sound effects, 0 open .. 1 a deep snowfall. */
  private hushShelf!: BiquadFilterNode;
  private hush = 0;
  /** Held still by the game (`hold`): the live context stays suspended, whatever unlocks it meanwhile. */
  private held = false;

  /** True when sounds can be scheduled (a running live context the game does not hold still, or an offline one). */
  get ready(): boolean {
    const ctx = this.ctx;
    return ctx !== null && (this.offline || (ctx.state === "running" && !this.held));
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  get state(): string {
    return this.ctx?.state ?? "locked";
  }

  /** The interface's bus (ui/kit/sounds.ts: the menus' ticks and signals). */
  get ui(): GainNode {
    return this.face.ui;
  }

  /** True when the interface's sounds can be scheduled: its own context running — whether the world's is held or not. */
  get uiReady(): boolean {
    return this.face.ready(this.ready);
  }

  /** When an interface sound scheduled now starts (its own context's seconds). */
  get uiStart(): number {
    return (this.face.ctx?.currentTime ?? 0) + LEAD;
  }

  /** The interface has a context of its own: what it sounds is heard while the world is held. */
  get uiSeparate(): boolean {
    return this.face.separate;
  }

  /** Where a preview of a bus's level is made (audio/previews.ts): beside the interface's bus, at that bus's level. */
  preview(bus: PreviewBus): GainNode {
    return this.face.preview(bus);
  }

  constructor() {
    this.budget.onRelease = (v) => v.out.disconnect();
  }

  /**
   * Create (first call) and resume the live context. Call from a user gesture; safe to repeat. While the game holds
   * it still (`hold`), it is made but not run: a click in the pause menu starts no sound.
   */
  unlock(): void {
    const made = !this.ctx;
    if (!this.ctx) {
      const w = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
      const C = w.AudioContext ?? w.webkitAudioContext;
      if (!C) return;
      let ctx: AudioContext;
      try {
        ctx = new C({ latencyHint: "interactive" });
      } catch {
        return; // No audio device (or too many contexts): the game runs silent, the next gesture tries again.
      }
      this.build(ctx);
      // The interface's own context; a browser that gives no second has it share the world's (and its holds).
      if (!this.face.open(C, this.volumes, MASTER_LEVEL)) this.face.share(ctx, this.master, this.volumes);
    }
    const ctx = this.ctx as AudioContext | null;
    if (!ctx || this.offline) return;
    // (The interface's context runs whether the world's is held or not.)
    this.face.resume();
    // Held still: one just made is told so (it would start by itself); one made before already was.
    if (this.held) {
      if (made) this.follow();
    } else if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  }

  /**
   * Hold the live context still, or let it run again (the game paused or its tab hidden, and back): suspended, its
   * clock stops — every loop, every tail and every sound scheduled ahead stays where it is, and goes on from there
   * when it resumes. `away`: the page itself is out of sight (its tab hidden) — then the interface's context rests
   * too. Safe to call every frame: a context is told only when what is asked of it changes.
   */
  hold(held: boolean, away = false): void {
    // The interface's own context goes on under a pause; it rests only while the page itself is out of sight.
    this.face.rest(away);
    if (held === this.held) return;
    this.held = held;
    this.follow();
  }

  /**
   * Suspend or resume the live context as `held` says — whatever its state reads now: a suspend or a resume asked for
   * a moment ago may not have settled yet, and the browser runs them in the order they were asked.
   */
  private follow(): void {
    const ctx = this.ctx as AudioContext | null;
    if (!ctx || this.offline || ctx.state === "closed") return;
    if (this.held) void ctx.suspend().catch(() => {});
    else void ctx.resume().catch(() => {});
  }

  /** Render into a given context (an OfflineAudioContext for the WAV tool). */
  useContext(ctx: BaseAudioContext): void {
    this.offline = typeof AudioContext === "undefined" || !(ctx instanceof AudioContext);
    this.build(ctx);
    // One context: the interface's chain is in it, under the same master.
    this.face.share(ctx, this.master, this.volumes);
  }

  /** Release the live contexts (the end of an engine that was one match's own; the page's is never closed). */
  close(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.face.close();
    if (ctx && !this.offline) void (ctx as AudioContext).close().catch(() => {});
  }

  /**
   * The world's sound ends (a match is over: client/session): the mix every voice, loop and tail of it was made into
   * is taken off the output — whatever was scheduled into it is never heard —, its voices are forgotten, and a fresh
   * mix stands in its place, at the same volumes, the ears open. The engine itself goes on.
   */
  cut(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.budget.drain(() => {});
    this.mixOut.disconnect();
    this.openMix(ctx);
  }

  /** Turn the world's sound down over about `seconds` (a match going under the curtain), ahead of `cut`; the UI's bus stays up. */
  fade(seconds: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.mixOut.gain.cancelScheduledValues(ctx.currentTime);
    this.mixOut.gain.setTargetAtTime(0, ctx.currentTime, Math.max(0.005, seconds / 4));
  }

  setVolumes(v: Volumes): void {
    this.volumes.master = clamp(v.master, 0, 1);
    this.volumes.sfx = clamp(v.sfx, 0, 1);
    this.volumes.ambience = clamp(v.ambience, 0, 1);
    this.volumes.ui = clamp(v.ui ?? this.volumes.ui, 0, 1);
    if (!this.ctx) return;
    this.face.setVolumes(this.volumes, MASTER_LEVEL);
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master * MASTER_LEVEL, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.ambience.gain.setTargetAtTime(this.volumes.ambience, t, 0.05);
  }

  /**
   * Close the master low-pass: 0 open, 1 everything muffled (flashbang), from
   * `at` (default now). The latest call wins: a change still scheduled ahead
   * (a bang yet to arrive) is dropped.
   */
  setMuffle(amount: number, at = this.now, smoothing = 0.06): void {
    const a = clamp(amount, 0, 1);
    if (!this.ctx || Math.abs(a - this.muffle) < 0.005) return;
    this.muffle = a;
    // Exponential in frequency, so the muffle feels even as it lifts.
    const f = MUFFLE_OPEN * Math.pow(MUFFLE_SHUT / MUFFLE_OPEN, a);
    const freq = this.muffleLp.frequency;
    freq.cancelScheduledValues(Math.min(at, this.now));
    freq.setTargetAtTime(f, at, smoothing);
  }

  get muffled(): number {
    return this.muffle;
  }

  /**
   * Snow on the ground and in the air hushes the world (weather round): the
   * sound effects lose their top end, up to HUSH_DB above HUSH_FREQ. 0 open,
   * 1 a deep snowfall; moves the param only on a change.
   */
  setHush(amount: number, at = this.now): void {
    const a = clamp(amount, 0, 1);
    if (!this.ctx || Math.abs(a - this.hush) < 0.01) return;
    this.hush = a;
    this.hushShelf.gain.setTargetAtTime(HUSH_DB * a, at, 0.6);
  }

  /** When a sound scheduled now starts (context seconds): `currentTime` plus the lead. */
  get start(): number {
    return (this.ctx?.currentTime ?? 0) + LEAD;
  }

  /**
   * A channel placed in the world: `p` gives its delay, gain, air low-pass
   * and pan; `at` is when the event happens (its distance delay comes on
   * top). Returns null when the voice budget drops it.
   */
  channel(kind: VoiceKind, p: Placement, opts: ChannelOptions, enclosure = 0, at = this.start): Voice | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const t = at + p.delay;
    const out = ctx.createGain();
    const input = ctx.createGain();
    const voice: Voice = { input, out, t, stolen: false };
    // Admitted (and older voices expired and released) by the context's clock, never ahead of it: a voice whose
    // time runs out between now and `at` is still sounding.
    if (!this.budget.admit(kind, ctx.currentTime, t + opts.dur, voice, opts.priority)) return null;
    const stolen = this.budget.stolen;
    if (stolen) this.fadeOut(stolen);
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
    return voice;
  }

  /**
   * Fade a voice out; live, also cut it from the mix once silent, so the audio
   * thread stops pulling its still-scheduled sources (a stolen HE tail keeps
   * running for seconds otherwise).
   */
  private fadeOut(v: Voice): void {
    const ctx = this.ctx!;
    v.stolen = true;
    v.out.gain.cancelScheduledValues(ctx.currentTime);
    v.out.gain.setTargetAtTime(0, ctx.currentTime, STEAL_FADE / 3);
    if (!this.offline) setTimeout(() => v.out.disconnect(), STEAL_FADE * 4000);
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
    this.budget.drain((v) => this.fadeOut(v));
  }

  /** The context a node lives in: the interface's own for a node of its chain, else the world's. */
  private ctxOf(out: AudioNode): BaseAudioContext {
    const own = this.face.separate ? this.face.ctx : null;
    return own !== null && out.context === own ? own : this.ctx!;
  }

  /** Oscillator with an exponential pitch glide and a percussive envelope. */
  tone(
    out: AudioNode,
    t: number,
    opts: { type?: OscillatorType; f0: number; f1?: number; glide?: number; attack?: number; decay: number; gain: number; detune?: number },
  ): void {
    const ctx = this.ctxOf(out);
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
    const ctx = this.ctxOf(out);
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
    this.master = ctx.createGain();
    this.master.gain.value = this.volumes.master * MASTER_LEVEL;
    const clipper = ctx.createWaveShaper();
    clipper.curve = softClipCurve(CLIP_KNEE, CLIP_CEILING);
    clipper.oversample = "2x";
    this.master.connect(subsonic).connect(comp).connect(limiter).connect(clipper).connect(ctx.destination);

    this.noise = makeNoise(ctx, false);
    this.brown = makeNoise(ctx, true);
    this.impulse = makeImpulse(ctx, REVERB_SECONDS);
    this.openMix(ctx);
  }

  /** A mix for the world's sound (see the header): its buses, its muffle and hush, its reverb — into the master. */
  private openMix(ctx: BaseAudioContext): void {
    this.muffle = 0;
    this.hush = 0;
    this.mixOut = ctx.createGain();
    this.mixOut.connect(this.master);

    this.muffleLp = ctx.createBiquadFilter();
    this.muffleLp.type = "lowpass";
    this.muffleLp.frequency.value = MUFFLE_OPEN;
    this.muffleLp.Q.value = 0.4;
    this.muffleLp.connect(this.mixOut);
    const mix = ctx.createGain();
    mix.connect(this.muffleLp);
    this.post = ctx.createGain();
    this.post.connect(this.mixOut);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.volumes.sfx;
    this.hushShelf = ctx.createBiquadFilter();
    this.hushShelf.type = "highshelf";
    this.hushShelf.frequency.value = HUSH_FREQ;
    this.hushShelf.gain.value = 0;
    this.sfx.connect(this.hushShelf).connect(mix);
    this.ambience = ctx.createGain();
    this.ambience.gain.value = this.volumes.ambience;
    this.ambience.connect(mix);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse;
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 0.8;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.reverbIn.connect(reverb).connect(wet).connect(this.sfx);
  }
}
