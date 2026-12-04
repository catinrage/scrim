/**
 * A spinning gun's loops (the M134; its look's `sound.spin`, a SpinVoice):
 * not one-shots but voices that run while the barrels turn, driven every
 * frame by the audio director from the sim (`ItemInstance.spin`, the last
 * `shot`):
 *
 * - the motor's whine — a sawtooth and its octave through a band-pass, and a
 *   hum an octave under — gliding from a growl to a scream as it spins up,
 *   holding while it turns, sinking as it runs down;
 * - while it fires, the buzz-saw roar: band-passed noise pulsed at the rate
 *   of fire by a falling sawtooth (a sharp onset each round: 64 a second is
 *   the "brrrt"), a punch at the same rate under it, and the brass and links
 *   raining out (high noise, flickered by a slower, uneven pulse);
 * - placed like any sound (distance, the air, walls, pan: audio/spatial.ts),
 *   moved smoothly as the gunner moves.
 *
 * The director keeps the nearest MAX_LOOPS; a loop is started when its gun
 * starts to turn and stopped a moment after it has stopped. tools/render-
 * sounds.ts drives the same class through a scripted spin (the jobs `m134-*`).
 */
import type { SpinVoice } from "../client/looks";
import type { AudioCore } from "./engine";
import { place, type Placement } from "./spatial";

/** The most spinning guns heard at once (the nearest). */
export const MAX_LOOPS = 4;
/** How quickly the roar comes in when a round goes off, and dies when they stop (s, time constants). */
const ROAR_ON = 0.008;
const ROAR_OFF = 0.045;
/** How quickly the whine follows the spin, and the placement the gunner's moves (s). */
const FOLLOW = 0.03;
/** Below this spin, and not firing, a loop is silent and may stop. */
export const SPIN_QUIET = 0.002;
const GAIN_EPS = 1e-3;
const FREQ_EPS = 0.5;
const changed = (prev: number, next: number, eps: number): boolean => (next === 0 && prev !== 0) || !(Math.abs(next - prev) <= eps);

export class SpinLoop {
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private readonly out: GainNode;
  private readonly lp: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly saw: OscillatorNode;
  private readonly octave: OscillatorNode;
  private readonly hum: OscillatorNode;
  private readonly whineBand: BiquadFilterNode;
  private readonly whine: GainNode;
  private readonly humGain: GainNode;
  private readonly roar: GainNode;
  private readonly roarDepth: GainNode;
  private readonly thump: GainNode;
  private readonly thumpDepth: GainNode;
  private readonly brass: GainNode;
  private readonly flicker: GainNode;
  /** Where each noise source starts in its buffer (two guns' roars must not be the same noise). */
  private readonly offsets = new Map<AudioScheduledSourceNode, number>();
  private lastPitch = Number.NaN;
  private lastWhine = Number.NaN;
  private lastFiring: boolean | null = null;
  private lastGain = Number.NaN;
  private lastCutoff = Number.NaN;
  private lastPan = Number.NaN;
  private stopped = false;

  constructor(
    private readonly core: AudioCore,
    readonly voice: SpinVoice,
    at = core.start,
  ) {
    const ctx = core.ctx!;
    const v = voice;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.lp = ctx.createBiquadFilter();
    this.lp.type = "lowpass";
    this.lp.Q.value = 0.5;
    this.pan = ctx.createStereoPanner();
    this.lp.connect(this.pan).connect(this.out).connect(core.sfx);
    const send = ctx.createGain();
    send.gain.value = 0.25;
    this.out.connect(send).connect(core.reverbIn);

    // The whine: a saw and a triangle an octave up through a band that follows the pitch, a sine hum an octave under.
    this.saw = this.osc("sawtooth", v.whine.from);
    this.octave = this.osc("triangle", v.whine.from * 2.01);
    this.hum = this.osc("sine", v.whine.from * 0.5);
    this.whineBand = ctx.createBiquadFilter();
    this.whineBand.type = "bandpass";
    this.whineBand.Q.value = 1.6;
    this.whineBand.frequency.value = v.whine.from * 1.5;
    this.whine = ctx.createGain();
    this.whine.gain.value = 0;
    const octaveLevel = ctx.createGain();
    octaveLevel.gain.value = 0.45;
    this.saw.connect(this.whineBand);
    this.octave.connect(octaveLevel).connect(this.whineBand);
    this.whineBand.connect(this.whine).connect(this.lp);
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.hum.connect(this.humGain).connect(this.lp);

    // The roar: noise in a band, its level pulsed at the rate of fire by a falling saw (a sharp onset each round).
    const noise = this.noise(core.noise);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = v.roar.freq;
    band.Q.value = v.roar.q;
    const crack = ctx.createBiquadFilter();
    crack.type = "highpass";
    crack.frequency.value = 2600;
    const crackLevel = ctx.createGain();
    crackLevel.gain.value = 0.35;
    this.roar = ctx.createGain();
    this.roar.gain.value = 0;
    noise.connect(band).connect(this.roar);
    noise.connect(crack).connect(crackLevel).connect(this.roar);
    this.roar.connect(this.lp);
    const pulse = this.osc("sawtooth", v.roar.rate);
    this.roarDepth = ctx.createGain();
    this.roarDepth.gain.value = 0;
    pulse.connect(this.roarDepth).connect(this.roar.gain);

    // The punch: a low saw at the rate, low-passed, pulsed the same way.
    const low = this.osc("sawtooth", v.thump.freq);
    const lowPass = ctx.createBiquadFilter();
    lowPass.type = "lowpass";
    lowPass.frequency.value = 190;
    lowPass.Q.value = 0.9;
    this.thump = ctx.createGain();
    this.thump.gain.value = 0;
    low.connect(lowPass).connect(this.thump).connect(this.lp);
    this.thumpDepth = ctx.createGain();
    this.thumpDepth.gain.value = 0;
    pulse.connect(this.thumpDepth).connect(this.thump.gain);

    // The brass and links raining out: high noise, flickered by an uneven slower pulse.
    const rain = this.noise(core.noise);
    const rainBand = ctx.createBiquadFilter();
    rainBand.type = "bandpass";
    rainBand.frequency.value = v.brass.freq;
    rainBand.Q.value = 2.2;
    this.brass = ctx.createGain();
    this.brass.gain.value = 0;
    rain.connect(rainBand).connect(this.brass).connect(this.lp);
    const flicker = this.osc("square", 23.7);
    this.flicker = ctx.createGain();
    this.flicker.gain.value = 0;
    flicker.connect(this.flicker).connect(this.brass.gain);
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
   * Follow the gun at context time `t`: its spin (0..1), whether it is firing, and where it is heard (`p`: its
   * gain, the air's cutoff, its pan). Moves only the parameters; allocates nothing.
   */
  follow(t: number, spin: number, firing: boolean, p: Placement): void {
    if (this.stopped) return;
    const v = this.voice;
    const s = Math.max(0, Math.min(1, spin));
    const pitch = v.whine.from + (v.whine.to - v.whine.from) * Math.pow(s, 0.85);
    if (changed(this.lastPitch, pitch, FREQ_EPS)) {
      this.lastPitch = pitch;
      this.saw.frequency.setTargetAtTime(pitch, t, FOLLOW);
      this.octave.frequency.setTargetAtTime(pitch * 2.01, t, FOLLOW);
      this.hum.frequency.setTargetAtTime(pitch * 0.5, t, FOLLOW);
      this.whineBand.frequency.setTargetAtTime(pitch * 1.5, t, FOLLOW);
    }
    // The whine is there from the first turn, loudest at full spin; under the roar it thins a little.
    const whine = v.whine.gain * Math.pow(s, 0.6) * (firing ? 0.7 : 1);
    if (changed(this.lastWhine, whine, GAIN_EPS)) {
      this.lastWhine = whine;
      this.whine.gain.setTargetAtTime(whine, t, FOLLOW);
      this.humGain.gain.setTargetAtTime(whine * 0.6, t, FOLLOW);
    }
    if (firing !== this.lastFiring) {
      this.lastFiring = firing;
      const roar = firing ? v.roar.gain : 0;
      const k = firing ? ROAR_ON : ROAR_OFF;
      // The pulse swings the level between 0 and `roar` (a falling saw: −½ its depth over a base of ½).
      this.roar.gain.setTargetAtTime(roar * 0.5, t, k);
      this.roarDepth.gain.setTargetAtTime(-roar * 0.5, t, k);
      const thump = firing ? v.thump.gain : 0;
      this.thump.gain.setTargetAtTime(thump * 0.5, t, k);
      this.thumpDepth.gain.setTargetAtTime(-thump * 0.5, t, k);
      // The brass keeps pattering down a moment after the last round (flickering ±80 % of its level).
      const brass = firing ? v.brass.gain : 0;
      this.brass.gain.setTargetAtTime(brass, t, firing ? 0.02 : 0.25);
      this.flicker.gain.setTargetAtTime(brass * 0.8, t, firing ? 0.02 : 0.25);
    }
    if (changed(this.lastGain, p.gain, GAIN_EPS)) {
      this.lastGain = p.gain;
      this.out.gain.setTargetAtTime(p.gain, t, FOLLOW);
    }
    if (changed(this.lastCutoff, p.cutoff, FREQ_EPS)) {
      this.lastCutoff = p.cutoff;
      this.lp.frequency.setTargetAtTime(p.cutoff, t, FOLLOW);
    }
    if (changed(this.lastPan, p.pan, GAIN_EPS)) {
      this.lastPan = p.pan;
      this.pan.pan.setTargetAtTime(p.pan, t, FOLLOW);
    }
  }

  /** Fade it out from `t` and let its nodes go. */
  stop(t = this.core.start): void {
    if (this.stopped) return;
    this.stopped = true;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.04);
    for (const n of this.nodes) n.stop(t + 0.3);
    this.nodes[0]?.addEventListener("ended", () => this.out.disconnect());
  }

  get active(): boolean {
    return !this.stopped;
  }
}

/** What the loops need of a soldier: where it is, and what it carries (its items' spin). */
export interface SpinHolder {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly alive: boolean;
  readonly items: readonly { readonly def: string; readonly spin: number }[];
}

/** How far a spinning gun is heard: as far as a shot. */
const REACH = { half: 9, max: 110 } as const;
/** A round within this long (sim s) means it is firing: every tick at 64 Hz. */
const FIRING = 0.05;
/** A loop quiet this long (s) is stopped. */
const QUIET_FOR = 0.35;

/**
 * The spinning guns heard now: the nearest MAX_LOOPS soldiers carrying one that turns or fires, each its loop,
 * followed every frame (the audio director's `update`); a loop is stopped once its gun has been quiet a moment,
 * or when a nearer one takes its place.
 */
export class SpinLoops {
  private readonly loops = new Map<number, { loop: SpinLoop; quiet: number }>();
  private readonly lastShot = new Map<number, number>();
  private readonly placement: Placement = { delay: 0, gain: 0, cutoff: 18000, pan: 0, distance: 0, muffled: false };
  private readonly near: { id: number; d: number; voice: SpinVoice; spin: number; firing: boolean; x: number; y: number }[] = [];

  constructor(private readonly core: AudioCore) {}

  /** A round went off (sim time): its gun is firing. */
  onShot(soldierId: number, simTime: number): void {
    this.lastShot.set(soldierId, simTime);
  }

  /**
   * One frame: the listener at (lx, ly) with `viewWidth` metres across the screen, `blocked` says a wall stands
   * between it and a point, `dt` the frame's seconds; `voiceOf` finds an item's spin voice (its look's).
   */
  follow(soldiers: readonly SpinHolder[], simTime: number, lx: number, ly: number, viewWidth: number, blocked: (x: number, y: number) => boolean, dt: number, voiceOf: (item: string) => SpinVoice | undefined): void {
    if (!this.core.ready) return;
    const near = this.near;
    near.length = 0;
    for (const s of soldiers) {
      if (!s.alive) continue;
      for (const it of s.items) {
        const voice = voiceOf(it.def);
        if (!voice) continue;
        const firing = simTime - (this.lastShot.get(s.id) ?? -Infinity) <= FIRING;
        if (it.spin > SPIN_QUIET || firing || this.loops.has(s.id)) near.push({ id: s.id, d: Math.hypot(s.x - lx, s.y - ly), voice, spin: it.spin, firing, x: s.x, y: s.y });
        break;
      }
    }
    near.sort((a, b) => a.d - b.d);
    if (near.length > MAX_LOOPS) near.length = MAX_LOOPS;
    const t = this.core.start;
    for (const [id, l] of this.loops) {
      if (near.some((n) => n.id === id)) continue;
      l.loop.stop(t);
      this.loops.delete(id);
    }
    for (const n of near) {
      const p = this.placement;
      if (!place(p, n.x, n.y, lx, ly, viewWidth, REACH, blocked(n.x, n.y))) {
        p.gain = 0;
      }
      let l = this.loops.get(n.id);
      const quiet = n.spin <= SPIN_QUIET && !n.firing;
      if (!l) {
        if (quiet) continue;
        l = { loop: new SpinLoop(this.core, n.voice, t), quiet: 0 };
        this.loops.set(n.id, l);
      }
      l.quiet = quiet ? l.quiet + dt : 0;
      l.loop.follow(t, n.spin, n.firing, p);
      if (l.quiet > QUIET_FOR) {
        l.loop.stop(t);
        this.loops.delete(n.id);
      }
    }
  }

  /** How many loops sound now. */
  get count(): number {
    return this.loops.size;
  }

  /** Stop them all (a restart, the director's end). */
  stopAll(): void {
    for (const l of this.loops.values()) l.loop.stop();
    this.loops.clear();
    this.lastShot.clear();
  }
}
