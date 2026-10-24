/**
 * Bake the bundled announcer's tactical radio sound: `bun tools/master-announcer.ts [clip ids]` (requires FFmpeg).
 * Reads clean voices from radio.json's git revision (or a clip's `clean` file), so rerunning never filters an already mastered clip.
 * The only background effect is mixed into the infected clip. Nothing here runs in the game.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { encodeWav } from "../src/audio/wav";

const ROOT = resolve(import.meta.dir, "..");
const DIR = "assets/sounds/announcer";
const folder = join(ROOT, DIR);
const recipe = await Bun.file(join(folder, "radio.json")).json() as {
  sourceRef: string;
  voiceFilter: string;
  background: { file: string; target: string };
  master: { integratedLoudness: number; truePeak: number; sampleRate: number; bitrate: string };
};
const SR = recipe.master.sampleRate;
const LEAD = 0.08;
const TAIL = 0.14;
const voices = [
  ...(await Bun.file(join(ROOT, "examples/doghouse/announcer.json")).json()).clips,
  ...(await Bun.file(join(folder, "scenarios.json")).json()).clips,
] as { file: string; clean?: string }[];
/** Named clips only (`bun tools/master-announcer.ts thieves-win guards-win`); none named: every clip. */
const only = Bun.argv.slice(2);

async function run(args: string[]): Promise<Uint8Array<ArrayBuffer>> {
  const p = Bun.spawn(args, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).arrayBuffer(), new Response(p.stderr).text()]);
  if (await p.exited) throw new Error(`${args[0]}: ${err}`);
  return new Uint8Array(out);
}

/** Measuring first gives even these one-second clips the intended loudness, without a loud initial transient. */
async function master(input: string, output: string): Promise<void> {
  const m = recipe.master;
  const target = `loudnorm=I=${m.integratedLoudness}:TP=${m.truePeak}:LRA=7`;
  const probe = Bun.spawn(["ffmpeg", "-hide_banner", "-nostats", "-i", input, "-af", `${target}:print_format=json`, "-f", "null", "-"], { stdout: "ignore", stderr: "pipe" });
  const report = await new Response(probe.stderr).text();
  if (await probe.exited) throw new Error(report);
  const levels = JSON.parse(report.slice(report.lastIndexOf("{"))) as Record<string, string>;
  if (!["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"].every((key) => Number.isFinite(Number(levels[key])))) throw new Error("invalid loudness measurement");
  const measured = `:measured_I=${levels.input_i}:measured_TP=${levels.input_tp}:measured_LRA=${levels.input_lra}:measured_thresh=${levels.input_thresh}:offset=${levels.target_offset}:linear=true`;
  await run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", input, "-af", target + measured, "-map_metadata", "-1", "-ar", String(SR), "-ac", "1", "-b:a", m.bitrate, output]);
}

/** A faint carrier, with a short mechanical key-click and squelch as the voice comes on and goes off. */
function carrier(seconds: number, speechEnd: number): Float32Array {
  const samples = new Float32Array(Math.ceil(seconds * SR));
  let seed = 4478;
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    const t = i / SR;
    const closing = t - speechEnd;
    const open = t < 0.06 ? Math.exp(-t / 0.014) : 0;
    const shut = closing >= 0 && closing < 0.1 ? Math.exp(-closing / 0.022) : 0;
    const envelope = Math.min(1, t / 0.002, (seconds - t) / 0.012);
    // Differencing makes the noise bright without putting low rumble underneath a short spoken line.
    const hiss = (white - previous) * (0.0018 + open * 0.045 + shut * 0.035);
    const click = Math.sin(2 * Math.PI * 1450 * t) * open * 0.016;
    samples[i] = (hiss + click) * envelope;
    previous = white;
  }
  return samples;
}

const scratch = await mkdtemp(join(tmpdir(), "scrim-radio-master-"));
try {
  for (const { file, clean: kept } of voices) {
    if (only.length && !only.includes(file.replace(/\.mp3$/, ""))) continue;
    if (!/^[a-z-]+\.mp3$/.test(file)) throw new Error(`invalid announcer file: ${file}`);
    if (kept !== undefined && !/^source\/clean\/[a-z-]+\.mp3$/.test(kept)) throw new Error(`invalid clean voice: ${kept}`);
    const clean = join(scratch, `clean-${file}`);
    // A clip recorded after the radio treatment keeps its clean voice in source/clean/ (`clean`); the rest are in git.
    await Bun.write(clean, kept ? Bun.file(join(folder, kept)) : await run(["git", "show", `${recipe.sourceRef}:${DIR}/${file}`]));
    const info = JSON.parse(new TextDecoder().decode(await run([
      "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", clean,
    ])));
    const duration = Number(info.format.duration);
    if (!Number.isFinite(duration) || duration <= 0 || duration > 10) throw new Error(`${file}: invalid duration`);
    const speechEnd = duration + LEAD;
    const infected = file === recipe.background.target;
    const total = speechEnd + (infected ? 0.58 : TAIL);
    const bed = join(scratch, "carrier.wav");
    await Bun.write(bed, encodeWav([carrier(total, speechEnd)], SR));
    const args = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", clean, "-i", bed];
    const graph = [
      `[0:a]${recipe.voiceFilter},adelay=80:all=1,apad=whole_dur=${total}[voice]`,
      `[1:a]highpass=f=600,lowpass=f=4200[carrier]`,
    ];
    let mix = "[voice][carrier]amix=inputs=2:normalize=0";
    if (infected) {
      args.push("-i", join(folder, recipe.background.file));
      graph.push(
        "[voice]asplit=2[spoken][key]",
        `[2:a]aformat=channel_layouts=mono,highpass=f=160,lowpass=f=4200,loudnorm=I=-22:TP=-7:LRA=5,volume=0.55,atrim=duration=${total},afade=t=in:d=0.12,afade=t=out:st=${total - 0.5}:d=0.5,apad=whole_dur=${total}[scream]`,
        "[scream][key]sidechaincompress=threshold=0.08:ratio=3:attack=8:release=160[behind]",
      );
      mix = "[spoken][carrier][behind]amix=inputs=3:normalize=0";
    }
    graph.push(`${mix},atrim=duration=${total}[out]`);
    const mixed = join(scratch, "mixed.wav");
    args.push("-filter_complex", graph.join(";"), "-map", "[out]", "-ar", String(SR), "-ac", "1", "-c:a", "pcm_f32le", mixed);
    await run(args);
    await master(mixed, join(folder, file));
    console.log(`${file}: radio${infected ? " + zombie scream" : ""}, ${total.toFixed(2)} s`);
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
