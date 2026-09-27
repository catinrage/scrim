/**
 * Browser side of tools/render-sounds.ts: render every catalogued sound (and
 * a few scenes: flashbang ringing, the three ambiences, a 3v3 firefight)
 * through the game's own audio engine on an OfflineAudioContext, post each as
 * a WAV to the tool's server, and draw a contact sheet.
 */
import { Ambience } from "../../src/audio/ambience";
import { ambienceMix, emptyMix } from "../../src/audio/ambience-mix";
import { SOUNDS, syntheticRoom, type SoundSpec } from "../../src/audio/catalog";
import { CUE_INFO, makeCue, type Cue, type CueName } from "../../src/audio/cues";
import type { RoomEcho } from "../../src/audio/echoes";
import { AudioCore } from "../../src/audio/engine";
import { playCue } from "../../src/audio/recipes";
import { emptyPlacement, place, placeDirect } from "../../src/audio/spatial";
import { Ringing } from "../../src/audio/synth-grenades";
import { encodeWav, levels, type Levels } from "../../src/audio/wav";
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
/** Metres the screen shows across (15-tile view at 16:9). */
const VIEW_WIDTH = 26.7;

/** Run `fn` at `t` seconds into the sound; it gets the context time to schedule at. */
type At = (t: number, fn: (now: number) => void) => void;

interface Job {
  name: string;
  seconds: number;
  schedule(core: AudioCore, at: At): void;
}

export interface RenderResult extends Levels {
  name: string;
  seconds: number;
  admitted: number;
  stolen: number;
  dropped: number;
}

/** Place a cue heard at the origin and play it. */
function play(core: AudioCore, cue: Cue, room: RoomEcho | null, blocked = false): void {
  const p = emptyPlacement();
  if (!cue.positional) placeDirect(p, 0, cue.pan);
  else if (!place(p, cue.x, cue.y, 0, 0, VIEW_WIDTH, CUE_INFO[cue.name].reach, blocked)) return;
  playCue(core, cue, p, cue.echo ? room : null);
}

function specJob(spec: SoundSpec): Job {
  return {
    name: spec.name,
    seconds: spec.seconds,
    schedule(core, at) {
      const room = spec.room ? syntheticRoom(spec.room) : null;
      const d = spec.distance ?? 3;
      const x = d * 0.5;
      const y = -d * 0.866;
      for (const { at: t, cue } of spec.cues) at(t, () => play(core, makeCue(cue.name, x, y, { ...cue, x, y }), room, spec.blocked));
    },
  };
}

const shotCue = (name: CueName, x: number, y: number, fields: Partial<Cue>): Cue => makeCue(name, x, y, fields);

/** Flashbang at 6 m, then the ringing and muffle following the sim's blindness curve (hold 1.8 s, fade 0.45/s), with shots through it. */
const BLIND: Job = {
  name: "flashbang-blind",
  seconds: 6,
  schedule(core, at) {
    const ringing = new Ringing(core);
    at(0, (now) => {
      play(core, shotCue("flashbang", 3, -5, { weapon: "flash", echo: true }), syntheticRoom("yard"));
      ringing.start(1, now);
      core.setMuffle(1, now, 0.01);
    });
    for (let t = 0.1; t < 6; t += 0.1) {
      const blind = t < 1.8 ? 1 : Math.max(0, 1 - 0.45 * (t - 1.8));
      at(t, (now) => {
        ringing.follow(blind, now);
        core.setMuffle(Math.min(1, blind * 1.15), now);
      });
    }
    for (const t of [1.0, 3.2, 5.0]) at(t, () => play(core, shotCue("shot", -6, -8, { weapon: "carbine", echo: true }), syntheticRoom("yard")));
  },
};

function ambienceJob(name: string, hours: number, sheltered: boolean, hum: number, seconds: number): Job {
  return {
    name,
    seconds,
    schedule(core, at) {
      const amb = new Ambience(core);
      const mix = ambienceMix(hours, sheltered, hum, emptyMix());
      at(0, (now) => amb.start(now));
      for (let t = 0; t < seconds; t += 0.1) at(t, (now) => amb.update(mix, now));
    },
  };
}

/** Six shooters round the listener for 4 s: the voice budget's stress test (and a clipping check). */
const FIREFIGHT: Job = {
  name: "firefight",
  seconds: 5,
  schedule(core, at) {
    const room = syntheticRoom("yard");
    const shooters: [number, number, "carbine" | "scattergun" | "longshot" | "sidearm"][] = [
      [-8, 3, "carbine"],
      [-14, -6, "scattergun"],
      [-20, 2, "longshot"],
      [12, 4, "carbine"],
      [18, -3, "sidearm"],
      [25, 8, "carbine"],
    ];
    const gap = { carbine: 0.1, scattergun: 0.86, longshot: 1.5, sidearm: 0.2 };
    for (const [x, y, weapon] of shooters) {
      let t = Math.random() * 0.3;
      let burst = 0;
      while (t < 4) {
        const shotAt = t;
        at(shotAt, () => {
          play(core, shotCue("shot", x, y, { weapon, echo: true, source: 1 }), room);
          play(core, shotCue("casing", x + 0.5, y + 0.8, { weapon, surface: "stone", delay: 0.3 }), null);
          const pellets = weapon === "scattergun" ? 12 : 1;
          for (let k = 0; k < pellets; k++) {
            const ix = (Math.random() - 0.5) * 30;
            const iy = (Math.random() - 0.5) * 20;
            play(core, shotCue("impact", ix, iy, { weapon, surface: Math.random() < 0.5 ? "stone" : "sand", variant: "wall", gain: pellets > 1 ? 0.6 : 1 }), null);
          }
          if (Math.random() < 0.1) play(core, shotCue("whizz", 0, 0, { positional: false, pan: Math.random() - 0.5 }), null);
        });
        burst++;
        t += gap[weapon];
        if (weapon === "carbine" && burst % 5 === 0) t += 0.4;
      }
    }
  },
};

const JOBS: readonly Job[] = [
  ...SOUNDS.map(specJob),
  BLIND,
  ambienceJob("ambience-day", 12, false, 0, 8),
  ambienceJob("ambience-night", 0, false, 0, 6),
  ambienceJob("ambience-arcade", 18, true, 1, 6),
  FIREFIGHT,
];

/** Render a job; returns its channels with the pre-roll trimmed off. */
async function render(job: Job): Promise<{ channels: Float32Array[]; core: AudioCore }> {
  const lead = Math.round((PRE_ROLL * SR) / QUANTUM) * QUANTUM;
  const total = lead + Math.ceil(job.seconds * SR);
  const ctx = new OfflineAudioContext(2, total, SR);
  const core = new AudioCore();
  core.useContext(ctx);
  core.setVolumes({ master: 1, sfx: 1, ambience: 1 });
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

declare global {
  interface Window {
    __renderSounds?: (only?: string[]) => Promise<RenderResult[]>;
  }
}

window.__renderSounds = renderAll;
