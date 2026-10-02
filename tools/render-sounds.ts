/**
 * Render every game sound offline to WAV files, so they can be inspected
 * without speakers:
 *
 *   bun tools/render-sounds.ts [outDir] [name…]
 *   bun tools/render-sounds.ts [outDir] --guard [name…]
 *
 * Serves a small page (tools/render-sounds/) that runs the game's own audio
 * engine and recipes on an OfflineAudioContext in headless Chrome (no WebGL,
 * no game), posts each render back as a 16-bit WAV, and draws a contact sheet
 * (waveform over a log-frequency spectrogram) saved as sheet.png. Prints peak
 * and RMS levels, flags clipping, and writes summary.json. Names limit the run
 * to those sounds (see `__scrim.ext.audio.list()`, plus the scenes and
 * measurements in tools/render-sounds/jobs.ts). A full run then renders every
 * one-cue sound dry and fails if any rings longer than its voice-budget
 * `dur` (the engine releases the voice's nodes then).
 *
 * Renders draw the same randomness: each sound draws from a Math.random seeded
 * by its name (render-sounds/page.ts). The browser's own rendering is not the
 * same every time, though (Chrome 145, measured 2026-10-02 on main: the WAVs
 * of `he`, `shot-carbine` and `toll` differ between two runs, by up to 5e-5 a
 * sample; those of the beds and the steps not at all). A change that must not
 * move a sound is checked by comparing the WAVs of sounds that render the
 * same twice.
 *
 * `--guard`: instead, the proof that the guard on the master chain (src/audio/guard.ts) changes nothing while all is
 * well — a few scenes (or the named ones) rendered through an engine with the guard's taps and through one without,
 * compared sample for sample, bit for bit; it fails on any that differs. Each is rendered twice with the guard as a
 * control: where this browser does not render a scene the same twice — most scenes with voices: the WAVs of `he`
 * differ between two runs of this tool, guard or no guard — the comparison proves nothing, and the line says so. It
 * prints each scene's highest level as the master chain was handed it, too: what the guard's runaway level stands
 * clear of.
 */
import { chromium, type Page } from "playwright-core";
import page from "./render-sounds/index.html";

const outDir = process.argv[2] ?? "/tmp/scrim-sounds";
const guard = process.argv.includes("--guard");
const only = process.argv.slice(3).filter((a) => a !== "--guard");
await Bun.$`mkdir -p ${outDir}`;

const server = Bun.serve({
  port: 0,
  routes: {
    "/": page,
    "/favicon.ico": new Response(null, { status: 204 }),
    "/wav/:name": {
      POST: async (req) => {
        const name = decodeURIComponent(req.params.name).replace(/[^a-z0-9-]/gi, "_");
        await Bun.write(`${outDir}/${name}.wav`, await req.arrayBuffer());
        return new Response("ok");
      },
    },
  },
  development: { hmr: false, console: false },
});

interface VoiceLength {
  name: string;
  cue: string;
  length: number;
  dur: number;
}

interface Result {
  name: string;
  seconds: number;
  peak: number;
  rms: number;
  clipped: number;
  length: number;
  admitted: number;
  stolen: number;
  dropped: number;
}

let failed = false;

/** What the page's check found of one scene (render-sounds/page.ts `GuardCheck`). */
interface GuardCheck {
  name: string;
  seconds: number;
  samples: number;
  differing: number;
  difference: number;
  control: number;
  controlDifference: number;
  peak: number;
  handed: number;
}

/**
 * The guard's check (`--guard`): each scene with the guard's taps and without, sample for sample. A scene the browser
 * renders differently each time (its control differs) proves nothing, and is said so; the check fails when a scene
 * that renders the same every time differs with the taps, and when no scene renders the same every time.
 */
async function checkGuard(tab: Page): Promise<void> {
  const checks = (await tab.evaluate(`window.__guardCheck(${JSON.stringify(only)})`)) as GuardCheck[];
  console.log(`${"scene".padEnd(20)} ${"secs".padStart(5)} ${"samples".padStart(9)} ${"differ".padStart(8)} ${"control".padStart(8)} ${"peak out".padStart(9)} ${"handed".padStart(7)}`);
  let proven = 0;
  for (const c of checks) {
    const note = c.control > 0 ? `  not the same twice with the guard either (by up to ${c.controlDifference.toExponential(1)}; with and without: ${c.difference.toExponential(1)})` : c.differing > 0 ? "  CHANGED BY THE GUARD" : "";
    console.log(`${c.name.padEnd(20)} ${c.seconds.toFixed(1).padStart(5)} ${String(c.samples).padStart(9)} ${String(c.differing).padStart(8)} ${String(c.control).padStart(8)} ${c.peak.toFixed(3).padStart(9)} ${c.handed.toFixed(3).padStart(7)}${note}`);
    if (c.control === 0 && c.differing === 0 && c.peak >= 0.001) proven++;
    if ((c.control === 0 && c.differing > 0) || c.peak < 0.001) failed = true;
  }
  if (proven === 0) failed = true;
  console.log(failed ? "\nFAILED: the guard's taps changed a render (or a scene was silent, or none renders the same twice)" : `\nok: ${proven} of ${checks.length} scenes render the same every time, and the same with the guard's taps and without, sample for sample`);
}

/** Every sound (or the named ones) to a WAV, the contact sheet, and on a full run the voices' lengths. */
async function renderAll(tab: Page): Promise<void> {
  const t0 = performance.now();
  const results = (await tab.evaluate(`window.__renderSounds(${JSON.stringify(only)})`)) as Result[];
  const db = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
  console.log(`${"sound".padEnd(24)} ${"secs".padStart(5)} ${"peak dB".padStart(8)} ${"rms dB".padStart(7)} ${"tail s".padStart(7)}  voices (kept/stolen/dropped)`);
  for (const r of results) {
    const flag = r.clipped > 0 ? "  CLIPPED" : r.peak < 0.01 ? "  SILENT?" : "";
    console.log(
      `${r.name.padEnd(24)} ${r.seconds.toFixed(1).padStart(5)} ${db(r.peak).toFixed(1).padStart(8)} ${db(r.rms).toFixed(1).padStart(7)} ${r.length.toFixed(2).padStart(7)}  ${r.admitted}/${r.stolen}/${r.dropped}${flag}`,
    );
    if (r.clipped > 0 || r.peak < 0.001) failed = true;
  }
  let lengths: VoiceLength[] = [];
  if (only.length === 0) {
    lengths = (await tab.evaluate("window.__voiceLengths()")) as VoiceLength[];
    const over = lengths.filter((l) => l.length > l.dur + 0.01);
    for (const l of over) console.log(`VOICE TOO SHORT: ${l.name} rings ${l.length.toFixed(2)} s, its ${l.cue} voice claims ${l.dur} s`);
    if (over.length > 0) failed = true;
    else console.log(`\nvoice lengths: all ${lengths.length} one-cue sounds fall silent within their budget dur`);
  }
  await Bun.write(`${outDir}/summary.json`, JSON.stringify({ results, lengths }, null, 2));
  await tab.screenshot({ path: `${outDir}/sheet.png`, fullPage: true });
  console.log(`\n${results.length} sounds rendered in ${((performance.now() - t0) / 1000).toFixed(1)}s → ${outDir} (WAVs, sheet.png, summary.json)`);
}

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const tab = await browser.newPage({ viewport: { width: 1540, height: 900 } });
  tab.on("console", (m) => {
    if (m.type() === "error") failed = true;
    if (m.type() === "error" || m.type() === "warning") console.log(`[browser ${m.type()}] ${m.text()}`);
  });
  tab.on("pageerror", (e) => {
    failed = true;
    console.log(`[pageerror] ${e.message}`);
  });
  await tab.goto(server.url.href);
  await tab.waitForFunction("typeof window.__renderSounds === 'function'", null, { timeout: 30_000 });
  if (guard) await checkGuard(tab);
  else await renderAll(tab);
} finally {
  await browser.close();
  server.stop(true);
}
if (failed) process.exitCode = 1;
