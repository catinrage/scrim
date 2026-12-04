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
 * A guard listens to the master chain (audio/guard.ts; `watch`, once a frame):
 * a filter or a compressor that was handed a sample that is no number gives
 * nothing else out ever after, so when the chain carries one — or is handed a
 * level no sound reaches — the mix is cut as at a match's end, the chain
 * (high-pass, compressor, limiter, clipper) is made anew, and whoever keeps
 * loops in the mix starts them again.
 *
 *   sfx (snow's hush shelf) ─┐                      post (ringing) ─┐
 *   ambience ─┼─► mix ─► muffle low-pass ─────────────────────────────┴─► out ─► master (volume) ─► high-pass ─► compressor ─► limiter ─► clipper ─► destination
 *   reverb ───┘                                                         (the match's mix ends here)
 */
import { clamp } from "../core/math";
import { acquireAroundPanner, faceTheScreen, releaseAroundPanner } from "./around";
import { makeImpulse, makeNoise } from "./buffers";
import type { EchoTap } from "./echoes";
import { SoundGuard, type Bus, type FaultWord, type GuardStats, type MixPoint } from "./guard";
import { masterChain } from "./master-chain";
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
  // appended (footsteps heard all round the head)
  /** Placed all round the head by the placement's direction (audio/around.ts: an HRTF panner), not panned by screen x. */
  around?: boolean;
}

const MASTER_LEVEL = 0.8;
/** Sounds start this far ahead of `currentTime`, so their first samples are never cut. */
export const LEAD = 0.006;
const STEAL_FADE = 0.02;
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
  /** After the muffle: unmuffled post-mix bus (announcer, scripts). */
  post!: GainNode;
  /** After the muffle, scaled by Effects (`sfx`) volume: flashbang tinnitus ringing. */
  postSfx!: GainNode;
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
  /** The master chain's last node (the clipper): what the output is given. */
  private chainEnd!: AudioNode;
  /** The guard on the master chain (audio/guard.ts); null: an engine made without one (the render tool's comparison). */
  private readonly guard: SoundGuard | null;
  /**
   * Hears every fault the sound was restarted for, once it is named — the world's, and the interface's chain's: the
   * page says so (ui/sound-notice.ts: `announce`, the first time alone).
   */
  onFault: ((word: FaultWord) => void) | null = null;
  /** The match's mix: where its buses leave for the master (`cut` takes it off, `fade` turns it down). */
  private mixOut!: GainNode;
  /** The reverb's return into the effects' bus. */
  private wet!: GainNode;
  /** Where the effects (through their shelf) and the ambience meet, before the muffle. */
  private dry!: GainNode;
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
  /** Pooled HRTF panner metadata for active spatial voices (disconnected & returned on ended / release / cut). */
  private readonly voiceNodes = new WeakMap<Voice, { lp: BiquadFilterNode; panner: PannerNode | null; ctx: BaseAudioContext; pending: number }>();
  private readonly inputVoice = new WeakMap<AudioNode, Voice>();
  private readonly fading = new Map<Voice, ReturnType<typeof setTimeout>>();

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

  /** Subscribe to interface-chain heals (audio/ui-bus.ts) so persistent UI audio can re-attach to the rebuilt `ui` bus. */
  onUiHeal(fn: () => void): () => void {
    return this.face.onHeal(fn);
  }

  /** `guard: false`: no guard on the chain — not a node of it is made (tools/render-sounds.ts compares the two). */
  constructor(opts: { readonly guard?: boolean } = {}) {
    this.guard = opts.guard === false ? null : new SoundGuard();
    this.budget.onRelease = (v) => this.releaseVoice(v);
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
      // (Its chain has a guard of its own, which writes in the engine's book.)
      if (!this.face.open(C, this.volumes, MASTER_LEVEL, this.guard ? new SoundGuard(this.guard.book) : null)) this.face.share(ctx, this.master, this.volumes);
    }
    const ctx = this.ctx as AudioContext | null;
    if (!ctx || this.offline) return;
    // (The interface's context runs whether the world's is held or not.)
    this.face.resume();
    // Held still: one just made is told so (it would start by itself); one made before already was.
    if (this.held) {
      if (made) this.follow();
    } else if (ctx.state === "suspended" || (ctx.state as string) === "interrupted") void ctx.resume().catch(() => {});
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
    this.budget.drain((v) => this.releaseVoice(v));
    for (const v of [...this.fading.keys()]) this.releaseVoice(v);
    this.fading.clear();
    this.guard?.cancel();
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
    this.swapMix(ctx);
    // (Another match's mix: cancel any pending post-heal probe from the last one, and reset its strikes.)
    this.guard?.cancel();
    this.guard?.book.fresh();
  }

  /** The mix off the output, its voices forgotten, and a fresh one in its place. */
  private swapMix(ctx: BaseAudioContext): void {
    this.budget.drain((v) => this.releaseVoice(v));
    for (const v of [...this.fading.keys()]) this.releaseVoice(v);
    this.fading.clear();
    this.mixOut.disconnect();
    this.openMix(ctx);
  }

  /**
   * The guard's look at the master chain (audio/guard.ts), once a frame: a few times a second it reads what the chain
   * is handed and what it gives out — nothing is allocated while all is well. True: a fault was found and healed —
   * the world's mix was cut and the chain made anew, so whoever keeps loops in the mix starts them again (the
   * director). The fault is named a reading later, and `onFault` hears it.
   */
  watch(): boolean {
    const ctx = this.ctx;
    const guard = this.guard;
    if (!ctx || !guard || this.offline) return false;
    // The interface's own chain, which runs on while the world is held (audio/ui-bus.ts).
    const said = this.face.watch(this.volumes, MASTER_LEVEL);
    if (said) this.onFault?.(said);
    // (Held still, the world's taps hold what they heard last: nothing new to judge.)
    if (!this.ready) return false;
    const word = guard.check(ctx.currentTime);
    if (!word) return false;
    if ("fault" in word) {
      this.heal(ctx, guard);
      return true;
    }
    if (word.silence) this.silence(word.silence);
    this.onFault?.(word);
    return false;
  }

  /** What the guard has done so far: the restarts, the first fault and the last, the buses left out (debug stats). */
  get guarded(): GuardStats {
    return this.guard?.stats() ?? { restarts: 0, first: null, last: null, silenced: [] };
  }

  /** Debug (the shot harness looks at a poisoned chain before it is healed): the guard reads nothing while it is off. */
  armGuard(on: boolean): void {
    if (this.guard) this.guard.armed = on;
  }

  /** The master chain's two ends, for a meter (audio/meter.ts): what it is handed, and what it gives the output. */
  get chain(): { readonly input: AudioNode; readonly output: AudioNode } {
    return { input: this.master, output: this.chainEnd };
  }

  /**
   * Heal a faulty chain: the mix that carried the fault is cut from the output, as at a match's end, and the chain —
   * whose filter and compressors hold the fault for good — is taken off the master and off the output, and made anew.
   * The mix that was cut is the guard's to look at once more (which bus it was on).
   */
  private heal(ctx: BaseAudioContext, guard: SoundGuard): void {
    const cut: Record<MixPoint, AudioNode> = { ambience: this.ambience, effects: this.sfx, send: this.reverbIn, reverb: this.wet, post: this.post, shelf: this.hushShelf, dry: this.muffleLp };
    this.swapMix(ctx);
    this.master.disconnect();
    this.chainEnd.disconnect();
    this.openChain(ctx);
    // A bus left out of the mix stays out of the fresh one.
    for (const bus of guard.book.silenced) this.silence(bus);
    guard.healed(ctx, cut);
  }

  /**
   * Leave a bus out of the mix in play (it failed too often: audio/guard.ts `GUARD.strikes`): what is made into it is
   * not heard. Its way into the mix alone is taken: whoever else listens to it (a meter) still does.
   */
  private silence(bus: Bus): void {
    try {
      if (bus === "ambience") this.ambience.disconnect(this.dry);
      else if (bus === "effects") this.sfx.disconnect(this.hushShelf);
      else if (bus === "reverb") this.wet.disconnect(this.sfx);
      else this.post.disconnect(this.mixOut);
    } catch {
      // Out of the mix already (a browser throws at a connection that is not there): nothing to take.
    }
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
    this.postSfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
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
    out.gain.value = p.gain;
    const pan = this.panner(ctx, p, opts.around === true);
    if (pan.pooled) {
      this.voiceNodes.set(voice, { lp, panner: pan.node as PannerNode, ctx, pending: 0 });
      this.inputVoice.set(input, voice);
    }
    input.connect(lp).connect(pan.node).connect(out).connect(this.sfx);
    const sendLevel = opts.reverb * (0.6 + enclosure) * (p.muffled ? 0.5 : 1);
    if (sendLevel > 0.005) {
      const send = ctx.createGain();
      send.gain.value = sendLevel;
      out.connect(send).connect(this.reverbIn);
    }
    return voice;
  }

  /** A voice's panner: pooled HRTF all round the head where requested and supported, else a stereo panner. */
  private panner(ctx: BaseAudioContext, p: Placement, around: boolean): { node: AudioNode; pooled: boolean } {
    const x = p.dirX ?? 0;
    const y = p.dirY ?? 0;
    if (around && (x !== 0 || y !== 0)) {
      const hrtf = acquireAroundPanner(ctx, x, y);
      if (hrtf) return { node: hrtf, pooled: true };
    }
    const pan = ctx.createStereoPanner();
    pan.pan.value = p.pan;
    return { node: pan, pooled: false };
  }

  /** Disconnect a voice's low-pass and return its pooled HRTF panner once its dry sources finish (idempotent). */
  private releasePanner(v: Voice): void {
    const meta = this.voiceNodes.get(v);
    if (!meta || !meta.panner) return;
    const panner = meta.panner;
    meta.panner = null;
    try {
      meta.lp.disconnect();
    } catch {
      // Already disconnected.
    }
    releaseAroundPanner(meta.ctx, panner);
  }

  /** Disconnect a finished, stolen or drained voice and return any pooled HRTF panner. */
  private releaseVoice(v: Voice): void {
    const timer = this.fading.get(v);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.fading.delete(v);
    }
    this.releasePanner(v);
    this.voiceNodes.delete(v);
    try {
      v.out.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  /** Track sources attached to a pooled voice's input so its HRTF panner returns as soon as they end. */
  private trackSource(out: AudioNode, src: AudioScheduledSourceNode): void {
    const voice = this.inputVoice.get(out);
    if (!voice) return;
    const meta = this.voiceNodes.get(voice);
    if (!meta || !meta.panner || typeof src.addEventListener !== "function") return;
    meta.pending++;
    src.addEventListener(
      "ended",
      () => {
        if (--meta.pending <= 0) this.releasePanner(voice);
      },
      { once: true },
    );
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
    if (!this.offline) {
      this.fading.set(v, setTimeout(() => this.releaseVoice(v), STEAL_FADE * 4000));
    }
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
    opts: { type?: OscillatorType; f0: number; f1?: number; glide?: number; attack?: number; decay: number; gain: number; detune?: number; onEnded?: () => void },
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
    this.trackSource(out, osc);
    if (opts.onEnded && typeof osc.addEventListener === "function") osc.addEventListener("ended", opts.onEnded, { once: true });
    this.sources++;
    osc.start(t);
    osc.stop(t + attack + opts.decay + 0.05);
  }

  /** Filtered noise burst (white, or brown for rumble). */
  burst(
    out: AudioNode,
    t: number,
    opts: { type?: BiquadFilterType; freq: number; freq1?: number; q?: number; attack?: number; decay: number; gain: number; brown?: boolean; onEnded?: () => void },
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
    this.trackSource(out, src);
    if (opts.onEnded && typeof src.addEventListener === "function") src.addEventListener("ended", opts.onEnded, { once: true });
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
    this.master = ctx.createGain();
    this.master.gain.value = this.volumes.master * MASTER_LEVEL;
    this.openChain(ctx);

    this.noise = makeNoise(ctx, false);
    this.brown = makeNoise(ctx, true);
    this.impulse = makeImpulse(ctx, REVERB_SECONDS);
    this.openMix(ctx);
    // The listener as the overhead camera sees it: screen-up ahead (a footstep behind is behind).
    faceTheScreen(ctx);
  }

  /** The master chain (audio/master-chain.ts), and the guard's taps on its two ends. */
  private openChain(ctx: BaseAudioContext): void {
    this.chainEnd = masterChain(ctx, this.master);
    this.guard?.tap(ctx, this.master, this.chainEnd);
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
    this.dry = ctx.createGain();
    this.dry.connect(this.muffleLp);
    this.post = ctx.createGain();
    this.post.connect(this.mixOut);
    this.postSfx = ctx.createGain();
    this.postSfx.gain.value = this.volumes.sfx;
    this.postSfx.connect(this.post);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.volumes.sfx;
    this.hushShelf = ctx.createBiquadFilter();
    this.hushShelf.type = "highshelf";
    this.hushShelf.frequency.value = HUSH_FREQ;
    this.hushShelf.gain.value = 0;
    this.sfx.connect(this.hushShelf).connect(this.dry);
    this.ambience = ctx.createGain();
    this.ambience.gain.value = this.volumes.ambience;
    this.ambience.connect(this.dry);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse;
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 0.8;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.5;
    this.reverbIn.connect(reverb).connect(this.wet).connect(this.sfx);
  }
}
