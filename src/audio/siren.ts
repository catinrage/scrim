/**
 * An alarm's siren (docs/plan M14: "a clear sight raises the alarm: beacons and a siren"): one loop while an alarm is
 * up, heard from its horn — near it, in the room; far across the yard, thin and through the walls (it is placed as
 * every sound is: distance, air, walls, pan).
 *
 * It must not tire the ear, so:
 * - its wail is low (a rise and fall between two pitches well under 1 kHz, through a horn's band and a low-pass:
 *   nothing piercing), and slow;
 * - the horn turns: its level swells and falls as it sweeps past the listener, so no note is held flat;
 * - it sits back once it has been heard — its level is the director's (audio/mode-loops.ts): full while the alarm is
 *   fresh, lower as it wears on, and stepping back under every other sound as that sounds;
 * - it ends by winding down, as a siren does: its pitch falls away as it fades.
 *
 * A continuous graph, built when the alarm is raised and let go a moment after it has wound down; `follow` only
 * moves params. tools/render-sounds may drive the same class offline.
 */
import type { AudioCore } from "./engine";
import type { Placement } from "./spatial";

/** How a siren sounds (its mode's: audio/mode-sounds.ts). */
export interface SirenVoice {
  /** The wail's lowest and highest pitch (Hz), and how long one rise and fall takes (s). */
  readonly low: number;
  readonly high: number;
  readonly wail: number;
  /** The horn: the middle of its band (Hz) and how narrow it is; and the top it keeps (Hz). */
  readonly horn: number;
  readonly q: number;
  readonly top: number;
  /** The horn turns: how often it sweeps past the listener (Hz), and how much of its level it loses turned away (0..1). */
  readonly turn: number;
  readonly away: number;
  /** Its level on the sound effects' bus, at its horn. */
  readonly gain: number;
}

/** How long it takes to wind down (s): its pitch falls and it fades over this; its nodes are let go after it. */
export const WIND_DOWN = 1.6;
/** How quickly its level, darkness and pan follow the listener (s). */
const EASE = 0.09;
/** How far its pitch falls as it winds down (a share of its middle pitch). */
const SPUN_DOWN = 0.42;

export class Siren {
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private readonly reeds: OscillatorNode[] = [];
  private readonly out: GainNode;
  private readonly lp: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly depth: GainNode;
  private stopped = false;

  constructor(
    private readonly core: AudioCore,
    private readonly voice: SirenVoice,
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
    // The room it rings in: far off, mostly this is left of it.
    const send = ctx.createGain();
    send.gain.value = 0.3;
    this.out.connect(send).connect(core.reverbIn);
    // The horn's throat, and the turning of it.
    const horn = ctx.createBiquadFilter();
    horn.type = "bandpass";
    horn.frequency.value = voice.horn;
    horn.Q.value = voice.q;
    const top = ctx.createBiquadFilter();
    top.type = "lowpass";
    top.frequency.value = voice.top;
    const turned = this.gain(1 - voice.away / 2);
    horn.connect(top).connect(turned).connect(this.lp);
    this.osc("sine", voice.turn).connect(this.gain(voice.away / 2)).connect(turned.gain);
    // Two reeds a few cents apart (a soft triangle, and a thin saw for the horn's edge), wailing together.
    const mid = (voice.low + voice.high) / 2;
    this.depth = this.gain((voice.high - voice.low) / 2);
    this.osc("sine", 1 / voice.wail).connect(this.depth);
    for (const [type, level, cents] of [["triangle", 0.7, 0], ["sawtooth", 0.2, 9]] as const) {
      const reed = this.osc(type, mid);
      reed.detune.value = cents;
      this.depth.connect(reed.frequency);
      reed.connect(this.gain(level)).connect(horn);
      this.reeds.push(reed);
    }
    for (const n of this.nodes) n.start(at);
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

  /** Follow at context time `t`: its level (0..1: how far forward it sits), and where it is heard from. */
  follow(t: number, level: number, p: Placement): void {
    if (this.stopped) return;
    this.out.gain.setTargetAtTime(this.voice.gain * level * p.gain, t, EASE);
    this.lp.frequency.setTargetAtTime(p.cutoff, t, EASE);
    this.pan.pan.setTargetAtTime(p.pan, t, EASE);
  }

  /** Wind it down from `t`: its pitch falls away as it fades; then its nodes are let go. */
  stop(t = this.core.start): void {
    if (this.stopped) return;
    this.stopped = true;
    const mid = (this.voice.low + this.voice.high) / 2;
    this.depth.gain.setTargetAtTime(0, t, WIND_DOWN / 6);
    for (const reed of this.reeds) reed.frequency.setTargetAtTime(mid * SPUN_DOWN, t, WIND_DOWN / 3);
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, WIND_DOWN / 4);
    for (const n of this.nodes) n.stop(t + WIND_DOWN);
    this.nodes[0]?.addEventListener("ended", () => this.out.disconnect());
  }
}
