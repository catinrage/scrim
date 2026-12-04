/** Cylinder pulses, fixed exhaust resonances, separate intake and mechanical/turbulent layers. Native WebAudio, no worklet. */
import type { VehicleEngineVoice } from "../client/looks/vehicles/looks";
import type { AudioCore } from "./engine";
import { EngineDrive, engineWave, type EngineInput } from "./vehicle-engine-model";

const waves = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();
function wave(ctx: BaseAudioContext, cylinders: number, intake: boolean): PeriodicWave {
  let cache = waves.get(ctx);
  if (!cache) waves.set(ctx, cache = new Map());
  const key = `${cylinders}:${intake}`;
  let made = cache.get(key);
  if (!made) {
    const { real, imag } = engineWave(cylinders, intake);
    made = ctx.createPeriodicWave(real, imag);
    cache.set(key, made);
  }
  return made;
}

const GAIN_EPS = 1e-3;
const FREQ_EPS = 0.5;
const changed = (prev: number, next: number, eps: number): boolean => (next === 0 && prev !== 0) || !(Math.abs(next - prev) <= eps);

export class VehicleEngineLoop {
  private readonly drive = new EngineDrive();
  private readonly exhaust: OscillatorNode;
  private readonly intake: OscillatorNode;
  private readonly tone: BiquadFilterNode;
  private readonly exhaustLevel: GainNode;
  private readonly intakeLevel: GainNode;
  private readonly mechanical: GainNode;
  private readonly turbulence: GainNode;
  private readonly nodes: AudioScheduledSourceNode[] = [];
  private last: number;
  private lastCycle = Number.NaN;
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
    const oscillator = (intake: boolean): OscillatorNode => {
      const o = ctx.createOscillator(); o.setPeriodicWave(wave(ctx, voice.cylinders, intake)); o.frequency.value = voice.idle / voice.cylinders;
      this.nodes.push(o); core.sources++; return o;
    };
    this.exhaust = oscillator(false);
    this.intake = oscillator(true);
    const dc = filter("highpass", 12, 0.7);
    const body = filter("peaking", voice.exhaust[0], 0.9); body.gain.value = 5;
    const pipe = filter("peaking", voice.exhaust[1], 1.1); pipe.gain.value = 3;
    this.tone = filter("lowpass", 1800, 0.65);
    this.exhaustLevel = gain();
    this.exhaust.connect(dc).connect(body).connect(pipe).connect(this.tone).connect(this.exhaustLevel).connect(output);
    const inlet = filter("bandpass", voice.intake, 0.7);
    this.intakeLevel = gain(); this.intake.connect(inlet).connect(this.intakeLevel).connect(output);
    const noise = ctx.createBufferSource(); noise.buffer = core.noise; noise.loop = true;
    this.nodes.push(noise); core.sources++;
    const metal = filter("bandpass", 1800 + voice.tone * 1100, 0.6);
    this.mechanical = gain(); noise.connect(metal).connect(this.mechanical).connect(output);
    const breath = filter("lowpass", 320 + voice.tone * 450, 0.6);
    this.turbulence = gain(); noise.connect(breath).connect(this.turbulence).connect(output);
    this.exhaust.start(at); this.intake.start(at);
    noise.start(at, Math.random() * Math.max(0, core.noise.duration - 0.5));
  }

  follow(t: number, s: EngineInput & { running: boolean; id: number }): void {
    if (this.stopped) return;
    this.drive.step(this.voice, s, t - this.last); this.last = t;
    const { rev, load } = this.drive;
    const v = this.voice;
    const firing = v.idle + (v.redline - v.idle) * rev;
    const uneven = (1 - rev) * (0.008 * Math.sin(t * 5.13 + s.id) + 0.004 * Math.sin(t * 21.7));
    const cycle = firing / v.cylinders * (1 + uneven);
    const cycleEps = Math.max(0.2, FREQ_EPS / v.cylinders);
    if (changed(this.lastCycle, cycle, cycleEps)) {
      this.lastCycle = cycle;
      this.exhaust.frequency.setTargetAtTime(cycle, t, 0.025);
      this.intake.frequency.setTargetAtTime(cycle, t, 0.025);
    }
    // These resonators stay fixed; throttle opens the spectral envelope instead of pitching the whole exhaust.
    const toneFreq = 420 + 950 * v.tone + 1800 * load + 400 * rev;
    if (changed(this.lastTone, toneFreq, FREQ_EPS)) {
      this.lastTone = toneFreq;
      this.tone.frequency.setTargetAtTime(toneFreq, t, 0.07);
    }
    const on = s.running ? v.gain : 0;
    const exhaust = on * (0.28 + 0.12 * rev + 0.55 * load);
    if (changed(this.lastExhaust, exhaust, GAIN_EPS)) {
      this.lastExhaust = exhaust;
      this.exhaustLevel.gain.setTargetAtTime(exhaust, t, 0.05);
    }
    const intake = on * (0.025 + 0.23 * load) * (0.5 + rev);
    if (changed(this.lastIntake, intake, GAIN_EPS)) {
      this.lastIntake = intake;
      this.intakeLevel.gain.setTargetAtTime(intake, t, 0.06);
    }
    const mechanical = on * (0.008 + 0.018 * rev) * (1 + (v.rasp ?? 0));
    if (changed(this.lastMechanical, mechanical, GAIN_EPS)) {
      this.lastMechanical = mechanical;
      this.mechanical.gain.setTargetAtTime(mechanical, t, 0.05);
    }
    const turbulence = on * (0.025 + 0.13 * load) * (0.35 + rev);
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
