/**
 * The vehicles' loops (docs/tracks/vehicles.md "Sounds"): not one-shots but voices that run while a vehicle does,
 * driven every frame by the audio director from the sim — for the nearest MAX_LOOPS vehicles with someone aboard (or
 * sliding, or blowing their horn):
 *
 * - its engine: its firing pulses (a sawtooth and a square an octave under, through a low-pass as dark as its look's
 *   `tone`) at the rate its revs give — the revs by its speed through its gears (each shift drops them back, the
 *   gear changes heard), climbing with the throttle, idling at rest — over a brown rumble that swells under load; a
 *   small engine's rasp over it (its look's `rasp`: a square an octave up, band-passed — a quad's buzz);
 * - a skid's screech (band-passed noise) as it slides;
 * - its horn (two square notes through a band-pass) while it is held;
 * - placed like any sound (distance, the air, walls, pan: audio/spatial.ts), moved smoothly as it moves.
 */
import type { VehicleEngineVoice, VehicleLook } from "../client/looks/vehicles/looks";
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
/** A small engine's rasp: the band its exhaust's buzz sits in at idle (Hz), widening up with the revs. */
const RASP = { band: 1100 } as const;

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
}

/** The revs (0 idle .. 1 redline) of an engine at `speed` m/s under `throttle`, in the gear its shifts give. */
export function revs(v: VehicleEngineVoice, speed: number, throttle: number, top: number): number {
  const s = Math.abs(speed);
  const shifts = v.shifts;
  let gear = 0;
  while (gear < shifts.length && s >= shifts[gear]!) gear++;
  const lo = gear > 0 ? shifts[gear - 1]! : 0;
  const hi = gear < shifts.length ? shifts[gear]! : Math.max(top, lo + 1);
  const frac = Math.max(0, Math.min(1, (s - lo) / Math.max(hi - lo, 1e-3)));
  // First gear winds up from idle; the others start part way up (a shift drops the revs back there).
  const moving = gear === 0 ? 0.06 + 0.8 * frac : 0.38 + 0.6 * frac;
  // Revved standing still, it climbs a little.
  const rev = s < 0.5 ? Math.abs(throttle) * 0.35 : 0;
  return Math.max(0, Math.min(1, Math.max(moving * (s < 0.2 ? 0 : 1), rev) + Math.abs(throttle) * 0.06));
}

export class VehicleLoop {
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private readonly out: GainNode;
  private readonly lp: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly saw: OscillatorNode;
  private readonly sub: OscillatorNode;
  private readonly tone: BiquadFilterNode;
  private readonly engine: GainNode;
  private readonly rumble: GainNode;
  private readonly skid: GainNode;
  private readonly hornA: OscillatorNode;
  private readonly hornB: OscillatorNode;
  private readonly horn: GainNode;
  /** A small engine's rasp (its look's `rasp`; null: none): its square an octave over the note, and its level. */
  private readonly rasp: { readonly osc: OscillatorNode; readonly band: BiquadFilterNode; readonly gain: GainNode } | null;
  /** Where each noise source starts in its buffer (two vehicles' rumbles must not be the same noise). */
  private readonly offsets = new Map<AudioScheduledSourceNode, number>();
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

    // The engine: its firing pulses and a sub an octave down, through its tone's low-pass.
    this.saw = this.osc("sawtooth", v.idle);
    this.sub = this.osc("square", v.idle / 2);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.Q.value = 1.1;
    this.tone.frequency.value = 300;
    this.engine = ctx.createGain();
    this.engine.gain.value = 0;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.7;
    this.saw.connect(this.tone);
    this.sub.connect(subGain).connect(this.tone);
    this.tone.connect(this.engine).connect(this.lp);
    // A small engine's rasp: its pulses an octave up, band-passed round its exhaust's buzz (none for a truck's).
    if ((v.rasp ?? 0) > 0) {
      const osc = this.osc("square", v.idle * 2);
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.Q.value = 1.6;
      band.frequency.value = RASP.band;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(band).connect(gain).connect(this.lp);
      this.rasp = { osc, band, gain };
    } else this.rasp = null;
    // The exhaust's rumble under load.
    const rumbleSrc = this.noise(core.brown);
    const rumbleLp = ctx.createBiquadFilter();
    rumbleLp.type = "lowpass";
    rumbleLp.frequency.value = 180 + 200 * v.tone;
    this.rumble = ctx.createGain();
    this.rumble.gain.value = 0;
    rumbleSrc.connect(rumbleLp).connect(this.rumble).connect(this.lp);
    // A skid's screech.
    const skidSrc = this.noise(core.noise);
    const skidBand = ctx.createBiquadFilter();
    skidBand.type = "bandpass";
    skidBand.frequency.value = 1500;
    skidBand.Q.value = 2.2;
    this.skid = ctx.createGain();
    this.skid.gain.value = 0;
    skidSrc.connect(skidBand).connect(this.skid).connect(this.lp);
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
    const v = this.look.engine;
    const r = s.running ? revs(v, s.speed, s.throttle, s.top) : 0;
    const f = v.idle + (v.redline - v.idle) * r;
    const load = Math.abs(s.throttle);
    this.saw.frequency.setTargetAtTime(f, t, FOLLOW);
    this.sub.frequency.setTargetAtTime(f / 2, t, FOLLOW);
    // Brighter at high revs and under load, as dark as its tone at idle.
    this.tone.frequency.setTargetAtTime((220 + 900 * v.tone) * (1 + 1.6 * r) * (0.8 + 0.4 * load), t, FOLLOW);
    const on = s.running ? 1 : 0;
    this.engine.gain.setTargetAtTime(on * v.gain * (0.35 + 0.35 * r + 0.3 * load), t, FOLLOW);
    this.rumble.gain.setTargetAtTime(on * v.gain * (0.15 + 0.6 * load * (0.4 + r)), t, FOLLOW);
    if (this.rasp) {
      // The buzz climbs with the revs and bites under the throttle.
      this.rasp.osc.frequency.setTargetAtTime(f * 2, t, FOLLOW);
      this.rasp.band.frequency.setTargetAtTime(RASP.band * (1 + 1.2 * r), t, FOLLOW);
      this.rasp.gain.gain.setTargetAtTime(on * v.gain * (v.rasp ?? 0) * (0.25 + 0.45 * r + 0.3 * load), t, FOLLOW);
    }
    const skid = Math.max(0, Math.min(1, (s.slip - SKID.from) / (SKID.full - SKID.from)));
    this.skid.gain.setTargetAtTime(0.5 * skid * skid, t, 0.05);
    this.horn.gain.setTargetAtTime(s.horn ? this.look.horn.gain : 0, t, 0.02);
    this.out.gain.setTargetAtTime(p.gain, t, FOLLOW);
    this.lp.frequency.setTargetAtTime(p.cutoff, t, FOLLOW);
    this.pan.pan.setTargetAtTime(p.pan, t, FOLLOW);
  }

  /** Fade it out from `t` and let its nodes go. */
  stop(t = this.core.start): void {
    if (this.stopped) return;
    this.stopped = true;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.08);
    for (const n of this.nodes) n.stop(t + 0.5);
    this.nodes[0]?.addEventListener("ended", () => this.out.disconnect());
  }

  /** Quiet this frame (nothing to hear: engine off, no slide, no horn). */
  static quiet(s: VehicleSound): boolean {
    return !s.running && s.slip < SKID.from && !s.horn;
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
