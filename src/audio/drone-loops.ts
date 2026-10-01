/**
 * A drone's rotors (docs/tracks/drone.md): not a one-shot but a voice that runs while they turn, driven every frame
 * by the audio director from the sim — the buzzing whine enemies below hear, louder as it comes closer:
 *
 * - four props, each a sawtooth at its blade-pass pitch, a little apart (so they beat against each other: the
 *   quadcopter's throb), through a band that follows the pitch, and an octave under them;
 * - the air they push down: a band of hiss;
 * - the pitch rising as the motors work (a push, a climb), sinking as it coasts; spinning up at launch and winding down
 *   as it lands (its `power`, 0..1);
 * - placed like any sound (distance — its height too —, the air, a wall, the pan: audio/spatial.ts), and a little
 *   muffled seen from under a roof.
 *
 * Its own pilot hears it faintly wherever it flies (the feed's own sound, from the controller), as a pilot does.
 * The director keeps the nearest MAX_DRONES.
 */
import { DRONE_LOOKS } from "../client/looks/drone-looks";
import { DRONES } from "../sim/content";
import { DRONE, flying } from "../sim/drone/drone";
import type { SimView } from "../sim/view";
import type { AudioCore } from "./engine";
import { place, type Placement, type Reach } from "./spatial";

/** The most drones heard at once (the nearest). */
export const MAX_DRONES = 3;
/** How far a quad's buzz carries (half as loud at `half` m; gone at `max`). */
export const DRONE_REACH: Reach = { half: 7, max: 60 };
/** How quickly the voice follows the drone (s, time constants). */
const FOLLOW = 0.06;
/** Each prop's pitch, as a share of the voice's (they beat against each other). */
const PROPS = [1, 1.013, 0.987, 1.024] as const;

export interface DroneVoice {
  /** The hover's blade-pass pitch (Hz), how far it rises flat out (share), its level. */
  readonly hz: number;
  readonly rise: number;
  readonly gain: number;
}

export class DroneLoop {
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private readonly out: GainNode;
  private readonly lp: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly props: OscillatorNode[] = [];
  private readonly sub: OscillatorNode;
  private readonly band: BiquadFilterNode;
  private readonly whine: GainNode;
  private readonly wash: GainNode;
  private readonly washBand: BiquadFilterNode;
  private stopped = false;

  constructor(
    private readonly core: AudioCore,
    readonly voice: DroneVoice,
    at = core.start,
  ) {
    const ctx = core.ctx!;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.lp = ctx.createBiquadFilter();
    this.lp.type = "lowpass";
    this.lp.Q.value = 0.4;
    this.pan = ctx.createStereoPanner();
    this.lp.connect(this.pan).connect(this.out).connect(core.sfx);
    // The props: four saws a hair apart, through a band that follows their pitch; an octave under them.
    this.band = ctx.createBiquadFilter();
    this.band.type = "bandpass";
    this.band.Q.value = 0.9;
    this.band.frequency.value = voice.hz * 2.5;
    this.whine = ctx.createGain();
    this.whine.gain.value = 0;
    this.band.connect(this.whine).connect(this.lp);
    for (const k of PROPS) {
      const o = this.osc("sawtooth", voice.hz * k);
      const g = ctx.createGain();
      g.gain.value = 0.25;
      o.connect(g).connect(this.band);
      this.props.push(o);
    }
    this.sub = this.osc("triangle", voice.hz * 0.5);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.35;
    this.sub.connect(subGain).connect(this.whine);
    // The air pushed down: a band of hiss.
    const noise = ctx.createBufferSource();
    noise.buffer = core.noise;
    noise.loop = true;
    this.nodes.push(noise);
    core.sources++;
    this.washBand = ctx.createBiquadFilter();
    this.washBand.type = "bandpass";
    this.washBand.frequency.value = 1400;
    this.washBand.Q.value = 0.6;
    this.wash = ctx.createGain();
    this.wash.gain.value = 0;
    noise.connect(this.washBand).connect(this.wash).connect(this.lp);
    for (const n of this.nodes) (n as AudioBufferSourceNode | OscillatorNode).start(at, n instanceof AudioBufferSourceNode ? Math.random() * 2 : undefined);
  }

  private osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.core.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    this.nodes.push(o);
    this.core.sources++;
    return o;
  }

  /**
   * Follow the drone at context time `t`: its motors' `power` (0 stopped .. 1 flying), how hard they `work` (0 hover ..
   * 1 flat out), where it is heard (`p`: its gain, the air's cutoff, its pan).
   */
  follow(t: number, power: number, work: number, p: Placement): void {
    if (this.stopped) return;
    const v = this.voice;
    const pitch = v.hz * (0.35 + 0.65 * power) * (1 + v.rise * work);
    for (let i = 0; i < this.props.length; i++) this.props[i]!.frequency.setTargetAtTime(pitch * PROPS[i]!, t, FOLLOW);
    this.sub.frequency.setTargetAtTime(pitch * 0.5, t, FOLLOW);
    this.band.frequency.setTargetAtTime(pitch * 2.5, t, FOLLOW);
    const level = v.gain * Math.pow(power, 1.4);
    this.whine.gain.setTargetAtTime(level * (0.85 + 0.3 * work), t, FOLLOW);
    this.wash.gain.setTargetAtTime(level * (0.22 + 0.25 * work), t, FOLLOW);
    this.washBand.frequency.setTargetAtTime(900 + 900 * power, t, FOLLOW);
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
}

/** What the loops need of a drone: where it is (its height too), how hard its motors turn, its voice, who flies it. */
export interface DroneSound {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly power: number;
  readonly work: number;
  readonly voice: DroneVoice;
  /** Its pilot is the listener: heard faintly wherever it is (the feed's sound). */
  readonly own: boolean;
}

/** How loud a pilot hears its own drone over the feed, at the least. */
const OWN_FLOOR = 0.16;

/**
 * The drones heard now: the nearest MAX_DRONES whose rotors turn, each its loop, followed every frame; a loop is stopped
 * once its drone is gone or quiet, or a nearer one takes its place.
 */
export class DroneLoops {
  private readonly loops = new Map<number, DroneLoop>();
  private readonly placement: Placement = { delay: 0, gain: 0, cutoff: 18000, pan: 0, distance: 0, muffled: false };
  private readonly near: { d: DroneSound; dist: number }[] = [];

  constructor(private readonly core: AudioCore) {}

  /** One frame: the drones there are, the listener at (lx, ly) with `viewWidth` m across the screen; `sheltered`: under a roof. */
  follow(drones: readonly DroneSound[], lx: number, ly: number, viewWidth: number, sheltered: boolean): void {
    if (!this.core.ready) return;
    const near = this.near;
    near.length = 0;
    for (const d of drones) {
      if (d.power <= 0.01 && !this.loops.has(d.id)) continue;
      near.push({ d, dist: Math.hypot(d.x - lx, d.y - ly, d.z - 1.6) });
    }
    // Its own pilot's drone first (always heard), then the nearest.
    near.sort((a, b) => (a.d.own ? -1 : 0) - (b.d.own ? -1 : 0) || a.dist - b.dist);
    if (near.length > MAX_DRONES) near.length = MAX_DRONES;
    const t = this.core.start;
    for (const [id, l] of this.loops) {
      if (near.some((n) => n.d.id === id && n.d.power > 0.005)) continue;
      l.stop(t);
      this.loops.delete(id);
    }
    for (const { d, dist } of near) {
      const p = this.placement;
      // Heard at its true distance (its height too), panned by where it is across the screen: placed at that distance
      // straight down the screen from the listener, as far across as it is.
      const across = Math.sqrt(Math.max(0, dist * dist - (d.x - lx) ** 2));
      if (!place(p, d.x, ly + across, lx, ly, viewWidth, DRONE_REACH, sheltered)) p.gain = 0;
      if (d.own) {
        p.gain = Math.max(p.gain, OWN_FLOOR);
        p.cutoff = Math.max(p.cutoff, 4200);
      }
      let l = this.loops.get(d.id);
      if (!l) {
        if (d.power <= 0.01) continue;
        l = new DroneLoop(this.core, d.voice, t);
        this.loops.set(d.id, l);
      }
      l.follow(t, d.power, d.work, p);
    }
  }

  /** Everything stops (a restart, the page going away). */
  stopAll(): void {
    for (const l of this.loops.values()) l.stop();
    this.loops.clear();
  }
}

// ------------------------------------------------------------------ the sim's drones, as the loops hear them

const sounds: DroneSound[] = [];

/** The drones in `sim` as sounds for the listener `localId` (reused list). */
export function droneSounds(sim: SimView, localId: number): readonly DroneSound[] {
  sounds.length = 0;
  for (const e of sim.world.all(DRONE)) {
    const def = DRONES.get(e.def);
    const power = e.mode === "launch" ? Math.min(1, e.timer / def.spinUp) : flying(e.mode) ? 1 : e.mode === "fall" ? 0.4 : 0;
    const voice = DRONE_LOOKS.find(e.def)?.whine;
    if (!voice) continue;
    sounds.push({ id: e.id, x: e.x, y: e.y, z: e.z, power, work: Math.min(1, Math.hypot(e.ax, e.ay) / def.accel + Math.abs(e.vz) / def.climb * 0.5), voice, own: e.seats[0] === localId });
  }
  return sounds;
}
