/**
 * The idle world's sound (PLAN §3): desert wind with slow gusts and a thin
 * whistle, distant birds by day, crickets by night, a lamp's hum up close.
 * Wind (from Sonic Sense's `WindBed`), crickets and hum are independent
 * continuous beds built lazily when their intensity rises above 0 and shut
 * down once faded cleanly back to 0 (no idle DSP in clear daytime); birds are
 * short calls scheduled every few seconds while it is day and disconnected on
 * ended.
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
/** Below this target gain a bed ramps to 0 and shuts down after `SHUTDOWN_AFTER` s. */
const BED_SILENT = 1e-4;
const SHUTDOWN_AFTER = SWELL * 2;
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

interface Bed {
  readonly out: GainNode;
  readonly sources: AudioScheduledSourceNode[];
  applied: number;
  quietSince: number;
}

/** Disconnect bus nodes once every scheduled source feeding them has ended. */
function disconnectOnEnd(sources: readonly AudioScheduledSourceNode[], nodes: readonly AudioNode[]): void {
  let left = sources.length;
  const cleanup = (): void => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  };
  if (left === 0) {
    cleanup();
    return;
  }
  const done = (): void => {
    if (--left <= 0) cleanup();
  };
  for (const s of sources) {
    if (typeof s.addEventListener === "function") s.addEventListener("ended", done, { once: true });
    else s.onended = done;
  }
}

function stopBed(bed: Bed, t: number, tail: number): void {
  bed.out.gain.setTargetAtTime(0, t, Math.max(0.005, tail / 4));
  disconnectOnEnd(bed.sources, [bed.out]);
  for (const s of bed.sources) s.stop(t + tail);
}

export class Ambience {
  private running = false;
  private windBed: Bed | null = null;
  private cricketsBed: Bed | null = null;
  private humBed: Bed | null = null;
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

  /** Enable ambience tracking; individual beds start lazily on the first non-zero mix update. */
  start(at = this.core.now): void {
    const ctx = this.core.ctx;
    if (!ctx || this.running) return;
    this.running = true;
    this.nextBird = at + between(0.5, 2);
  }

  /** Follow the mix; lazily start active beds, shut down silent ones after fade, and schedule bird calls. */
  update(mix: AmbienceMix, now = this.core.now): void {
    const ctx = this.core.ctx;
    if (!this.running || !ctx) return;
    this.windBed = this.followBed(this.windBed, mix.wind * WIND_LEVEL, now, () => this.buildWind(ctx, now), () => {
      this.windBand = this.windGust = this.windWhistle = null;
      this.windApplied = { band: -1, gust: -1, whistle: -1 };
    });
    this.cricketsBed = this.followBed(this.cricketsBed, mix.crickets * CRICKET_LEVEL, now, () => this.buildCrickets(ctx, now));
    this.humBed = this.followBed(this.humBed, mix.hum * HUM_LEVEL, now, () => this.buildHum(ctx, now));
    if (now >= this.nextBird) {
      if (mix.birds > 0.05) this.bird(now + 0.05, mix.birds);
      this.nextBird = now + between(BIRD_GAP[0], BIRD_GAP[1]) / Math.max(0.35, mix.birds);
    }
  }

  stop(): void {
    const ctx = this.core.ctx;
    if (!ctx || !this.running) return;
    const t = ctx.currentTime;
    if (this.windBed) stopBed(this.windBed, t, SWELL);
    if (this.cricketsBed) stopBed(this.cricketsBed, t, SWELL);
    if (this.humBed) stopBed(this.humBed, t, SWELL);
    this.windBed = this.cricketsBed = this.humBed = null;
    this.windBand = this.windGust = this.windWhistle = null;
    this.windApplied = { band: -1, gust: -1, whistle: -1 };
    this.running = false;
  }

  /**
   * The wind of the weather (m/s) and how hard it gusts now (-1..1): the bed's band climbs as it blows harder (a
   * gale howls), each gust swells it, and the thin whistle comes up in a strong wind. Moves params only on change.
   */
  gusts(speed: number, gust: number, now = this.core.now): void {
    if (!this.running || !this.windBed) return;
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

  private followBed(bed: Bed | null, target: number, now: number, build: () => Bed, onStop?: () => void): Bed | null {
    if (target > BED_SILENT) {
      const b = bed ?? build();
      b.quietSince = -Infinity;
      if (Math.abs(b.applied - target) >= 1e-4) {
        b.applied = target;
        b.out.gain.setTargetAtTime(target, now, SWELL / 3);
      }
      return b;
    }
    if (!bed) return null;
    if (bed.applied !== 0) {
      bed.applied = 0;
      bed.out.gain.setTargetAtTime(0, now, SWELL / 3);
    }
    if (bed.quietSince === -Infinity || now < bed.quietSince) bed.quietSince = now;
    else if (now - bed.quietSince >= SHUTDOWN_AFTER) {
      stopBed(bed, now, 0.05);
      onStop?.();
      return null;
    }
    return bed;
  }

  private startSource<T extends AudioScheduledSourceNode>(list: AudioScheduledSourceNode[], node: T, at: number): T {
    node.start(at);
    list.push(node);
    return node;
  }

  private lfo(ctx: BaseAudioContext, list: AudioScheduledSourceNode[], freq: number, depth: number, target: AudioParam, at: number, type: OscillatorType = "sine"): void {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const d = ctx.createGain();
    d.gain.value = depth;
    o.connect(d).connect(target);
    this.startSource(list, o, at);
  }

  /** Brown noise through a slowly sweeping band, swelling in gusts, with a thin whistle riding the gusts. */
  private buildWind(ctx: BaseAudioContext, at: number): Bed {
    const sources: AudioScheduledSourceNode[] = [];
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
    this.lfo(ctx, sources, 0.07, 220, band.frequency, at);
    this.lfo(ctx, sources, 0.13, 0.35, gust.gain, at);
    this.startSource(sources, src, at);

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
    this.windApplied = { band: -1, gust: -1, whistle: -1 };
    this.lfo(ctx, sources, 0.05, 350, whistleBand.frequency, at);
    this.startSource(sources, hiss, at);
    return { out, sources, applied: -1, quietSince: -Infinity };
  }

  /** Each cricket: a tone gated by a fast pulse (the chirp's grain) and a slow one (chirp trains). */
  private buildCrickets(ctx: BaseAudioContext, at: number): Bed {
    const sources: AudioScheduledSourceNode[] = [];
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
      this.lfo(ctx, sources, c.pulse, 0.5, grain.gain, at, "square");
      this.lfo(ctx, sources, c.chirp, 0.5, train.gain, at, "square");
      this.startSource(sources, carrier, at);
    }
    return { out, sources, applied: -1, quietSince: -Infinity };
  }

  /** Mains-like hum of a lamp: 100 Hz and its harmonics, with a faint buzz. */
  private buildHum(ctx: BaseAudioContext, at: number): Bed {
    const sources: AudioScheduledSourceNode[] = [];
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
      this.startSource(sources, o, at);
    }
    return { out, sources, applied: -1, quietSince: -Infinity };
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
    let left = n;
    const onEnded = (): void => {
      if (--left > 0) return;
      for (const node of [out, lp, pan]) {
        try { node.disconnect(); } catch {}
      }
    };
    let at = t;
    for (let i = 0; i < n; i++) {
      const f = base * between(0.92, 1.12);
      const up = Math.random() < 0.6;
      this.core.tone(out, at, { f0: f, f1: f * (up ? 1.35 : 0.75), glide: trill ? 0.03 : 0.06, attack: 0.006, decay: trill ? 0.035 : between(0.05, 0.09), gain: 1, onEnded });
      at += trill ? 0.045 : between(0.09, 0.2);
    }
  }
}
