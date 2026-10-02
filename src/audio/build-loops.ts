/**
 * What a building keeps sounding while it works (Buildings), followed once a frame by the audio director
 * (audio/director.ts) — as a tripwire's hum is (audio/deployables-loops.ts):
 *
 * - **a coil's hum** (a building whose head's look has a `hum`: client/looks/buildings/types.ts): the nearest
 *   working one's — a mains buzz under a thin whine that climbs as its charge gathers and drops when it lets go —,
 *   heard only close by, panned toward it. One continuous graph on the sfx bus, its level and pitch eased.
 */
import { BUILDING_LOOKS } from "../client/looks/buildings";
import { chargeOf } from "../client/mounts";
import type { ClientContext } from "../client/system";
import { buildings } from "../sim/build/building";
import { sentryOf } from "../sim/build/work-sentry";
import { BUILDINGS } from "../sim/content";
import type { AudioCore } from "./engine";

/** The hum's buzz (Hz) and its whine, empty to full (Hz); how quickly its level and pitch follow (s). */
const HUM = { buzz: 100, whine: [820, 2350], ease: 0.12 } as const;

export class BuildLoops {
  private out: GainNode | null = null;
  private pan: StereoPannerNode | null = null;
  private whine: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;
  private sources: OscillatorNode[] = [];
  private level = -1;
  private charge = -1;

  constructor(private readonly core: AudioCore) {}

  /** Once a frame: the hum's level, pan and pitch for the listener at (lx, ly). */
  update(game: ClientContext, lx: number, ly: number): void {
    const ctx = this.core.ctx;
    if (!ctx || !this.core.ready) return;
    let best = 0;
    let bx = lx;
    let charge = 0;
    let far = 1;
    for (const e of buildings(game.sim)) {
      const hum = BUILDING_LOOKS.find(e.def)?.head?.hum;
      if (!hum || e.progress < 1 || e.mounts.length === 0) continue;
      // Only one that works hums (its power on, its brain awake).
      const def = BUILDINGS.find(e.def);
      if (!def || sentryOf(e, def, 0)?.state.live !== true) continue;
      const d = Math.hypot(e.x - lx, e.y - ly);
      const k = d >= hum.far ? 0 : d <= hum.near ? 1 : 1 - (d - hum.near) / (hum.far - hum.near);
      const level = k * k * hum.gain;
      if (level <= best) continue;
      best = level;
      bx = e.x;
      far = hum.far;
      charge = chargeOf(e.mounts[0]!);
    }
    const level = Math.round(best * 1000) / 1000;
    const full = Math.round(charge * 50) / 50;
    if (level === this.level && full === this.charge) return;
    this.level = level;
    this.charge = full;
    if (level > 0 && !this.out) this.build(ctx);
    if (!this.out || !this.pan || !this.whine || !this.whineGain) return;
    const at = ctx.currentTime;
    this.out.gain.setTargetAtTime(level, at, HUM.ease);
    this.pan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, (bx - lx) / far)), at, HUM.ease);
    this.whine.frequency.setTargetAtTime(HUM.whine[0] + (HUM.whine[1] - HUM.whine[0]) * full, at, 0.04);
    this.whineGain.gain.setTargetAtTime(0.05 + 0.2 * full * full, at, 0.04);
  }

  /** Silence (a restart, the page going). */
  stop(): void {
    const ctx = this.core.ctx;
    if (this.out && ctx) this.out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    this.level = -1;
    this.charge = -1;
  }

  /** The match ends: its oscillators stop for good (a later coil builds them again). */
  dispose(): void {
    this.stop();
    const at = (this.core.ctx?.currentTime ?? 0) + 0.2;
    for (const o of this.sources) o.stop(at);
    this.sources = [];
    this.out = null;
    this.pan = null;
    this.whine = null;
    this.whineGain = null;
  }

  /** A mains buzz and a whine, always running once built (its gain at 0 when no coil is near). */
  private build(ctx: BaseAudioContext): void {
    const out = ctx.createGain();
    out.gain.value = 0;
    const pan = ctx.createStereoPanner();
    out.connect(pan).connect(this.core.sfx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 4200;
    lp.connect(out);
    const at = ctx.currentTime;
    const voice = (type: OscillatorType, f: number, g: number): { o: OscillatorNode; gain: GainNode } => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const gain = ctx.createGain();
      gain.gain.value = g;
      o.connect(gain).connect(lp);
      o.start(at);
      this.sources.push(o);
      return { o, gain };
    };
    voice("sawtooth", HUM.buzz, 0.3);
    voice("sine", HUM.buzz * 2, 0.34);
    voice("sine", HUM.buzz * 3 + 1.5, 0.12);
    const w = voice("sine", HUM.whine[0], 0.05);
    this.out = out;
    this.pan = pan;
    this.whine = w.o;
    this.whineGain = w.gain;
  }
}
