/**
 * A saw's engine (Phase 4's chainsaw; its look's `sound.engine`, an
 * EngineVoice): a voice that runs while the saw is in hand with fuel in its
 * tank, driven every frame by the audio director from the sim (the item's
 * spin: its revs), as the minigun's loops are (audio/spin-loops.ts):
 *
 * - the two-stroke: a sawtooth at the firing rate — a lumpy putter at idle
 *   (`idle` Hz, its exhaust popping: band-passed noise gated at the same
 *   rate), climbing under throttle to a raw howl (`full` Hz) as its low-pass
 *   opens;
 * - the chain's scream over it: noise in a band round `scream` Hz and a
 *   whine two octaves over the firing, rising with the revs;
 * - biting (the director's `onBite`: its teeth in a body or a wall in the
 *   last moment): the engine bogs down (its pitch sags) and chatters — a wet
 *   rip in flesh, a metallic shriek on stone and steel;
 * - placed like any sound (distance, the air, walls, pan) — and heard far: a
 *   chainsaw carries.
 *
 * The director keeps the nearest MAX_ENGINES; one is started when a saw with
 * fuel comes into a hand and stopped when it leaves it, runs dry or its
 * soldier dies. tools/render-sounds.ts drives the same class through a
 * scripted rev (the jobs `chainsaw-*`).
 */
import type { EngineVoice } from "../client/looks";
import type { AudioCore } from "./engine";
import { place, type Placement } from "./spatial";
import { spent } from "../sim/items/inventory";

/** The most engines heard at once (the nearest). */
export const MAX_ENGINES = 3;
/** How quickly the engine follows its revs and its holder's moves (s, a time constant). */
const FOLLOW = 0.04;
/** How far a running saw is heard: half as loud at 11 m, gone at 130 m. */
export const ENGINE_REACH = { half: 11, max: 130 } as const;
/** A bite this recent (sim s) means the teeth are in something. */
const BITING = 0.12;

/** What the teeth are in: nothing, a body, a wall. */
export type Bite = "none" | "flesh" | "wall";

export class EngineLoop {
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private readonly offsets = new Map<AudioScheduledSourceNode, number>();
  private readonly out: GainNode;
  private readonly air: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly fire: OscillatorNode;
  private readonly body: BiquadFilterNode;
  private readonly bodyGain: GainNode;
  private readonly pops: GainNode;
  private readonly popGate: GainNode;
  private readonly popPulse: OscillatorNode;
  private readonly whine: OscillatorNode;
  private readonly whineGain: GainNode;
  private readonly scream: GainNode;
  private readonly screamBand: BiquadFilterNode;
  private readonly chatter: GainNode;
  private readonly chatterBand: BiquadFilterNode;
  private readonly chatterPulse: OscillatorNode;
  private readonly chatterDepth: GainNode;
  private stopped = false;

  constructor(
    private readonly core: AudioCore,
    readonly voice: EngineVoice,
    at = core.start,
  ) {
    const ctx = core.ctx!;
    const v = voice;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.air = ctx.createBiquadFilter();
    this.air.type = "lowpass";
    this.air.Q.value = 0.5;
    this.pan = ctx.createStereoPanner();
    this.air.connect(this.pan).connect(this.out).connect(core.sfx);
    const send = ctx.createGain();
    send.gain.value = 0.22;
    this.out.connect(send).connect(core.reverbIn);

    // The two-stroke's firing: a sawtooth through a low-pass that opens with the revs.
    this.fire = this.osc("sawtooth", v.idle);
    this.body = ctx.createBiquadFilter();
    this.body.type = "lowpass";
    this.body.Q.value = 2.2;
    this.body.frequency.value = 380;
    this.bodyGain = ctx.createGain();
    this.bodyGain.gain.value = 0;
    this.fire.connect(this.body).connect(this.bodyGain).connect(this.air);

    // Its exhaust popping: noise in a low band gated at the firing rate (a square pulse: a pop each stroke).
    const noise = this.noise(core.noise);
    const popBand = ctx.createBiquadFilter();
    popBand.type = "bandpass";
    popBand.frequency.value = 520;
    popBand.Q.value = 0.9;
    this.pops = ctx.createGain();
    this.pops.gain.value = 0;
    this.popGate = ctx.createGain();
    this.popGate.gain.value = 0;
    noise.connect(popBand).connect(this.popGate).connect(this.pops).connect(this.air);
    this.popPulse = this.osc("square", v.idle);
    const popDepth = ctx.createGain();
    popDepth.gain.value = 0.5;
    this.popPulse.connect(popDepth).connect(this.popGate.gain);

    // The chain: a whine two octaves over the firing, and a screaming band of noise, both with the revs.
    this.whine = this.osc("sawtooth", v.idle * 4);
    const whineBand = ctx.createBiquadFilter();
    whineBand.type = "bandpass";
    whineBand.frequency.value = v.scream * 1.6;
    whineBand.Q.value = 3;
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.whine.connect(whineBand).connect(this.whineGain).connect(this.air);
    const hiss = this.noise(core.noise);
    this.screamBand = ctx.createBiquadFilter();
    this.screamBand.type = "bandpass";
    this.screamBand.frequency.value = v.scream;
    this.screamBand.Q.value = 2.4;
    this.scream = ctx.createGain();
    this.scream.gain.value = 0;
    hiss.connect(this.screamBand).connect(this.scream).connect(this.air);

    // Biting: a chatter — noise pulsed fast and unevenly, wet and low in flesh, bright on stone.
    const grit = this.noise(core.noise);
    this.chatterBand = ctx.createBiquadFilter();
    this.chatterBand.type = "bandpass";
    this.chatterBand.frequency.value = 900;
    this.chatterBand.Q.value = 1.4;
    this.chatter = ctx.createGain();
    this.chatter.gain.value = 0;
    grit.connect(this.chatterBand).connect(this.chatter).connect(this.air);
    this.chatterPulse = this.osc("square", 31);
    this.chatterDepth = ctx.createGain();
    this.chatterDepth.gain.value = 0;
    this.chatterPulse.connect(this.chatterDepth).connect(this.chatter.gain);
    for (const n of this.nodes) (n as AudioBufferSourceNode).start(at, this.offsets.get(n) ?? 0);
  }

  private osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.core.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    this.nodes.push(o);
    this.core.sources++;
    return o;
  }

  private noise(buffer: AudioBuffer): AudioBufferSourceNode {
    const src = this.core.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    this.offsets.set(src, Math.random() * (buffer.duration - 0.5));
    this.nodes.push(src);
    this.core.sources++;
    return src;
  }

  /**
   * Follow the saw at context time `t`: its revs (0 idle .. 1 full), what its teeth are in, and where it is heard
   * (`p`). Moves only the parameters; allocates nothing.
   */
  follow(t: number, revs: number, bite: Bite, p: Placement): void {
    if (this.stopped) return;
    const v = this.voice;
    const r = Math.max(0, Math.min(1, revs));
    // Biting bogs it down: the pitch sags as the chain meets the load.
    const bog = bite === "none" ? 1 : bite === "flesh" ? 0.84 : 0.9;
    const f = (v.idle + (v.full - v.idle) * Math.pow(r, 0.8)) * bog;
    this.fire.frequency.setTargetAtTime(f, t, FOLLOW);
    this.popPulse.frequency.setTargetAtTime(f, t, FOLLOW);
    this.whine.frequency.setTargetAtTime(f * 4, t, FOLLOW);
    // A low, lumpy putter at idle; the howl opens up under throttle.
    this.body.frequency.setTargetAtTime(520 + 3800 * r * r, t, FOLLOW);
    // Idling it is a soft putter (a chainsaw idles some 20 dB under its scream); the howl comes with the throttle.
    this.bodyGain.gain.setTargetAtTime(v.gain * (0.16 + 0.84 * r), t, FOLLOW);
    // The pops stand out at idle, drown in the howl at full revs.
    const pop = v.gain * (0.34 - 0.2 * r);
    this.pops.gain.setTargetAtTime(pop * 0.5, t, FOLLOW);
    this.whineGain.gain.setTargetAtTime(v.gain * 0.22 * r * r, t, FOLLOW);
    this.screamBand.frequency.setTargetAtTime(v.scream * (0.75 + 0.45 * r) * bog, t, FOLLOW);
    this.scream.gain.setTargetAtTime(v.gain * 0.8 * r * r, t, FOLLOW);
    const chew = bite === "none" ? 0 : v.gain * (bite === "flesh" ? 0.9 : 1.1) * (0.4 + 0.6 * r);
    this.chatterBand.frequency.setTargetAtTime(bite === "flesh" ? 420 : 2300, t, 0.01);
    this.chatter.gain.setTargetAtTime(chew * 0.5, t, 0.015);
    this.chatterDepth.gain.setTargetAtTime(chew * 0.5, t, 0.015);
    this.out.gain.setTargetAtTime(p.gain, t, FOLLOW);
    this.air.frequency.setTargetAtTime(p.cutoff, t, FOLLOW);
    this.pan.pan.setTargetAtTime(p.pan, t, FOLLOW);
  }

  /** Cut it at `t` (a sputter out: its gain falls over a tenth of a second) and let its nodes go. */
  stop(t = this.core.start): void {
    if (this.stopped) return;
    this.stopped = true;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.05);
    for (const n of this.nodes) n.stop(t + 0.4);
    this.nodes[0]?.addEventListener("ended", () => this.out.disconnect());
  }

  get active(): boolean {
    return !this.stopped;
  }
}

/** What the engines need of a soldier: where it is, whether alive, what is in hand (its revs and its tank). */
export interface EngineHolder {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly alive: boolean;
  readonly items: readonly { readonly uid: number; readonly def: string; readonly spin: number; readonly mag?: number }[];
  readonly hand: number;
}

/**
 * The running saws heard now: the nearest MAX_ENGINES soldiers holding one with fuel in its tank, each its engine,
 * followed every frame; an engine stops when its saw leaves the hand, runs dry, its soldier dies, or a nearer one
 * takes its place.
 */
export class EngineLoops {
  private readonly loops = new Map<number, EngineLoop>();
  private readonly bites = new Map<number, { at: number; what: Bite }>();
  private readonly placement: Placement = { delay: 0, gain: 0, cutoff: 18000, pan: 0, distance: 0, muffled: false };
  private readonly near: { id: number; d: number; voice: EngineVoice; revs: number; x: number; y: number }[] = [];

  constructor(private readonly core: AudioCore) {}

  /** The teeth of soldier `soldierId`'s saw met a body or a wall at sim time `simTime`. */
  onBite(soldierId: number, what: Exclude<Bite, "none">, simTime: number): void {
    const b = this.bites.get(soldierId);
    // A body bites harder than the wall beside it (both in one pulse: flesh).
    if (b && b.at === simTime && b.what === "flesh") return;
    this.bites.set(soldierId, { at: simTime, what });
  }

  /**
   * One frame: the listener at (lx, ly) with `viewWidth` metres across the screen; `blocked` says a wall stands
   * between it and a point; `voiceOf` finds an item's engine voice (its look's).
   */
  follow(soldiers: readonly EngineHolder[], simTime: number, lx: number, ly: number, viewWidth: number, blocked: (x: number, y: number) => boolean, voiceOf: (item: string) => EngineVoice | undefined): void {
    if (!this.core.ready) return;
    const near = this.near;
    near.length = 0;
    for (const s of soldiers) {
      if (!s.alive) continue;
      const it = s.items.find((i) => i.uid === s.hand);
      const voice = it ? voiceOf(it.def) : undefined;
      if (!it || !voice || spent(it)) continue;
      near.push({ id: s.id, d: Math.hypot(s.x - lx, s.y - ly), voice, revs: it.spin, x: s.x, y: s.y });
    }
    near.sort((a, b) => a.d - b.d);
    if (near.length > MAX_ENGINES) near.length = MAX_ENGINES;
    const t = this.core.start;
    for (const [id, loop] of this.loops) {
      if (near.some((n) => n.id === id)) continue;
      loop.stop(t);
      this.loops.delete(id);
    }
    for (const n of near) {
      const p = this.placement;
      if (!place(p, n.x, n.y, lx, ly, viewWidth, ENGINE_REACH, blocked(n.x, n.y))) p.gain = 0;
      let loop = this.loops.get(n.id);
      if (!loop) {
        loop = new EngineLoop(this.core, n.voice, t);
        this.loops.set(n.id, loop);
      }
      const b = this.bites.get(n.id);
      loop.follow(t, n.revs, b && simTime - b.at <= BITING ? b.what : "none", p);
    }
  }

  /** How many engines run now. */
  get count(): number {
    return this.loops.size;
  }

  /** Stop them all (a restart, the director's end). */
  stopAll(): void {
    for (const l of this.loops.values()) l.stop();
    this.loops.clear();
    this.bites.clear();
  }
}
