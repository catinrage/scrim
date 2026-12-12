/** Cylinder pulses, fixed exhaust resonances, separate intake and mechanical/turbulent layers. Native WebAudio, no worklet. */
import type { VehicleEngineVoice } from "../client/looks/vehicles/looks";
import type { AudioCore } from "./engine";
import { EngineDrive, type EngineInput } from "./vehicle-engine-model";
import { makeLoop } from "./buffers";
import { combustion, PULSE_SAMPLES } from "./vehicle-combustion";

const waves = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
function wave(ctx: BaseAudioContext, cylinders: number, intake: boolean): AudioBuffer {
  let cache = waves.get(ctx);
  if (!cache) waves.set(ctx, cache = new Map());
  const key = `${cylinders}:${intake}`;
  let made = cache.get(key);
  if (!made) {
    made = makeLoop(ctx, combustion(cylinders, intake));
    cache.set(key, made);
  }
  return made;
}

const GAIN_EPS = 1e-3;
const FREQ_EPS = 0.5;
const changed = (prev: number, next: number, eps: number): boolean => (next === 0 && prev !== 0) || !(Math.abs(next - prev) <= eps);

export class VehicleEngineLoop {
  private readonly drive = new EngineDrive();
  private readonly exhaust: AudioBufferSourceNode;
  private readonly intake: AudioBufferSourceNode;
  private readonly tone: BiquadFilterNode;
  private readonly exhaustLevel: GainNode;
  private readonly intakeLevel: GainNode;
  private readonly mechanical: GainNode;
  private readonly turbulence: GainNode;
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private last: number;
  private readonly rateScale: number;
  private lastRate = Number.NaN;
  private lastTone = Number.NaN;
  private lastExhaust = Number.NaN;
  private lastIntake = Number.NaN;
  private lastMechanical = Number.NaN;
  private lastTurbulence = Number.NaN;
  private stopped = false;

  constructor(core: AudioCore, private readonly voice: VehicleEngineVoice, output: AudioNode, at: number) {
    const ctx = core.ctx!;
    this.last = at - 1 / 60;
    const filter = (type: BiquadFilterType, hz: number, q: number): BiquadFilterNode => {
      const node = ctx.createBiquadFilter(); node.type = type; node.frequency.value = hz; node.Q.value = q; return node;
    };
    const gain = (): GainNode => { const g = ctx.createGain(); g.gain.value = 0; return g; };
    this.rateScale = PULSE_SAMPLES / ctx.sampleRate;
    const source = (intake: boolean): AudioBufferSourceNode => {
      const o = ctx.createBufferSource();
      o.buffer = wave(ctx, voice.cylinders, intake);
      o.loop = true;
      o.playbackRate.value = voice.idle * this.rateScale;
      this.nodes.push(o); core.sources++; return o;
    };
    this.exhaust = source(false);
    this.intake = source(true);
    const dc = filter("highpass", 31, 0.7);
    const body = filter("peaking", voice.exhaust[0], 0.9); body.gain.value = 4;
    const pipe = filter("peaking", voice.exhaust[1], 1.1); pipe.gain.value = 3;
    this.tone = filter("lowpass", 1800, 0.65);
    this.exhaustLevel = gain();
    this.exhaust.connect(dc).connect(body).connect(pipe).connect(this.tone).connect(this.exhaustLevel).connect(output);
    const inlet = filter("bandpass", voice.intake, 1.15);
    this.intakeLevel = gain(); this.intake.connect(inlet).connect(this.intakeLevel).connect(output);
    const noise = ctx.createBufferSource(); noise.buffer = core.noise; noise.loop = true;
    this.nodes.push(noise); core.sources++;
    const metal = filter("bandpass", 1800 + voice.tone * 1100, 0.6);
    // A little clatter on each pressure peak, with a different noise trace
    // every cycle. This stays in its own band as the motor changes speed.
    const chatter = gain();
    chatter.gain.value = 0.34;
    this.exhaust.connect(chatter.gain);
    this.mechanical = gain();
    noise.connect(metal).connect(chatter).connect(this.mechanical).connect(output);
    const breath = filter("lowpass", 320 + voice.tone * 450, 0.6);
    this.turbulence = gain(); noise.connect(breath).connect(this.turbulence).connect(output);
    // Keep the banks in sync without phase-locking two vehicles at idle.
    const phase = Math.random() * this.exhaust.buffer!.duration;
    this.exhaust.start(at, phase);
    this.intake.start(at, phase);
    noise.start(at, Math.random() * Math.max(0, core.noise.duration - 0.5));
  }

  follow(t: number, s: EngineInput & { running: boolean; id: number }): void {
    if (this.stopped) return;
    this.drive.step(this.voice, s, t - this.last); this.last = t;
    const { rev, load } = this.drive;
    const v = this.voice;
    const firing = v.idle + (v.redline - v.idle) * rev;
    // Idle scatter per vehicle. Individual firing jitter lives in the trace,
    // so a steady engine needs no frame-by-frame pitch automation.
    const uneven = (1 - rev) * 0.012 * Math.sin(s.id * 5.13);
    const rate = firing * (1 + uneven) * this.rateScale;
    if (changed(this.lastRate, rate, this.rateScale * 0.085)) {
      this.lastRate = rate;
      this.exhaust.playbackRate.setTargetAtTime(rate, t, 0.025);
      this.intake.playbackRate.setTargetAtTime(rate, t, 0.025);
    }
    // These resonators stay fixed; throttle opens the spectral envelope instead of pitching the whole exhaust.
    const toneFreq = 230 + 250 * v.tone + (430 + 420 * v.tone) * load + 260 * rev;
    if (changed(this.lastTone, toneFreq, FREQ_EPS)) {
      this.lastTone = toneFreq;
      this.tone.frequency.setTargetAtTime(toneFreq, t, 0.07);
    }
    const on = s.running ? v.gain * (0.66 + 0.32 * v.tone) : 0;
    const exhaust = on * (0.29 + 0.11 * rev + 0.36 * load);
    if (changed(this.lastExhaust, exhaust, GAIN_EPS)) {
      this.lastExhaust = exhaust;
      this.exhaustLevel.gain.setTargetAtTime(exhaust, t, 0.05);
    }
    const intake = on * (0.058 + 0.58 * load) * (0.53 + 0.68 * rev);
    if (changed(this.lastIntake, intake, GAIN_EPS)) {
      this.lastIntake = intake;
      this.intakeLevel.gain.setTargetAtTime(intake, t, 0.06);
    }
    const mechanical = on * (0.068 + 0.044 * rev) * (1 + (v.rasp ?? 0));
    if (changed(this.lastMechanical, mechanical, GAIN_EPS)) {
      this.lastMechanical = mechanical;
      this.mechanical.gain.setTargetAtTime(mechanical, t, 0.05);
    }
    const turbulence = on * (0.095 + 0.56 * load + 0.16 * rev * (1 - load)) * (0.38 + rev);
    if (changed(this.lastTurbulence, turbulence, GAIN_EPS)) {
      this.lastTurbulence = turbulence;
      this.turbulence.gain.setTargetAtTime(turbulence, t, 0.06);
    }
  }

  stop(t: number): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const node of this.nodes) node.stop(t + 0.5);
    this.nodes[0]!.addEventListener("ended", () => {
      this.exhaustLevel.disconnect(); this.intakeLevel.disconnect(); this.mechanical.disconnect(); this.turbulence.disconnect();
    });
  }
}
