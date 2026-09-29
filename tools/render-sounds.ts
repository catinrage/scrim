/**
 * Render every game sound offline to WAV files, so they can be inspected
 * without speakers:
 *
 *   bun tools/render-sounds.ts [outDir] [name…]
 *
 * Serves a small page (tools/render-sounds/) that runs the game's own audio
 * engine and recipes on an OfflineAudioContext in headless Chrome (no WebGL,
 * no game), posts each render back as a 16-bit WAV, and draws a contact sheet
 * (waveform over a log-frequency spectrogram) saved as sheet.png. Prints peak
 * and RMS levels, flags clipping, and writes summary.json. Names limit the run
 * to those sounds (see `__echo.ext.audio.list()`, plus the scenes and
 * measurements in tools/render-sounds/jobs.ts). A full run then renders every
 * one-cue sound dry and fails if any rings longer than its voice-budget
 * `dur` (the engine releases the voice's nodes then).
 *
 * Renders are reproducible: each sound draws from a Math.random seeded by its
 * name (render-sounds/page.ts), so the same code renders the same samples, and
 * a change that must not move a sound is checked by comparing the WAVs.
 */
import { chromium } from "playwright-core";
import page from "./render-sounds/index.html";

const outDir = process.argv[2] ?? "/tmp/echo-strike-sounds";
const only = process.argv.slice(3);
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

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
let failed = false;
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
} finally {
  await browser.close();
  server.stop(true);
}
if (failed) process.exitCode = 1;
