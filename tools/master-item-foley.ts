/** Master selected ElevenLabs handling takes; sources are downloaded separately using elevenlabs.json. */
import { resolve } from "node:path";

const sources = process.argv[2];
if (!sources) throw new Error("Usage: bun tools/master-item-foley.ts <source-directory> [--only=pickup|drop]");
const only = process.argv.find(a => a.startsWith("--only="))?.slice("--only=".length);
if (only && only !== "pickup" && only !== "drop") throw new Error("--only must be pickup or drop");
const root = resolve(import.meta.dir, "..");
const folder = `${root}/assets/sounds/items`;
const manifest = await Bun.file(`${folder}/elevenlabs.json`).json() as {
  clips: { id: string; sourceFile?: string; trimStart?: number }[];
  mastering?: { dropFilter?: string; dropRmsDb?: number; dropMaxSeconds?: number };
};
const RATE = 44100;
const FILTER = "highpass=f=60,lowpass=f=7500,treble=g=-4:f=3200";
const MAX_SECONDS = 0.65;
const MAX_PEAK = 10 ** (-6 / 20);

for (const clip of manifest.clips) {
  if (!clip.sourceFile) continue;
  if (only && !clip.id.endsWith(`-${only}`)) continue;
  const dropping = clip.id.endsWith("-drop");
  const filter = dropping ? manifest.mastering?.dropFilter ?? FILTER : FILTER;
  const seconds = dropping ? manifest.mastering?.dropMaxSeconds ?? MAX_SECONDS : MAX_SECONDS;
  if (!/^[a-z0-9-]+\.mp3$/.test(clip.sourceFile)) throw new Error(`Bad source filename: ${clip.id}`);
  const decode = Bun.spawn(["ffmpeg", "-v", "error", "-i", resolve(sources, clip.sourceFile), "-af", filter,
    "-ar", String(RATE), "-ac", "1", "-f", "f32le", "-"], { stdout: "pipe", stderr: "pipe" });
  const input = new Float32Array(await new Response(decode.stdout).arrayBuffer());
  if (await decode.exited) throw new Error(await new Response(decode.stderr).text());
  const start = Math.max(0, Math.round((clip.trimStart ?? 0) * RATE));
  const samples = input.slice(start, start + Math.round(seconds * RATE));
  let power = 0;
  let peak = 0;
  for (const sample of samples) { power += sample * sample; peak = Math.max(peak, Math.abs(sample)); }
  const rms = Math.sqrt(power / samples.length);
  if (!(rms > 0) || !Number.isFinite(peak)) throw new Error(`Silent or invalid source: ${clip.id}`);
  const target = 10 ** ((dropping ? manifest.mastering?.dropRmsDb ?? -23 : -25) / 20);
  const gain = Math.min(target / rms, MAX_PEAK / peak);
  const fadeIn = Math.round(0.003 * RATE);
  const fadeOut = Math.round(0.035 * RATE);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = samples[i]! * gain * Math.min(1, i / fadeIn, (samples.length - 1 - i) / fadeOut);
  }
  const encode = Bun.spawn(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", String(RATE), "-ac", "1",
    "-i", "-", "-c:a", "libmp3lame", "-b:a", "128k", `${folder}/${clip.id}.mp3`],
  { stdin: "pipe", stdout: "ignore", stderr: "pipe" });
  encode.stdin.write(new Uint8Array(samples.buffer));
  encode.stdin.end();
  if (await encode.exited) throw new Error(await new Response(encode.stderr).text());
  console.log(`${clip.id}: ${(samples.length / RATE).toFixed(3)} s, gain ${(20 * Math.log10(gain)).toFixed(1)} dB`);
}
