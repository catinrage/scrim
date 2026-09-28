/**
 * The idle world's sound (PLAN §3): desert wind with slow gusts and a thin
 * whistle, distant birds by day, crickets by night, a lamp's hum up close.
 * Wind (from Sonic Sense's `WindBed`), crickets and hum are continuous graphs
 * built once, whose levels follow the mix (no allocation per frame); birds are
 * short calls scheduled every few seconds while it is day.
 */
import type { AmbienceMix } from "./ambience-mix";
import type { AudioCore } from "./engine";
import { between } from "./synth-kit";

const WIND_LEVEL = 0.1;
/** The wind bed's band centre (Hz) in still air, and how far it climbs per m/s of wind (weather round). */
const WIND_BAND = 340;
const WIND_BAND_PER_MS = 40;
const WHISTLE_LEVEL = 0.014;
const CRICKET_LEVEL = 0.018;
const HUM_LEVEL = 0.03;
const BIRD_LEVEL = 0.04;
/** Seconds for a bed to swell or settle. */
const SWELL = 0.8;
/** Seconds between bird calls (at full daylight). */
const BIRD_GAP: readonly [number, number] = [2.5, 7];

interface Cricket {
  freq: number;
  pulse: number;
  chirp: number;
  pan: number;
}

const CRICKETS: readonly Cricket[] = [
  { freq: 4300, pulse: 32, chirp: 1.1, pan: -0.55 },
  { freq: 4650, pulse: 28.5, chirp: 0.83, pan: 0.6 },
];

export class Ambience {
  private running = false;
  private sources: AudioScheduledSourceNode[] = [];
  private wind: GainNode | null = null;
  private crickets: GainNode | null = null;
  private hum: GainNode | null = null;
  private applied = { wind: -1, crickets: -1, hum: -1 };
  private nextBird = 1.5;
  /** The wind bed's parts the weather moves (weather round): its band, gust gain and whistle. */
  private windBand: BiquadFilterNode | null = null;
  private windGust: GainNode | null = null;
  private windWhistle: GainNode | null = null;
  private windApplied = { band: -1, gust: -1, whistle: -1 };

  constructor(private readonly core: AudioCore) {}

  get active(): boolean {
    return this.running;
  }

  /** Build the beds (silent until the first update). `at` defaults to now. */
  start(at = this.core.now): void {
    const ctx = this.core.ctx;
    if (!ctx || this.running) return;
    this.running = true;
    this.wind = this.buildWind(ctx, at);
    this.crickets = this.buildCrickets(ctx, at);
    this.hum = this.buildHum(ctx, at);
    this.nextBird = at + between(0.5, 2);
  }

  /** Follow the mix; schedule bird calls. `now` defaults to the context clock (offline rendering passes its own). */
  update(mix: AmbienceMix, now = this.core.now): void {
    if (!this.running) return;
    this.level(this.wind, "wind", mix.wind * WIND_LEVEL, now);
    this.level(this.crickets, "crickets", mix.crickets * CRICKET_LEVEL, now);
    this.level(this.hum, "hum", mix.hum * HUM_LEVEL, now);
    if (now >= this.nextBird) {
      if (mix.birds > 0.05) this.bird(now + 0.05, mix.birds);
      this.nextBird = now + between(BIRD_GAP[0], BIRD_GAP[1]) / Math.max(0.35, mix.birds);
    }
  }

  stop(): void {
    const ctx = this.core.ctx;
    if (!ctx || !this.running) return;
    const t = ctx.currentTime;
    for (const g of [this.wind, this.crickets, this.hum]) g?.gain.setTargetAtTime(0, t, SWELL / 4);
    for (const s of this.sources) s.stop(t + SWELL);
    this.sources = [];
    this.wind = this.crickets = this.hum = null;
    this.windBand = this.windGust = this.windWhistle = null;
    this.applied = { wind: -1, crickets: -1, hum: -1 };
    this.windApplied = { band: -1, gust: -1, whistle: -1 };
    this.running = false;
  }

  /**
   * The wind of the weather (m/s) and how hard it gusts now (-1..1): the bed's band climbs as it blows harder (a
   * gale howls), each gust swells it, and the thin whistle comes up in a strong wind. Moves params only on change.
   */
  gusts(speed: number, gust: number, now = this.core.now): void {
    if (!this.running) return;
    const band = WIND_BAND + WIND_BAND_PER_MS * Math.min(speed, 18);
    const swell = 0.65 * (1 + 0.45 * gust * Math.min(1, speed / 3));
    const whistle = (WHISTLE_LEVEL / WIND_LEVEL) * (0.6 + 2.6 * Math.min(1, Math.max(0, (speed - 3) / 9)));
    const a = this.windApplied;
    if (this.windBand && Math.abs(a.band - band) > 4) {
      a.band = band;
      this.windBand.frequency.setTargetAtTime(band, now, 0.6);
    }
    if (this.windGust && Math.abs(a.gust - swell) > 0.01) {
      a.gust = swell;
      this.windGust.gain.setTargetAtTime(swell, now, 0.25);
    }
    if (this.windWhistle && Math.abs(a.whistle - whistle) > 0.005) {
      a.whistle = whistle;
      this.windWhistle.gain.setTargetAtTime(whistle, now, 0.8);
    }
  }

  private level(g: GainNode | null, key: keyof Ambience["applied"], value: number, now: number): void {
    if (!g || Math.abs(this.applied[key] - value) < 1e-4) return;
    this.applied[key] = value;
    g.gain.setTargetAtTime(value, now, SWELL / 3);
  }

  private startSource<T extends AudioScheduledSourceNode>(node: T, at: number): T {
    node.start(at);
    this.sources.push(node);
    return node;
  }

  private lfo(ctx: BaseAudioContext, freq: number, depth: number, target: AudioParam, at: number, type: OscillatorType = "sine"): void {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const d = ctx.createGain();
    d.gain.value = depth;
    o.connect(d).connect(target);
    this.startSource(o, at);
  }

  /** Brown noise through a slowly sweeping band, swelling in gusts, with a thin whistle riding the gusts. */
  private buildWind(ctx: BaseAudioContext, at: number): GainNode {
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.core.ambience);
    const gust = ctx.createGain();
    gust.gain.value = 0.65;
    gust.connect(out);
    const src = ctx.createBufferSource();
    src.buffer = this.core.brown;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = WIND_BAND + WIND_BAND_PER_MS * 2;
    band.Q.value = 0.55;
    src.connect(band).connect(gust);
    this.windBand = band;
    this.windGust = gust;
    this.lfo(ctx, 0.07, 220, band.frequency, at);
    this.lfo(ctx, 0.13, 0.35, gust.gain, at);
    this.startSource(src, at);

    const hiss = ctx.createBufferSource();
    hiss.buffer = this.core.noise;
    hiss.loop = true;
    const whistleBand = ctx.createBiquadFilter();
    whistleBand.type = "bandpass";
    whistleBand.frequency.value = 1700;
    whistleBand.Q.value = 7;
    const whistle = ctx.createGain();
    whistle.gain.value = WHISTLE_LEVEL / WIND_LEVEL;
    hiss.connect(whistleBand).connect(whistle).connect(gust);
    this.windWhistle = whistle;
    this.lfo(ctx, 0.05, 350, whistleBand.frequency, at);
    this.startSource(hiss, at);
    return out;
  }

  /** Each cricket: a tone gated by a fast pulse (the chirp's grain) and a slow one (chirp trains). */
  private buildCrickets(ctx: BaseAudioContext, at: number): GainNode {
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.core.ambience);
    for (const c of CRICKETS) {
      const carrier = ctx.createOscillator();
      carrier.frequency.value = c.freq;
      const grain = ctx.createGain();
      grain.gain.value = 0.5;
      const train = ctx.createGain();
      train.gain.value = 0.5;
      const pan = ctx.createStereoPanner();
      pan.pan.value = c.pan;
      carrier.connect(grain).connect(train).connect(pan).connect(out);
      this.lfo(ctx, c.pulse, 0.5, grain.gain, at, "square");
      this.lfo(ctx, c.chirp, 0.5, train.gain, at, "square");
      this.startSource(carrier, at);
    }
    return out;
  }

  /** Mains-like hum of a lamp: 100 Hz and its harmonics, with a faint buzz. */
  private buildHum(ctx: BaseAudioContext, at: number): GainNode {
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.core.ambience);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 900;
    lp.connect(out);
    const parts: [OscillatorType, number, number][] = [
      ["sine", 100, 0.6],
      ["sine", 200, 0.25],
      ["sawtooth", 50, 0.12],
    ];
    for (const [type, f, g] of parts) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const gain = ctx.createGain();
      gain.gain.value = g;
      o.connect(gain).connect(lp);
      this.startSource(o, at);
    }
    return out;
  }

  /** A distant bird: two to five quick chirps (or a trill), from a random side, darkened by distance. */
  private bird(t: number, level: number): void {
    const ctx = this.core.ctx;
    if (!ctx) return;
    const out = ctx.createGain();
    out.gain.value = BIRD_LEVEL * level;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = between(4200, 6500);
    const pan = ctx.createStereoPanner();
    pan.pan.value = between(-0.75, 0.75);
    out.connect(lp).connect(pan).connect(this.core.ambience);
    const base = between(2500, 4000);
    const trill = Math.random() < 0.3;
    const n = trill ? 6 + Math.floor(Math.random() * 4) : 2 + Math.floor(Math.random() * 4);
    let at = t;
    for (let i = 0; i < n; i++) {
      const f = base * between(0.92, 1.12);
      const up = Math.random() < 0.6;
      this.core.tone(out, at, { f0: f, f1: f * (up ? 1.35 : 0.75), glide: trill ? 0.03 : 0.06, attack: 0.006, decay: trill ? 0.035 : between(0.05, 0.09), gain: 1 });
      at += trill ? 0.045 : between(0.09, 0.2);
    }
  }
}
