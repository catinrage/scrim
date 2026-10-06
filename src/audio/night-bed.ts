/**
 * A place's night bed (docs/plan M14: "a quiet night bed for the depot — wind, a distant hum — that makes silence
 * feel like something"): what is heard when nothing happens, under the world's own ambience (audio/ambience.ts: the
 * wind, the crickets, a lamp's hum close by), on the ambience bus and its volume.
 *
 * - **A distant hum**: a transformer somewhere behind the wall — a few low partials, two of them a hair apart so
 *   they beat slowly, under a low-pass. Felt more than heard.
 * - **The air**: brown noise in a low band, breathing slowly — the size of the yard.
 * - **Far-off sounds**, one every half minute or so, each darkened by distance and from one side: a loose sheet of
 *   steel ticking as it cools, a horn a long way off, the wind finding a wire.
 *
 * The hum and the air are continuous graphs built once, whose levels follow `update` (nothing is allocated per
 * frame); the far-off sounds are scheduled now and then while the bed is up. tools/render-sounds may drive it offline.
 */
import type { AudioCore } from "./engine";
import { between } from "./synth-kit";

/** What a bed is made of (its mode's: audio/mode-sounds.ts). */
export interface NightBedDef {
  /** The hum: its partials (wave, Hz, level), the top it keeps (Hz), its level on the ambience bus. */
  readonly hum: { readonly parts: readonly (readonly [OscillatorType, number, number])[]; readonly top: number; readonly gain: number };
  /** The air: the middle of its band (Hz) and how narrow, how often it breathes (Hz) and how deeply (0..1), its level. */
  readonly air: { readonly freq: number; readonly q: number; readonly breath: number; readonly depth: number; readonly gain: number };
  /**
   * The far-off sounds: the least and the most seconds between two, and their level; which they are (appended,
   * Nightfall: a place's own — absent: `FAR_SOUNDS`, a yard's).
   */
  readonly far: { readonly every: readonly [number, number]; readonly gain: number; readonly sounds?: readonly Far[] };
}

/** Seconds for the bed to swell or settle. */
const SWELL = 1.5;
/** A far-off sound is not worth scheduling below this level. */
const FAR_HEARD = 0.2;

/** A far-off sound: what `core` plays on `out` from `t`. */
export type Far = (core: AudioCore, out: AudioNode, t: number) => void;

/** The far-off sounds: a loose sheet ticking, a horn a long way off, the wind in a wire. */
export const FAR_SOUNDS: readonly Far[] = [
  (c, out, t) => {
    const f = between(180, 260);
    c.ring(out, t, f, [1, 2.3, 3.9], 0.6, 0.5);
    if (Math.random() < 0.5) c.ring(out, t + between(0.25, 0.5), f * between(0.97, 1.03), [1, 2.3], 0.4, 0.3);
  },
  (c, out, t) => {
    const f = between(205, 240);
    c.tone(out, t, { type: "triangle", f0: f, attack: 0.5, decay: 1.9, gain: 0.34 });
    c.tone(out, t + 0.05, { type: "triangle", f0: f * 1.26, attack: 0.5, decay: 1.7, gain: 0.22 });
  },
  (c, out, t) => {
    const f = between(1500, 2100);
    c.burst(out, t, { freq: f, freq1: f * between(1.1, 1.25), q: 14, attack: 0.7, decay: 1.3, gain: 0.4 });
  },
];

export class NightBed {
  private running = false;
  private sources: AudioScheduledSourceNode[] = [];
  private hum: GainNode | null = null;
  private air: GainNode | null = null;
  private applied = -1;
  private nextFar = 0;

  constructor(
    private readonly core: AudioCore,
    private readonly def: NightBedDef,
  ) {}

  get active(): boolean {
    return this.running;
  }

  /** Build the bed (silent until the first update). `at` defaults to now. */
  start(at = this.core.now): void {
    const ctx = this.core.ctx;
    if (!ctx || this.running) return;
    this.running = true;
    this.hum = this.buildHum(ctx, at);
    this.air = this.buildAir(ctx, at);
    this.nextFar = at + between(4, 12);
  }

  /** Follow `level` (0..1: how much of the bed is heard — the night, a roof overhead); a far-off sound when one is due. */
  update(level: number, now = this.core.now): void {
    if (!this.running) return;
    if (Math.abs(this.applied - level) >= 1e-3) {
      this.applied = level;
      this.hum?.gain.setTargetAtTime(this.def.hum.gain * level, now, SWELL / 3);
      this.air?.gain.setTargetAtTime(this.def.air.gain * level, now, SWELL / 3);
    }
    if (now < this.nextFar) return;
    this.nextFar = now + between(this.def.far.every[0], this.def.far.every[1]);
    if (level >= FAR_HEARD) this.far(now + 0.05, level);
  }

  stop(): void {
    const ctx = this.core.ctx;
    if (!ctx || !this.running) return;
    const t = ctx.currentTime;
    for (const g of [this.hum, this.air]) g?.gain.setTargetAtTime(0, t, SWELL / 4);
    for (const s of this.sources) s.stop(t + SWELL);
    this.sources = [];
    this.hum = this.air = null;
    this.applied = -1;
    this.running = false;
  }

  private startSource<T extends AudioScheduledSourceNode>(node: T, at: number): T {
    node.start(at);
    this.sources.push(node);
    this.core.sources++;
    return node;
  }

  /** The partials under a low-pass, the bed's gain at 0 until the first update. */
  private buildHum(ctx: BaseAudioContext, at: number): GainNode {
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.core.ambience);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = this.def.hum.top;
    lp.connect(out);
    for (const [type, f, level] of this.def.hum.parts) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g).connect(lp);
      this.startSource(o, at);
    }
    return out;
  }

  /** Brown noise in a low band, its level breathing. */
  private buildAir(ctx: BaseAudioContext, at: number): GainNode {
    const a = this.def.air;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.core.ambience);
    const breath = ctx.createGain();
    breath.gain.value = 1 - a.depth / 2;
    breath.connect(out);
    const src = ctx.createBufferSource();
    src.buffer = this.core.brown;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = a.freq;
    band.Q.value = a.q;
    src.connect(band).connect(breath);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = a.breath;
    const depth = ctx.createGain();
    depth.gain.value = a.depth / 2;
    lfo.connect(depth).connect(breath.gain);
    this.startSource(lfo, at);
    this.startSource(src, at);
    return out;
  }

  /** One far-off sound from `t`: darkened by distance, from one side. */
  private far(t: number, level: number): void {
    const ctx = this.core.ctx;
    if (!ctx) return;
    const out = ctx.createGain();
    out.gain.value = this.def.far.gain * level;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = between(700, 1300);
    const pan = ctx.createStereoPanner();
    pan.pan.value = between(-0.8, 0.8);
    // On the ambience bus alone (no reverb send: its tail would come back on the sound effects' volume).
    out.connect(lp).connect(pan).connect(this.core.ambience);
    const sounds = this.def.far.sounds ?? FAR_SOUNDS;
    sounds[Math.floor(Math.random() * sounds.length)]!(this.core, out, t);
  }
}
