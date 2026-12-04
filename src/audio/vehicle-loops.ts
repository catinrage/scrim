/**
 * The vehicles' loops (docs/tracks/vehicles.md "Sounds"): not one-shots but voices that run while a vehicle does,
 * driven every frame by the audio director from the sim — for the nearest MAX_LOOPS vehicles with someone aboard (or
 * sliding, or blowing their horn):
 *
 * - its engine: cylinder-timed pressure pulses, exhaust and intake resonances, smoothed RPM, load and shifts;
 * - a skid's screech (band-passed noise) as it slides;
 * - its horn (two square notes through a band-pass) while it is held;
 * - placed like any sound (distance, the air, walls, pan: audio/spatial.ts), moved smoothly as it moves.
 */
import { VehicleEngineLoop } from "./vehicle-engine";
export { revs } from "./vehicle-engine-model";
import type { VehicleLook } from "../client/looks/vehicles/looks";
import type { Surface } from "../sim/map-types";
import type { AudioCore } from "./engine";
import { place, type Placement } from "./spatial";

/** The most vehicles heard at once (the nearest). */
export const MAX_LOOPS = 4;
/** How quickly the engine follows its revs and the placement the vehicle's moves (s, time constants). */
const FOLLOW = 0.06;
/** How far an engine is heard (a horn farther). */
const REACH = { half: 10, max: 90 } as const;
/** A slide (sideways m/s) past which the tyres screech, and at which they are loudest. */
const SKID = { from: 1.2, full: 5 } as const;
/** A loop quiet this long (s) is stopped. */
const QUIET_FOR = 0.6;
const GAIN_EPS = 1e-3;
const FREQ_EPS = 0.5;
const changed = (prev: number, next: number, eps: number): boolean => (next === 0 && prev !== 0) || !(Math.abs(next - prev) <= eps);

/** What a loop needs of a vehicle this frame (filled in place by the director: nothing allocated per frame). */
export interface VehicleSound {
  id: number;
  x: number;
  y: number;
  /** Speed along its heading (m/s), its throttle (-1..1), how fast it slides (m/s); its horn; its top speed (m/s). */
  speed: number;
  throttle: number;
  slip: number;
  horn: boolean;
  running: boolean;
  top: number;
  surface?: Surface;
}

export class VehicleLoop {
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private readonly out: GainNode;
  private readonly lp: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly motor: VehicleEngineLoop;
  private readonly skid: GainNode;
  private readonly rolling: GainNode;
  private readonly road: BiquadFilterNode;
  private readonly hornA: OscillatorNode;
  private readonly hornB: OscillatorNode;
  private readonly horn: GainNode;
  /** Where each noise source starts in its buffer (two vehicles' rumbles must not be the same noise). */
  private readonly offsets = new Map<AudioScheduledSourceNode, number>();
  private lastSkid = Number.NaN;
  private lastRoad = Number.NaN;
  private lastRolling = Number.NaN;
  private lastHorn = Number.NaN;
  private lastGain = Number.NaN;
  private lastCutoff = Number.NaN;
  private lastPan = Number.NaN;
  private stopped = false;

  constructor(
    private readonly core: AudioCore,
    readonly look: VehicleLook,
    at = core.start,
  ) {
    const ctx = core.ctx!;
    const v = look.engine;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.lp = ctx.createBiquadFilter();
    this.lp.type = "lowpass";
    this.lp.Q.value = 0.5;
    this.pan = ctx.createStereoPanner();
    this.lp.connect(this.pan).connect(this.out).connect(core.sfx);
    const send = ctx.createGain();
    send.gain.value = 0.18;
    this.out.connect(send).connect(core.reverbIn);

    this.motor = new VehicleEngineLoop(core, v, this.lp, at);
    // A skid's screech.
    const skidSrc = this.noise(core.noise);
    const skidBand = ctx.createBiquadFilter();
    skidBand.type = "bandpass";
    skidBand.frequency.value = 1500;
    skidBand.Q.value = 2.2;
    this.skid = ctx.createGain();
    this.skid.gain.value = 0;
    skidSrc.connect(skidBand).connect(this.skid).connect(this.lp);
    this.road = ctx.createBiquadFilter(); this.road.type = "bandpass"; this.road.Q.value = 0.55;
    this.rolling = ctx.createGain(); this.rolling.gain.value = 0;
    skidSrc.connect(this.road).connect(this.rolling).connect(this.lp);
    // The horn: two notes through a band-pass.
    this.hornA = this.osc("square", look.horn.notes[0]);
    this.hornB = this.osc("square", look.horn.notes[1]);
    const hornBand = ctx.createBiquadFilter();
    hornBand.type = "bandpass";
    hornBand.frequency.value = (look.horn.notes[0] + look.horn.notes[1]) * 0.9;
    hornBand.Q.value = 0.8;
    this.horn = ctx.createGain();
    this.horn.gain.value = 0;
    this.hornA.connect(hornBand);
    this.hornB.connect(hornBand);
    hornBand.connect(this.horn).connect(this.lp);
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
    // (Where it starts, not where its loop does: a loop point off the frames is the fault audio/buffers.ts tells of.)
    this.offsets.set(src, Math.random() * (buffer.duration - 0.5));
    this.nodes.push(src);
    this.core.sources++;
    return src;
  }

  /** Follow the vehicle at context time `t`: its sound this frame, where it is heard (`p`). Allocates nothing. */
  follow(t: number, s: VehicleSound, p: Placement): void {
    if (this.stopped) return;
    this.motor.follow(t, s);
    const skid = Math.max(0, Math.min(1, (s.slip - SKID.from) / (SKID.full - SKID.from)));
    const soft = s.surface === "sand" || s.surface === "earth";
    const skidGain = (soft ? 0.16 : 0.5) * skid * skid;
    if (changed(this.lastSkid, skidGain, GAIN_EPS)) {
      this.lastSkid = skidGain;
      this.skid.gain.setTargetAtTime(skidGain, t, 0.05);
    }
    const roadFreq = s.surface === "sand" ? 380 : s.surface === "earth" ? 800 : 1350;
    if (changed(this.lastRoad, roadFreq, FREQ_EPS)) {
      this.lastRoad = roadFreq;
      this.road.frequency.setTargetAtTime(roadFreq, t, FOLLOW);
    }
    const rolling = Math.min(1, Math.abs(s.speed) / Math.max(1, s.top));
    const rollingGain = (soft ? 0.13 : 0.09) * Math.pow(rolling, 1.3);
    if (changed(this.lastRolling, rollingGain, GAIN_EPS)) {
      this.lastRolling = rollingGain;
      this.rolling.gain.setTargetAtTime(rollingGain, t, FOLLOW);
    }
    const hornGain = s.horn ? this.look.horn.gain : 0;
    if (changed(this.lastHorn, hornGain, GAIN_EPS)) {
      this.lastHorn = hornGain;
      this.horn.gain.setTargetAtTime(hornGain, t, 0.02);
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
    this.motor.stop(t);
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.08);
    for (const n of this.nodes) n.stop(t + 0.5);
    this.nodes[0]?.addEventListener("ended", () => this.out.disconnect());
  }

  /** Quiet this frame (nothing to hear: engine off, no slide, no horn). */
  static quiet(s: VehicleSound): boolean {
    return !s.running && Math.abs(s.speed) < 0.25 && s.slip < SKID.from && !s.horn;
  }
}

/** The vehicles heard now: the nearest MAX_LOOPS with something to hear, each its loop. */
export class VehicleLoops {
  private readonly loops = new Map<number, { loop: VehicleLoop; quiet: number }>();
  private readonly placement: Placement = { delay: 0, gain: 0, cutoff: 18000, pan: 0, distance: 0, muffled: false };
  private readonly near: { s: VehicleSound; d: number; look: VehicleLook }[] = [];

  constructor(private readonly core: AudioCore) {}

  /**
   * One frame: `sounds` every vehicle's (and `lookOf` its look), the listener at (lx, ly) with `viewWidth` metres
   * across the screen, `blocked` says a wall stands between it and a point, `dt` the frame's seconds.
   */
  follow(sounds: readonly VehicleSound[], lookOf: (id: number) => VehicleLook | undefined, lx: number, ly: number, viewWidth: number, blocked: (x: number, y: number) => boolean, dt: number): void {
    if (!this.core.ready) return;
    const near = this.near;
    near.length = 0;
    for (const s of sounds) {
      if (VehicleLoop.quiet(s) && !this.loops.has(s.id)) continue;
      const look = lookOf(s.id);
      if (look) near.push({ s, d: Math.hypot(s.x - lx, s.y - ly), look });
    }
    near.sort((a, b) => a.d - b.d);
    if (near.length > MAX_LOOPS) near.length = MAX_LOOPS;
    const t = this.core.start;
    for (const [id, l] of this.loops) {
      if (near.some((n) => n.s.id === id)) continue;
      l.loop.stop(t);
      this.loops.delete(id);
    }
    for (const n of near) {
      const p = this.placement;
      if (!place(p, n.s.x, n.s.y, lx, ly, viewWidth, REACH, blocked(n.s.x, n.s.y))) p.gain = 0;
      let l = this.loops.get(n.s.id);
      const quiet = VehicleLoop.quiet(n.s);
      if (!l) {
        if (quiet) continue;
        l = { loop: new VehicleLoop(this.core, n.look, t), quiet: 0 };
        this.loops.set(n.s.id, l);
      }
      l.quiet = quiet ? l.quiet + dt : 0;
      l.loop.follow(t, n.s, p);
      if (l.quiet > QUIET_FOR) {
        l.loop.stop(t);
        this.loops.delete(n.s.id);
      }
    }
  }

  get count(): number {
    return this.loops.size;
  }

  stopAll(): void {
    for (const l of this.loops.values()) l.loop.stop();
    this.loops.clear();
  }
}
