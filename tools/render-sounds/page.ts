/**
 * Browser side of tools/render-sounds.ts: render every job (jobs.ts) through
 * the game's own audio engine on an OfflineAudioContext, post each as a WAV
 * to the tool's server, and draw a contact sheet. Then the voice-length
 * check: every one-cue sound rendered dry (no reverb, no room) must fall
 * silent within the seconds its cue claims from the voice budget
 * (`CUE_INFO[...].dur`), since the engine releases a voice's nodes then.
 */
import { SOUNDS } from "../../src/audio/catalog";
import { CUE_INFO } from "../../src/audio/cues";
import { AudioCore } from "../../src/audio/engine";
import { encodeWav, levels, type Levels } from "../../src/audio/wav";
import { JOBS, specJob, type Job } from "./jobs";
import { drawTile } from "./sheet";

const SR = 44100;
const QUANTUM = 128;
/**
 * Chrome's DynamicsCompressor starts with its gain turned down and releases
 * over ~0.25 s (measured: a tick at 6 ms comes out 23 dB quieter than at
 * 0.3 s). Live, that passes unheard right after the unlock; offline every
 * sound starts at 0, so each render gets this much silent lead-in, trimmed off.
 */
const PRE_ROLL = 0.35;
/** A voice counts as finished once it stays this far below its peak (dB). */
const VOICE_FLOOR_DB = -60;

export interface RenderResult extends Levels {
  name: string;
  seconds: number;
  admitted: number;
  stolen: number;
  dropped: number;
}

export interface VoiceLength {
  name: string;
  cue: string;
  /** Seconds from the voice's first sound until it stays below VOICE_FLOOR_DB re its peak. */
  length: number;
  /** Seconds the cue claims from the budget. */
  dur: number;
}

/**
 * Every render draws the same randomness — the synth's wobble, the debris,
 * the noise buffers —: Math.random is seeded from the job's name before it
 * renders, so two runs of the same code render the same samples, and the
 * renders of a change can be compared with the ones before it sample for
 * sample (a refactor that must not change a sound: `cmp` the WAVs).
 */
function seedRandom(name: string): void {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  let a = h >>> 0;
  // mulberry32
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Render a job; returns its channels with the pre-roll trimmed off. */
async function render(job: Job, dry = false): Promise<{ channels: Float32Array[]; core: AudioCore }> {
  seedRandom(job.name);
  const lead = Math.round((PRE_ROLL * SR) / QUANTUM) * QUANTUM;
  const total = lead + Math.ceil(job.seconds * SR);
  const ctx = new OfflineAudioContext(2, total, SR);
  const core = new AudioCore();
  core.useContext(ctx);
  core.setVolumes({ master: 1, sfx: 1, ambience: 1 });
  if (dry) core.reverbIn.gain.value = 0;
  const steps = new Map<number, ((now: number) => void)[]>();
  job.schedule(core, (t, fn) => {
    const frame = lead + Math.round((t * SR) / QUANTUM) * QUANTUM;
    const list = steps.get(frame) ?? [];
    list.push(fn);
    steps.set(frame, list);
  });
  for (const [frame, fns] of [...steps].sort((a, b) => a[0] - b[0])) {
    if (frame >= total) continue;
    void ctx.suspend(frame / SR).then(() => {
      for (const fn of fns) fn(frame / SR);
      void ctx.resume();
    });
  }
  const buffer = await ctx.startRendering();
  return { channels: [buffer.getChannelData(0).slice(lead), buffer.getChannelData(1).slice(lead)], core };
}

async function renderAll(only?: string[]): Promise<RenderResult[]> {
  const out: RenderResult[] = [];
  for (const job of JOBS) {
    if (only && only.length > 0 && !only.includes(job.name)) continue;
    const { channels, core } = await render(job);
    const lv = levels(channels, SR);
    await fetch(`/wav/${encodeURIComponent(job.name)}`, { method: "POST", body: new Blob([encodeWav(channels, SR)]) });
    const mono = new Float32Array(channels[0]!.length);
    for (let i = 0; i < mono.length; i++) mono[i] = (channels[0]![i]! + channels[1]![i]!) / 2;
    const db = (v: number) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : "-inf");
    drawTile(job.name, `${job.seconds.toFixed(1)}s  peak ${db(lv.peak)} dB  rms ${db(lv.rms)} dB`, mono, SR);
    const s = core.budget.stats;
    out.push({ name: job.name, seconds: job.seconds, ...lv, admitted: s.admitted, stolen: s.stolen, dropped: s.dropped });
  }
  return out;
}

/** First and last sample above `floor` × peak, in seconds. */
function span(channels: readonly Float32Array[], floor: number): [number, number] {
  let peak = 0;
  for (const ch of channels) for (const v of ch) peak = Math.max(peak, Math.abs(v));
  const limit = peak * floor;
  let first = Infinity;
  let last = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      if (Math.abs(ch[i]!) <= limit) continue;
      first = Math.min(first, i);
      last = Math.max(last, i);
    }
  }
  return [first / SR, last / SR];
}

/** Every one-cue sound, dry: how long its voice really rings. */
async function voiceLengths(): Promise<VoiceLength[]> {
  const out: VoiceLength[] = [];
  const floor = Math.pow(10, VOICE_FLOOR_DB / 20);
  for (const spec of SOUNDS) {
    if (spec.cues.length !== 1) continue;
    const cue = spec.cues[0]!.cue;
    const { channels } = await render(specJob({ ...spec, room: undefined, seconds: CUE_INFO[cue.name].dur + 1 }), true);
    const [first, last] = span(channels, floor);
    out.push({ name: spec.name, cue: cue.name, length: Number.isFinite(first) ? last - first : 0, dur: CUE_INFO[cue.name].dur });
  }
  return out;
}

declare global {
  interface Window {
    __renderSounds?: (only?: string[]) => Promise<RenderResult[]>;
    __voiceLengths?: () => Promise<VoiceLength[]>;
  }
}

window.__renderSounds = renderAll;
window.__voiceLengths = voiceLengths;
