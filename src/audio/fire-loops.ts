/**
 * Fire heard (Phases 4–5): what keeps sounding while something burns, followed once a frame by the audio director.
 *
 * - **A burning area's roar** (the fire look's areas: a Molotov's pool, a flamethrower's patches — and any area whose
 *   look has a voice of its own: a column of sunlight's searing roar): the nearest MAX_AREAS each a loop — brown rumble under a breathy band of noise that swells and ebbs with the flames' flicker —
 *   as loud as it burns (its size, strength and density), placed like any sound (distance, walls, pan); and crackles
 *   (the status looks' `crackle` cue) popping round every fire within earshot, the bigger the more often.
 * - **A flamethrower's loops** (its look's `sound.stream`, a StreamVoice): while it is in hand with fuel, the
 *   pilot's thin hiss and flutter, close by only; while it pours (its `stream` pulses), the roar — a deep rumble, a
 *   rushing whoosh, a crackle of burning fuel riding on it —, falling away as it stops, with the tail's sputter
 *   (`torch` "stop"; its first pulse's whump is the `shot` cue's `torch` "start"). A stream poured from a mount
 *   (a sentry's nozzle on its building: its pulses name it) roars from its nozzle the same way.
 *
 * A loop is started when its fire is near enough to hear and stopped a moment after it has gone quiet. tools/render-
 * sounds.ts may drive the same classes offline.
 */
import { lookOf, type StreamVoice } from "../client/looks";
import { areaLookOf } from "../client/looks/area-looks";
import type { ClientContext } from "../client/system";
import { AREA, areaExtent } from "../sim/areas/area";
import { held, spent } from "../sim/items/inventory";
import type { SmokeExtent } from "../sim/smoke";
import { makeCue, type Cue } from "./cues";
import type { AudioCore } from "./engine";
import { place, type Placement, type Reach } from "./spatial";

/** The most burning areas heard at once (the nearest), and the most flamethrowers. */
export const MAX_AREAS = 3;
export const MAX_STREAMS = 3;
/** A pool's roar is heard like a big fire; a flamethrower like a gun. */
const AREA_REACH: Reach = { half: 5, max: 45 };
const STREAM_REACH: Reach = { half: 8, max: 80 };
/** Crackles: about `rate` a second from a full pool within `far` m (fewer from a patch). */
const CRACKLE = { rate: 5, far: 30 } as const;
/** A stream is pouring while its last pulse is this recent (sim s); a loop quiet this long (s) is stopped. */
const POURING = 0.1;
const QUIET_FOR = 0.6;
/** A mount that poured is followed this long after its last pulse (sim s): its roar's tail, then it is forgotten. */
const MOUNT_KEPT = 2;
/** How quickly levels follow (s): the roar comes in fast and dies slower (the tail). */
const ON = 0.04;
const OFF = 0.35;
const GAIN_EPS = 1e-3;
const FREQ_EPS = 0.5;
const changed = (prev: number, next: number, eps: number): boolean => (next === 0 && prev !== 0) || !(Math.abs(next - prev) <= eps);

/**
 * One burning thing's loop: a rumble (brown noise, low-passed), a whoosh (noise in a band), a crackle (high noise
 * flickered by an uneven pulse), and a hiss (a pilot's: thin high noise, fluttering) — each with its own level.
 */
export class FireLoop {
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private readonly out: GainNode;
  private readonly lp: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly rumble: GainNode;
  private readonly whoosh: GainNode;
  private readonly crackle: GainNode;
  private readonly hiss: GainNode;
  private readonly band: BiquadFilterNode;
  private lastRumble = Number.NaN;
  private lastWhoosh = Number.NaN;
  private lastCrackle = Number.NaN;
  private lastHiss = Number.NaN;
  private lastGain = Number.NaN;
  private lastCutoff = Number.NaN;
  private lastPan = Number.NaN;
  private stopped = false;

  constructor(
    private readonly core: AudioCore,
    voice: StreamVoice,
    at = core.start,
  ) {
    const ctx = core.ctx!;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.lp = ctx.createBiquadFilter();
    this.lp.type = "lowpass";
    this.lp.Q.value = 0.5;
    this.pan = ctx.createStereoPanner();
    this.lp.connect(this.pan).connect(this.out).connect(core.sfx);
    const send = ctx.createGain();
    send.gain.value = 0.2;
    this.out.connect(send).connect(core.reverbIn);
    // The rumble.
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = voice.roar.low;
    low.Q.value = 0.7;
    this.rumble = this.gain(0);
    this.source(core.brown).connect(low).connect(this.rumble).connect(this.lp);
    // The whoosh, its band swaying a little (the flames' draw).
    this.band = ctx.createBiquadFilter();
    this.band.type = "bandpass";
    this.band.frequency.value = voice.roar.freq;
    this.band.Q.value = voice.roar.q;
    this.whoosh = this.gain(0);
    this.source(core.noise).connect(this.band).connect(this.whoosh).connect(this.lp);
    const sway = this.osc("sine", 0.7);
    const swayDepth = this.gain(voice.roar.freq * 0.25);
    sway.connect(swayDepth).connect(this.band.frequency);
    // The crackle: high noise gated by an uneven square pulse (two detuned squares beating).
    const crack = ctx.createBiquadFilter();
    crack.type = "highpass";
    crack.frequency.value = 2400;
    this.crackle = this.gain(0);
    const flick = this.gain(0);
    this.source(core.noise).connect(crack).connect(flick).connect(this.lp);
    for (const f of [voice.crackle.rate, voice.crackle.rate * 1.37]) this.osc("square", f).connect(this.crackle);
    this.crackle.connect(flick.gain);
    // The pilot's hiss, fluttering.
    const thin = ctx.createBiquadFilter();
    thin.type = "bandpass";
    thin.frequency.value = voice.pilot.freq;
    thin.Q.value = 2.2;
    this.hiss = this.gain(0);
    this.source(core.noise).connect(thin).connect(this.hiss).connect(this.lp);
    for (const n of this.nodes) (n as AudioBufferSourceNode).start(at, (n as AudioBufferSourceNode).buffer ? Math.random() * 2 : undefined);
  }

  private gain(v: number): GainNode {
    const g = this.core.ctx!.createGain();
    g.gain.value = v;
    return g;
  }

  private osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.core.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    this.nodes.push(o);
    this.core.sources++;
    return o;
  }

  private source(buffer: AudioBuffer): AudioBufferSourceNode {
    const src = this.core.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    this.nodes.push(src);
    this.core.sources++;
    return src;
  }

  /** Follow at context time `t`: the roar's level (its rumble, whoosh and crackle), the pilot's hiss, where it is heard. */
  follow(t: number, voice: StreamVoice, roar: number, hiss: number, p: Placement): void {
    if (this.stopped) return;
    const k = roar > 0.01 ? ON : OFF;
    const rumble = voice.roar.gain * 0.9 * roar;
    if (changed(this.lastRumble, rumble, GAIN_EPS)) {
      this.lastRumble = rumble;
      this.rumble.gain.setTargetAtTime(rumble, t, k);
    }
    const whoosh = voice.roar.gain * 0.55 * roar;
    if (changed(this.lastWhoosh, whoosh, GAIN_EPS)) {
      this.lastWhoosh = whoosh;
      this.whoosh.gain.setTargetAtTime(whoosh, t, k);
    }
    const crackle = voice.crackle.gain * roar * 0.5;
    if (changed(this.lastCrackle, crackle, GAIN_EPS)) {
      this.lastCrackle = crackle;
      this.crackle.gain.setTargetAtTime(crackle, t, k);
    }
    const hissGain = voice.pilot.gain * hiss;
    if (changed(this.lastHiss, hissGain, GAIN_EPS)) {
      this.lastHiss = hissGain;
      this.hiss.gain.setTargetAtTime(hissGain, t, 0.08);
    }
    if (changed(this.lastGain, p.gain, GAIN_EPS)) {
      this.lastGain = p.gain;
      this.out.gain.setTargetAtTime(p.gain, t, 0.03);
    }
    if (changed(this.lastCutoff, p.cutoff, FREQ_EPS)) {
      this.lastCutoff = p.cutoff;
      this.lp.frequency.setTargetAtTime(p.cutoff, t, 0.03);
    }
    if (changed(this.lastPan, p.pan, GAIN_EPS)) {
      this.lastPan = p.pan;
      this.pan.pan.setTargetAtTime(p.pan, t, 0.03);
    }
  }

  /** Fade it out from `t` and let its nodes go. */
  stop(t = this.core.start): void {
    if (this.stopped) return;
    this.stopped = true;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, 0.08);
    for (const n of this.nodes) n.stop(t + 0.6);
    this.nodes[0]?.addEventListener("ended", () => this.out.disconnect());
  }
}

/** A burning area's voice: a big fire's roar (no pilot); its level scales it. */
const AREA_VOICE: StreamVoice = {
  pilot: { freq: 4000, gain: 0 },
  roar: { low: 220, freq: 640, q: 0.5, gain: 0.55 },
  crackle: { rate: 13, gain: 0.16 },
};

/** The loop an area of definition `def` is heard by: its look's own voice, a fire's roar for the fire style, else none. */
export function areaVoice(def: string): StreamVoice | undefined {
  const look = areaLookOf(def);
  return look.voice ?? (look.style === "fire" ? AREA_VOICE : undefined);
}

interface Heard {
  key: number;
  x: number;
  y: number;
  d: number;
  voice: StreamVoice;
  roar: number;
  hiss: number;
}

const ext: SmokeExtent = { radius: 0, density: 0 };

export class FireLoops {
  private readonly loops = new Map<number, { loop: FireLoop; quiet: number }>();
  private readonly lastPulse = new Map<number, number>();
  private readonly pouring = new Set<number>();
  /** The mounts that have poured lately (by entity id: never a soldier's): when, what, where its nozzle was. */
  private readonly mounts = new Map<number, { at: number; item: string; x: number; y: number; pouring: boolean }>();
  private readonly nextCrackle = new Map<number, number>();
  private readonly placement: Placement = { delay: 0, gain: 0, cutoff: 18000, pan: 0, distance: 0, muffled: false };
  private readonly heard: Heard[] = [];

  constructor(private readonly core: AudioCore) {}

  /**
   * A flamethrower's pulse (sim time): it is pouring — in `soldierId`'s hands, or (appended: a sentry's nozzle on its
   * building, sim/build/) from mount `mount`, at its nozzle.
   */
  onStream(soldierId: number, simTime: number, mount?: { readonly id: number; readonly item: string; readonly x: number; readonly y: number }): void {
    if (!mount) {
      this.lastPulse.set(soldierId, simTime);
      return;
    }
    const m = this.mounts.get(mount.id);
    if (m) Object.assign(m, { at: simTime, item: mount.item, x: mount.x, y: mount.y });
    else this.mounts.set(mount.id, { at: simTime, item: mount.item, x: mount.x, y: mount.y, pouring: false });
  }

  /** One frame: the listener at (lx, ly), `viewWidth` m across the screen; `blocked` says a wall stands in between. */
  follow(game: ClientContext, lx: number, ly: number, viewWidth: number, blocked: (x: number, y: number) => boolean, dt: number, play: (cue: Cue) => void): void {
    if (!this.core.ready) return;
    const sim = game.sim;
    const now = sim.state.time;
    const heard = this.heard;
    heard.length = 0;
    let areas = 0;
    // Burning areas — and whatever else stands with a loop of its own (an area look's `voice`: a column of light) —:
    // the nearest few roar; every one within earshot crackles.
    const fires = sim.world.all(AREA).filter((a) => areaVoice(a.def) !== undefined);
    fires.sort((a, b) => Math.hypot(a.x - lx, a.y - ly) - Math.hypot(b.x - lx, b.y - ly));
    for (const a of fires) {
      areaExtent(a, ext);
      const size = Math.min(1, Math.pow(ext.radius / 2.5, 0.8));
      const level = size * a.strength * ext.density;
      if (level <= 0.01) continue;
      const d = Math.hypot(a.x - lx, a.y - ly);
      if (areas < MAX_AREAS) {
        heard.push({ key: -(a.id + 1), x: a.x, y: a.y, d, voice: areaVoice(a.def)!, roar: level, hiss: 0 });
        areas++;
      }
      if (d < CRACKLE.far) this.crackleAt(a.id, a.x, a.y, level, now, play);
    }
    // Flamethrowers in hand: the pilot, and the roar while they pour (the tail's sputter as they stop).
    let streams = 0;
    for (const s of sim.state.soldiers) {
      const it = s.alive ? held(s) : null;
      const voice = it ? lookOf(it.def)?.sound.stream : undefined;
      if (!it || !voice) {
        this.pouring.delete(s.id);
        continue;
      }
      const pours = now - (this.lastPulse.get(s.id) ?? -Infinity) <= POURING;
      if (this.pouring.has(s.id) && !pours) play(makeCue("torch", s.x, s.y, { z: 1, weapon: it.def, variant: "stop", local: s.id === game.localId, source: s.id }));
      if (pours) this.pouring.add(s.id);
      else this.pouring.delete(s.id);
      if (streams >= MAX_STREAMS) continue;
      streams++;
      heard.push({ key: s.id, x: s.x, y: s.y, d: Math.hypot(s.x - lx, s.y - ly), voice, roar: pours ? 1 : 0, hiss: spent(it) ? 0 : 1 });
    }
    // Streams poured from a mount (a sentry's nozzle): the roar from where it pours, while its pulses come; the
    // tail's sputter as it stops. One quiet for a while is forgotten.
    for (const [id, m] of this.mounts) {
      const voice = lookOf(m.item)?.sound.stream;
      const pours = now - m.at <= POURING;
      if (m.pouring && !pours) play(makeCue("torch", m.x, m.y, { z: 1, weapon: m.item, variant: "stop" }));
      m.pouring = pours;
      if (!voice || now - m.at > MOUNT_KEPT || now < m.at) {
        this.mounts.delete(id);
        continue;
      }
      if (streams >= MAX_STREAMS) continue;
      streams++;
      heard.push({ key: id, x: m.x, y: m.y, d: Math.hypot(m.x - lx, m.y - ly), voice, roar: pours ? 1 : 0, hiss: 0 });
    }
    const t = this.core.start;
    for (const [key, l] of this.loops) {
      if (heard.some((h) => h.key === key)) continue;
      l.loop.stop(t);
      this.loops.delete(key);
    }
    for (const h of heard) {
      const p = this.placement;
      if (!place(p, h.x, h.y, lx, ly, viewWidth, h.key < 0 ? AREA_REACH : STREAM_REACH, blocked(h.x, h.y))) p.gain = 0;
      let l = this.loops.get(h.key);
      const quiet = p.gain <= 1e-3 || (h.roar <= 0.01 && h.hiss <= 0.01);
      if (!l) {
        if (quiet) continue;
        l = { loop: new FireLoop(this.core, h.voice, t), quiet: 0 };
        this.loops.set(h.key, l);
      }
      l.quiet = quiet ? l.quiet + dt : 0;
      // The pilot is heard close by only: its hiss falls off much faster than the roar.
      const hiss = h.hiss * Math.max(0, 1 - h.d / 6);
      l.loop.follow(t, h.voice, h.roar, hiss, p);
      if (l.quiet > QUIET_FOR) {
        l.loop.stop(t);
        this.loops.delete(h.key);
      }
    }
    if (this.nextCrackle.size > 128) this.nextCrackle.clear();
  }

  /** A crackle from a fire at (x, y) when its next is due (randomly spaced, more often the bigger it burns). */
  private crackleAt(id: number, x: number, y: number, level: number, now: number, play: (cue: Cue) => void): void {
    const due = this.nextCrackle.get(id);
    if (due !== undefined && now < due) return;
    this.nextCrackle.set(id, now + (0.3 + Math.random() * 1.4) / (CRACKLE.rate * Math.max(0.15, level)) * 2);
    if (due === undefined) return;
    play(makeCue("crackle", x + (Math.random() - 0.5), y + (Math.random() - 0.5), { z: 0.4, gain: 0.5 + 0.5 * level }));
  }

  /** How many loops sound now. */
  get count(): number {
    return this.loops.size;
  }

  /** Stop them all (a restart, the director's end). */
  stopAll(): void {
    for (const l of this.loops.values()) l.loop.stop();
    this.loops.clear();
    this.lastPulse.clear();
    this.pouring.clear();
    this.mounts.clear();
    this.nextCrackle.clear();
  }
}
