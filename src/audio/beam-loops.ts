/**
 * A beam's loops (Phase 4: the laser rifle; its look's `sound.beam`, a BeamVoice): voices that run while a beam is on,
 * driven every frame by the audio director from the sim's `beam` events (audio/director.ts), as the minigun's and the
 * chainsaw's loops are:
 *
 * - at the emitter, a HUM — a sawtooth and a fifth over it through a low-pass, a sine an octave under — that CHARGES
 *   UP from `hum.from` to `hum.to` Hz as the beam comes on (its low-pass opening with it) and holds while it is on, and
 *   a CRACKLE of energy over it: noise in a band round `crackle.freq`, broken up by two uneven pulses (`crackle.rate`
 *   and a slower one); let go, the hum drops away and fades (the power going down);
 * - where it burns, a SIZZLE: hissing noise round `sizzle.freq` that spits (pulsed unevenly) — on a body lower and
 *   wetter —, placed at the end of the beam (a second placement), silent while it burns nothing.
 *
 * The director keeps the nearest MAX_BEAMS; a loop starts when a beam comes on and stops a moment after it has gone
 * off (the fall-off heard). tools/render-sounds.ts drives the same class through a scripted beam (the job `beam-laser`).
 */
import type { BeamVoice } from "../client/looks";
import type { AudioCore } from "./engine";
import { place, type Placement } from "./spatial";

/** The most beams heard at once (the nearest). */
export const MAX_BEAMS = 3;
/** How far a beam is heard: half as loud at 7 m, gone at 45 m (a hum, not a gunshot). */
export const BEAM_REACH = { half: 7, max: 45 } as const;
/** A beam event this recent (sim s) means it is on; this long after its last it stops (its fall-off heard). */
const ON_FOR = 2.5 / 64;
const LINGER = 0.35;
/** How quickly the hum charges up and the placement follows (s, time constants). */
const CHARGE = 0.1;
const FOLLOW = 0.03;
const GAIN_EPS = 1e-3;
const FREQ_EPS = 0.5;
const changed = (prev: number, next: number, eps: number): boolean => (next === 0 && prev !== 0) || !(Math.abs(next - prev) <= eps);

/** What the beam's end burns: nothing, a wall, a body. */
export type Burning = "none" | "wall" | "body";

export class BeamLoop {
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private readonly offsets = new Map<AudioScheduledSourceNode, number>();
  private readonly out: GainNode;
  private readonly air: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly saw: OscillatorNode;
  private readonly fifth: OscillatorNode;
  private readonly sub: OscillatorNode;
  private readonly humBand: BiquadFilterNode;
  private readonly hum: GainNode;
  private readonly crackle: GainNode;
  private readonly crackleDepth: GainNode;
  private readonly endOut: GainNode;
  private readonly endAir: BiquadFilterNode;
  private readonly endPan: StereoPannerNode;
  private readonly sizzle: GainNode;
  private readonly sizzleBand: BiquadFilterNode;
  private readonly spitDepth: GainNode;
  private lastOn: boolean | null = null;
  private lastBurning: Burning | null = null;
  private lastGain = Number.NaN;
  private lastCutoff = Number.NaN;
  private lastPan = Number.NaN;
  private lastEndGain = Number.NaN;
  private lastEndCutoff = Number.NaN;
  private lastEndPan = Number.NaN;
  private stopped = false;

  constructor(
    private readonly core: AudioCore,
    readonly voice: BeamVoice,
    at = core.start,
  ) {
    const ctx = core.ctx!;
    const v = voice;
    // The emitter's voice.
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.air = ctx.createBiquadFilter();
    this.air.type = "lowpass";
    this.air.Q.value = 0.5;
    this.pan = ctx.createStereoPanner();
    this.air.connect(this.pan).connect(this.out).connect(core.sfx);
    const send = ctx.createGain();
    send.gain.value = 0.2;
    this.out.connect(send).connect(core.reverbIn);

    // The hum: a sawtooth, a fifth over it, through a low-pass that opens as it charges; a sine an octave under.
    this.saw = this.osc("sawtooth", v.hum.from);
    this.fifth = this.osc("square", v.hum.from * 1.5);
    this.sub = this.osc("sine", v.hum.from * 0.5);
    this.humBand = ctx.createBiquadFilter();
    this.humBand.type = "lowpass";
    this.humBand.Q.value = 3.5;
    this.humBand.frequency.value = 300;
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    const fifthLevel = ctx.createGain();
    fifthLevel.gain.value = 0.22;
    const subLevel = ctx.createGain();
    subLevel.gain.value = 0.7;
    this.saw.connect(this.humBand);
    this.fifth.connect(fifthLevel).connect(this.humBand);
    this.humBand.connect(this.hum).connect(this.air);
    this.sub.connect(subLevel).connect(this.hum);

    // The crackle: noise in a band, broken up by two uneven pulses.
    const noise = this.noise(core.noise);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = v.crackle.freq;
    band.Q.value = 1.3;
    const fizz = ctx.createBiquadFilter();
    fizz.type = "highpass";
    fizz.frequency.value = 6500;
    const fizzLevel = ctx.createGain();
    fizzLevel.gain.value = 0.35;
    this.crackle = ctx.createGain();
    this.crackle.gain.value = 0;
    noise.connect(band).connect(this.crackle);
    noise.connect(fizz).connect(fizzLevel).connect(this.crackle);
    this.crackle.connect(this.air);
    this.crackleDepth = ctx.createGain();
    this.crackleDepth.gain.value = 0;
    this.osc("square", v.crackle.rate).connect(this.crackleDepth);
    this.osc("square", v.crackle.rate * 0.37 + 3.1).connect(this.crackleDepth);
    this.crackleDepth.connect(this.crackle.gain);

    // Where it burns: the sizzle, its own placement.
    this.endOut = ctx.createGain();
    this.endOut.gain.value = 0;
    this.endAir = ctx.createBiquadFilter();
    this.endAir.type = "lowpass";
    this.endAir.Q.value = 0.5;
    this.endPan = ctx.createStereoPanner();
    this.endAir.connect(this.endPan).connect(this.endOut).connect(core.sfx);
    const hiss = this.noise(core.noise);
    const high = ctx.createBiquadFilter();
    high.type = "highpass";
    high.frequency.value = 1800;
    this.sizzleBand = ctx.createBiquadFilter();
    this.sizzleBand.type = "bandpass";
    this.sizzleBand.frequency.value = v.sizzle.freq;
    this.sizzleBand.Q.value = 0.7;
    this.sizzle = ctx.createGain();
    this.sizzle.gain.value = 0;
    hiss.connect(high).connect(this.sizzleBand).connect(this.sizzle).connect(this.endAir);
    this.spitDepth = ctx.createGain();
    this.spitDepth.gain.value = 0;
    this.osc("square", 17.3).connect(this.spitDepth);
    this.osc("sawtooth", 29.7).connect(this.spitDepth);
    this.spitDepth.connect(this.sizzle.gain);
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
   * Follow the beam at context time `t`: whether it is on, what its end burns, where the emitter (`p`) and the end
   * (`e`) are heard. Moves only the parameters; allocates nothing.
   */
  follow(t: number, on: boolean, burning: Burning, p: Placement, e: Placement): void {
    if (this.stopped) return;
    const v = this.voice;
    const onChanged = on !== this.lastOn;
    if (onChanged) {
      this.lastOn = on;
      // Charging up as it comes on (the pitch climbs, the low-pass opens); dropping away as it goes off.
      const f = on ? v.hum.to : v.hum.from * 0.6;
      const k = on ? CHARGE : 0.09;
      this.saw.frequency.setTargetAtTime(f, t, k);
      this.fifth.frequency.setTargetAtTime(f * 1.5, t, k);
      this.sub.frequency.setTargetAtTime(f * 0.5, t, k);
      this.humBand.frequency.setTargetAtTime(on ? f * 9 : 250, t, k);
      this.hum.gain.setTargetAtTime(on ? v.hum.gain : 0, t, on ? 0.03 : 0.1);
      const crackle = on ? v.crackle.gain : 0;
      this.crackle.gain.setTargetAtTime(crackle * 0.5, t, on ? 0.02 : 0.05);
      this.crackleDepth.gain.setTargetAtTime(crackle * 0.25, t, on ? 0.02 : 0.05);
    }
    if (changed(this.lastGain, p.gain, GAIN_EPS)) {
      this.lastGain = p.gain;
      this.out.gain.setTargetAtTime(p.gain, t, FOLLOW);
    }
    if (changed(this.lastCutoff, p.cutoff, FREQ_EPS)) {
      this.lastCutoff = p.cutoff;
      this.air.frequency.setTargetAtTime(p.cutoff, t, FOLLOW);
    }
    if (changed(this.lastPan, p.pan, GAIN_EPS)) {
      this.lastPan = p.pan;
      this.pan.pan.setTargetAtTime(p.pan, t, FOLLOW);
    }
    // A body sizzles lower and wetter; a wall hisses bright.
    if (onChanged || burning !== this.lastBurning) {
      this.lastBurning = burning;
      const sizzle = !on || burning === "none" ? 0 : v.sizzle.gain * (burning === "body" ? 1.1 : 0.9);
      this.sizzleBand.frequency.setTargetAtTime(burning === "body" ? v.sizzle.freq * 0.55 : v.sizzle.freq, t, 0.02);
      this.sizzle.gain.setTargetAtTime(sizzle * 0.55, t, 0.03);
      this.spitDepth.gain.setTargetAtTime(sizzle * 0.22, t, 0.03);
    }
    if (changed(this.lastEndGain, e.gain, GAIN_EPS)) {
      this.lastEndGain = e.gain;
      this.endOut.gain.setTargetAtTime(e.gain, t, FOLLOW);
    }
    if (changed(this.lastEndCutoff, e.cutoff, FREQ_EPS)) {
      this.lastEndCutoff = e.cutoff;
      this.endAir.frequency.setTargetAtTime(e.cutoff, t, FOLLOW);
    }
    if (changed(this.lastEndPan, e.pan, GAIN_EPS)) {
      this.lastEndPan = e.pan;
      this.endPan.pan.setTargetAtTime(e.pan, t, FOLLOW);
    }
  }

  /** Fade it out from `t` and let its nodes go. */
  stop(t = this.core.start): void {
    if (this.stopped) return;
    this.stopped = true;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.05);
    this.endOut.gain.cancelScheduledValues(t);
    this.endOut.gain.setTargetAtTime(0, t, 0.05);
    for (const n of this.nodes) n.stop(t + 0.4);
    this.nodes[0]?.addEventListener("ended", () => {
      this.out.disconnect();
      this.endOut.disconnect();
    });
  }

  get active(): boolean {
    return !this.stopped;
  }
}

/** A soldier's beam as the loops heard it last: when, from where to where, what its end burns, its item. */
interface Heard {
  at: number;
  item: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  burning: Burning;
}

/**
 * The beams heard now: the nearest MAX_BEAMS soldiers whose beam was on within LINGER, each its loop, followed every
 * frame; a loop stops when its beam has been off LINGER s, or a nearer one takes its place.
 */
export class BeamLoops {
  private readonly loops = new Map<number, BeamLoop>();
  private readonly heard = new Map<number, Heard>();
  private readonly placement: Placement = { delay: 0, gain: 0, cutoff: 18000, pan: 0, distance: 0, muffled: false };
  private readonly endPlacement: Placement = { delay: 0, gain: 0, cutoff: 18000, pan: 0, distance: 0, muffled: false };
  private readonly near: { id: number; d: number; h: Heard }[] = [];

  /** A stretch of soldier `soldierId`'s beam at sim time `simTime`: the muzzle's stretch sets where it starts, the last where it ends. */
  onBeam(soldierId: number, simTime: number, item: string, hop: number, x0: number, y0: number, x1: number, y1: number, end: string): void {
    let h = this.heard.get(soldierId);
    if (!h) this.heard.set(soldierId, (h = { at: simTime, item, x0, y0, x1, y1, burning: "none" }));
    h.at = simTime;
    h.item = item;
    if (hop === 0) {
      h.x0 = x0;
      h.y0 = y0;
    }
    h.x1 = x1;
    h.y1 = y1;
    h.burning = end === "body" ? "body" : end === "wall" || end === "floor" ? "wall" : "none";
  }

  constructor(private readonly core: AudioCore) {}

  /**
   * One frame at sim time `simTime`: the listener at (lx, ly) with `viewWidth` metres across the screen; `blocked`
   * says a wall stands between it and a point; `voiceOf` finds an item's beam voice (its look's).
   */
  follow(simTime: number, lx: number, ly: number, viewWidth: number, blocked: (x: number, y: number) => boolean, voiceOf: (item: string) => BeamVoice | undefined): void {
    if (!this.core.ready) return;
    const near = this.near;
    near.length = 0;
    for (const [id, h] of this.heard) {
      if (simTime - h.at > LINGER || simTime < h.at) {
        this.heard.delete(id);
        continue;
      }
      if (voiceOf(h.item)) near.push({ id, d: Math.hypot(h.x0 - lx, h.y0 - ly), h });
    }
    near.sort((a, b) => a.d - b.d);
    if (near.length > MAX_BEAMS) near.length = MAX_BEAMS;
    const t = this.core.start;
    for (const [id, loop] of this.loops) {
      if (near.some((n) => n.id === id)) continue;
      loop.stop(t);
      this.loops.delete(id);
    }
    for (const n of near) {
      const p = this.placement;
      const e = this.endPlacement;
      if (!place(p, n.h.x0, n.h.y0, lx, ly, viewWidth, BEAM_REACH, blocked(n.h.x0, n.h.y0))) p.gain = 0;
      if (!place(e, n.h.x1, n.h.y1, lx, ly, viewWidth, BEAM_REACH, blocked(n.h.x1, n.h.y1))) e.gain = 0;
      let loop = this.loops.get(n.id);
      if (!loop) {
        loop = new BeamLoop(this.core, voiceOf(n.h.item)!, t);
        this.loops.set(n.id, loop);
      }
      loop.follow(t, simTime - n.h.at <= ON_FOR, n.h.burning, p, e);
    }
  }

  /** How many loops run now. */
  get count(): number {
    return this.loops.size;
  }

  /** Stop them all (a restart, the director's end). */
  stopAll(): void {
    for (const l of this.loops.values()) l.stop();
    this.loops.clear();
    this.heard.clear();
  }
}
