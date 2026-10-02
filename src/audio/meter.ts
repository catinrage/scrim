/**
 * A meter on the game's sound, for test runs: `__scrim.ext.audio.meter()`
 * (client/systems/audio.ts), driven by the shot harness's `sound-guard`
 * scenario and by the desktop app's sound check (desktop/sound-check.ts).
 * Nothing of it is in the graph until it is started, and nothing after it is
 * stopped: a game nobody meters is not changed by it.
 *
 * It listens to the world's four buses (the ambience, the effects, what is
 * sent to the reverb, the post bus) and to the master chain's two ends (what
 * it is handed, what it gives the output), each through an analyser of its
 * own, read every few milliseconds — the windows overlap, so no sample
 * passes unread — and keeps, per **phase** of the run (`mark`), each tap's
 * highest level, its mean level, how many samples were no number and when
 * the first was. While the world is held (paused, its tab hidden) the taps
 * hold what they heard last: those readings are counted (`held`), not
 * measured.
 *
 * The taps are on buses and on the chain, never on a source: a looping
 * source whose only listener is a filter is where the desktop app's browser
 * went wrong (audio/buffers.ts `loopsWhole`), and an analyser on it is a
 * second listener, which hides that very fault. When the mix is cut (a match
 * ends, the guard heals) or the chain is made anew, the taps move to the
 * nodes that took their place.
 */
import { makeFault } from "./buffers";
import type { AudioCore } from "./engine";
import { emptyReading, measure, type Bus, type GuardStats } from "./guard";

/** What it listens to: the four buses, and the master chain's two ends. */
export type MeterTap = Bus | "handed" | "gave";
export const METER_TAPS: readonly MeterTap[] = ["ambience", "effects", "reverb", "post", "handed", "gave"];

/** Samples in a reading (an analyser's window): 43 ms at 48 kHz. */
const WINDOW = 2048;
/** Between two readings (ms): well under a window, so the windows overlap. */
const EVERY_MS = 20;

/** What a tap carried over a phase. */
export interface TapLevels {
  /** The highest finite level. */
  peak: number;
  /** The root mean square over every reading. */
  rms: number;
  /** Samples that were no number (a sample is read by more than one window). */
  bad: number;
  /** Readings with such a sample; and the first of them, in ms from the meter's start (-1: none). */
  badReadings: number;
  firstBad: number;
}

export interface MeterPhase {
  readonly name: string;
  /** When it began and ended, in ms from the meter's start. */
  readonly from: number;
  to: number;
  /** The audio clock (the world's context, s) as it began and ended: a held world's stands still. */
  readonly clockFrom: number;
  clockTo: number;
  /** Readings taken, and readings skipped because the world was held. */
  readings: number;
  held: number;
  readonly taps: Record<MeterTap, TapLevels>;
}

export interface MeterReport {
  /** The world's context: its sample rate and its state as the report was made. */
  readonly rate: number;
  readonly state: string;
  readonly phases: readonly MeterPhase[];
  /** What the engine's guard did over the whole run (audio/guard.ts). */
  readonly guard: GuardStats;
}

interface Tap {
  readonly tap: AnalyserNode;
  /** The node it listens to now. */
  node: AudioNode | null;
  /** The sum of its readings' mean squares over the phase. */
  power: number;
}

export class SoundMeter {
  private readonly taps = new Map<MeterTap, Tap>();
  private readonly samples = new Float32Array(WINDOW);
  private readonly reading = emptyReading();
  private phases: MeterPhase[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;
  /** The chain's last node the taps were hung for (another: the chain was made anew). */
  private chainEnd: AudioNode | null = null;

  constructor(private readonly core: AudioCore) {}

  get running(): boolean {
    return this.timer !== null;
  }

  /** Hang the taps and read them from now on, in a first phase `name`. False: the engine has no context yet. */
  start(name = "start"): boolean {
    const ctx = this.core.ctx;
    if (!ctx) return false;
    this.stop();
    for (const tap of METER_TAPS) {
      const an = ctx.createAnalyser();
      an.fftSize = WINDOW;
      this.taps.set(tap, { tap: an, node: null, power: 0 });
    }
    this.phases = [];
    this.startedAt = performance.now();
    this.mark(name);
    this.timer = setInterval(() => this.read(), EVERY_MS);
    return true;
  }

  /** A phase begins (the one before it ends). */
  mark(name: string): void {
    const now = this.now();
    const clock = this.core.now;
    this.close(now, clock);
    const taps = {} as Record<MeterTap, TapLevels>;
    for (const tap of METER_TAPS) taps[tap] = { peak: 0, rms: 0, bad: 0, badReadings: 0, firstBad: -1 };
    for (const t of this.taps.values()) t.power = 0;
    this.phases.push({ name, from: now, to: now, clockFrom: clock, clockTo: clock, readings: 0, held: 0, taps });
  }

  /** Take the taps off and read no more; what was measured stays for `report`. */
  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.close(this.now(), this.core.now);
    for (const t of this.taps.values()) this.unhang(t);
    this.taps.clear();
    this.chainEnd = null;
  }

  report(): MeterReport {
    this.close(this.now(), this.core.now);
    const ctx = this.core.ctx;
    return { rate: ctx?.sampleRate ?? 0, state: this.core.state, phases: this.phases.map((p) => ({ ...p })), guard: this.core.guarded };
  }

  private now(): number {
    return Math.round(performance.now() - this.startedAt);
  }

  /** The phase in hand, brought up to now: its end, and each tap's mean level so far. */
  private close(now: number, clock: number): void {
    const phase = this.phases.at(-1);
    if (!phase) return;
    phase.to = now;
    phase.clockTo = clock;
    for (const [name, t] of this.taps) phase.taps[name].rms = phase.readings > 0 ? Math.sqrt(t.power / phase.readings) : 0;
  }

  /** One reading of every tap, now (the timer's; a test takes its own). */
  read(): void {
    const core = this.core;
    const phase = this.phases.at(-1);
    if (!core.ctx || !phase) return;
    this.follow();
    // Held still, an analyser holds its last window: nothing new was heard.
    if (!core.ready) {
      phase.held++;
      return;
    }
    phase.readings++;
    for (const [name, t] of this.taps) {
      t.tap.getFloatTimeDomainData(this.samples);
      const r = measure(this.samples, this.reading);
      const levels = phase.taps[name];
      if (r.peak > levels.peak) levels.peak = r.peak;
      t.power += r.power;
      if (r.bad > 0) {
        levels.bad += r.bad;
        levels.badReadings++;
        if (levels.firstBad < 0) levels.firstBad = this.now();
      }
    }
  }

  /** Each tap on the node that stands for it now: a mix that was cut and a chain made anew left the old ones behind. */
  private follow(): void {
    const core = this.core;
    const chain = core.chain;
    // (A chain made anew took every listener off the master: the tap on it is hung again.)
    const anew = chain.output !== this.chainEnd;
    this.chainEnd = chain.output;
    this.hang("ambience", core.ambience, false);
    this.hang("effects", core.sfx, false);
    this.hang("reverb", core.reverbIn, false);
    this.hang("post", core.post, false);
    this.hang("handed", chain.input, anew);
    this.hang("gave", chain.output, anew);
  }

  private hang(name: MeterTap, node: AudioNode, again: boolean): void {
    const t = this.taps.get(name);
    if (!t || (t.node === node && !again)) return;
    this.unhang(t);
    node.connect(t.tap);
    t.node = node;
  }

  private unhang(t: Tap): void {
    if (!t.node) return;
    try {
      t.node.disconnect(t.tap);
    } catch {
      // Not connected any more (the engine took every listener off the node): nothing to take off.
    }
    t.node = null;
  }
}

const METERS = new WeakMap<AudioCore, SoundMeter>();

/** The engine's meter (one per engine: it outlives a match, as the page's engine does). */
export function meterOf(core: AudioCore): SoundMeter {
  let meter = METERS.get(core);
  if (!meter) METERS.set(core, (meter = new SoundMeter(core)));
  return meter;
}

/**
 * Debug: play `seconds` of infinities into a bus of the world's mix — what a fault does to the master chain, for the
 * guard's test in a real browser. The source feeds the bus's own gain: nothing of the mix is changed by it but what
 * it carries. False: the engine cannot sound now.
 */
export function playFault(core: AudioCore, bus: Bus, seconds = 0.05): boolean {
  const ctx = core.ctx;
  if (!ctx || !core.ready) return false;
  const src = ctx.createBufferSource();
  src.buffer = makeFault(ctx, seconds);
  src.connect(bus === "ambience" ? core.ambience : bus === "effects" ? core.sfx : bus === "reverb" ? core.reverbIn : core.post);
  src.start();
  return true;
}
