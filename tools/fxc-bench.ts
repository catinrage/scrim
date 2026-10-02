/**
 * Time every shader program's build in Chrome on Windows (ANGLE's D3D11 backend: each program is translated to HLSL
 * and compiled by FXC on the CPU), from WSL, without touching the user's own browser.
 *
 *   bun tools/fxc-bench.ts [--only=entity:soldier,scene] [--hlsl | --translate] [--keep-cache] [--window]
 *   bun tools/fxc-bench.ts --load [--all] [--reload] [--shot] [--keep-cache] [--query=map=dust-yard]
 *
 * Serves the game on PORT (default 4455) with the dev-only `/__bench` route, opens
 * `?shaderbench=1` (src/client/boot/shader-bench.ts) in Windows Chrome with a throwaway profile
 * (C:\Temp\echo-fxc-bench; wiped first unless --keep-cache), headless on the discrete GPU, waits for the page to
 * report every program, then stops that Chrome (only processes started with that profile). Results: one JSON line
 * per program in out/bench/shader-bench.jsonl; --hlsl also writes ANGLE's HLSL of each shader to out/bench/hlsl/
 * (--translate: the HLSL only, no FXC: seconds).
 *
 * --load: a real page load instead (`?boot=1&bootpost=…`: the game, the loader's own concurrency) — the time to the
 * first frame and its slowest programs, and with --all the time until every program is built (the background's
 * too). --reload: then the page reloads itself once in the same browser and reports again (Chrome's shader cache as
 * the first load left it: a reload's load); or run it twice with --keep-cache for a browser started again. --shot:
 * also the picture 90 frames after the page plays, written to out/bench/boot-shot-<run>.png (what Windows Chrome
 * draws: ANGLE on Direct3D 11). A load fails (exit code 1) when a shader program failed to build or to draw, a GL
 * error was raised, or the page stopped on its error screen (the boot report's problems: defect K4), and when it
 * times out; each stage also says how many programs drew once as they were built (`--query=glprobe=0` switches that
 * off) and how many were built after the first frame (none where everything is built behind the loading bar).
 *
 * Environment: PORT, BENCH_TIMEOUT (s, default 1800), CHROME_EXE (the Windows chrome.exe, as a WSL path), CHROME_FLAGS
 * (more switches for that Chrome, e.g. --gpu-program-cache-size-kb=65536), BENCH_PROFILE (the throwaway profile's
 * folder under C:\Temp, default echo-fxc-bench). A bench stops every Chrome started with its profile, as it starts
 * and as it ends: two at once need a profile each (and a PORT each), neither's name a part of the other's — with the
 * same one, each kills the other's page, which then waits for its timeout.
 */
import index from "../src/index.html";
import { bootProblems, type BootReport } from "../src/client/boot/timeline";
import { BENCH_FILE, benchRoute } from "./bench-route";

const args = process.argv.slice(2);
const flag = (name: string): boolean => args.includes(`--${name}`);
const value = (name: string): string | null => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : null;
};

const CHROME = process.env.CHROME_EXE ?? "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE = process.env.BENCH_PROFILE ?? "echo-fxc-bench";
if (!/^[\w.-]+$/.test(PROFILE)) throw new Error(`BENCH_PROFILE "${PROFILE}": a folder's name (letters, digits, . _ -)`);
const PROFILE_WIN = `C:\\Temp\\${PROFILE}`;
const PROFILE_WSL = `/mnt/c/Temp/${PROFILE}`;
const port = Number(process.env.PORT ?? 4455);
const timeoutS = Number(process.env.BENCH_TIMEOUT ?? 1800);
const run = `r${Date.now()}`;

const load = flag("load");
// (`menu=0`: the load measured is a match's, as ever — a page without game options opens on the main menu.)
const query = load ? new URLSearchParams({ boot: "1", bootpost: run, menu: "0" }) : new URLSearchParams({ shaderbench: "1", run });
if (load && flag("reload")) query.set("bootreload", flag("all") ? "all" : "first-frame");
if (load && flag("shot")) query.set("bootshot", "90");
/** The stage that ends a load: the first frame or every program, the reload's when it reloads. */
const lastStage = `${flag("reload") ? "reload " : ""}${flag("all") ? "all" : "first-frame"}`;
let shotDone = !flag("shot");

/** The picture the page posted (RGBA, bottom row first, base64) as a PNG. */
async function writeShot(line: { width?: number; height?: number }): Promise<string> {
  const { deflateSync } = await import("node:zlib");
  const w = line.width ?? 0;
  const h = line.height ?? 0;
  const b64 = await Bun.file(`${BENCH_FILE.replace(/[^/]*$/, "")}hlsl/boot-shot-${run}.rgba.b64`).text();
  const px = Buffer.from(b64, "base64");
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4;
    for (let x = 0; x < w; x++) px.copy(raw, y * (w * 3 + 1) + 1 + x * 3, src + x * 4, src + x * 4 + 3);
  }
  const table = new Uint32Array(256).map((_, k) => {
    let c = k;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Uint8Array): number => {
    let c = 0xffffffff;
    for (const v of buf) c = table[(c ^ v) & 255]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const td = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    td.copy(out, 4);
    out.writeUInt32BE(crc(td), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  const path = `${BENCH_FILE.replace(/[^/]*$/, "")}boot-shot-${run}.png`;
  await Bun.write(path, png);
  return path;
}
const only = value("only");
if (only) query.set("only", only);
if (flag("translate")) query.set("hlsl", "only");
else if (flag("hlsl")) query.set("hlsl", "1");
for (const [k, v] of new URLSearchParams(value("query") ?? "")) query.set(k, v);

/** Stop the Chrome processes started with the bench's profile, and no other. */
async function stopChrome(): Promise<void> {
  const ps =
    `Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*\\Temp\\${PROFILE}*' } | ` +
    "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
  await Bun.$`powershell.exe -NoProfile -Command ${ps}`.quiet().nothrow();
}

interface ProgramRow {
  label: string;
  ms: number;
  firstFrame: boolean;
}

interface Line {
  stage?: string;
  width?: number;
  height?: number;
  report?: Pick<BootReport, "firstFrameMs" | "failures" | "glErrors" | "fatal" | "gl"> & {
    programs: { ready: number; total: number; firstFrame: number; allDoneMs: number | null; slowest: ProgramRow[]; failed?: number; probed?: number; probeMs?: number; afterFirstFrame?: number };
  };
  run?: string;
  label?: string;
  ms?: number;
  ok?: boolean;
  done?: boolean;
  start?: boolean;
  renderer?: string;
  totalMs?: number;
  error?: string;
}

async function readRun(): Promise<Line[]> {
  const file = Bun.file(BENCH_FILE);
  if (!(await file.exists())) return [];
  const lines: Line[] = [];
  for (const l of (await file.text()).split("\n")) {
    if (!l.trim()) continue;
    try {
      const j = JSON.parse(l) as Line;
      if (j.run === run) lines.push(j);
    } catch {
      // A half-written line: read again next time.
    }
  }
  return lines;
}

const server = Bun.serve({
  port,
  hostname: "0.0.0.0",
  routes: { "/": index, "/__bench": { POST: benchRoute } },
  development: { hmr: false, console: false },
});
await stopChrome();
if (!flag("keep-cache")) await Bun.$`rm -rf ${PROFILE_WSL}`.quiet().nothrow();

const chromeArgs = [
  `--user-data-dir=${PROFILE_WIN}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--use-angle=d3d11",
  "--enable-gpu",
  "--ignore-gpu-blocklist",
  "--force_high_performance_gpu",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  ...(flag("window") ? ["--window-size=640,400", "--window-position=0,0"] : ["--headless=new"]),
  ...(flag("keep-cache") ? [] : ["--disable-gpu-shader-disk-cache"]),
  ...(process.env.CHROME_FLAGS ?? "").split(" ").filter(Boolean),
  `http://localhost:${port}/?${query}`,
];
console.log(load ? `load ${run}: ?${query}${flag("keep-cache") ? " (the profile's shader cache kept)" : " (cold)"}` : `bench ${run}: ${only ?? "every program"}${flag("translate") ? " (translate only)" : ""}`);
const chrome = Bun.spawn([CHROME, ...chromeArgs], { stdout: "ignore", stderr: "ignore" });

const t0 = performance.now();
let printed = 0;
let finished = false;
/** Failed programs, GL errors, a page that stopped (the boot report's problems), a timeout: the run fails. */
let problems = 0;
/** The bench's programs that did not build. */
let benchFailed = 0;
try {
  while (!finished && performance.now() - t0 < timeoutS * 1000) {
    await Bun.sleep(500);
    const lines = await readRun();
    for (const l of lines.slice(printed)) {
      if (l.stage && l.report) {
        const p = l.report.programs;
        const s = (ms: number | null) => (ms === null ? "…" : `${(ms / 1000).toFixed(1)} s`);
        console.log(`${l.stage}: first frame at ${s(l.report.firstFrameMs)} (${p.firstFrame} programs); ${p.ready}/${p.total} built; all at ${s(p.allDoneMs)}`);
        console.log(`  renderer: ${l.report.gl?.renderer ?? "?"}, parallel compile ${l.report.gl?.parallelCompile ? "on" : "off"}`);
        console.log(`  first draws: ${p.probed ?? 0} programs drew once as they were built (${s(p.probeMs ?? null)} in all), ${p.failed ?? 0} failed; built after the first frame: ${p.afterFirstFrame ?? "?"}`);
        for (const q of p.slowest.slice(0, 12)) console.log(`  ${q.label.padEnd(30)} ${(q.ms / 1000).toFixed(2).padStart(8)} s${q.firstFrame ? "  first frame" : ""}`);
        const wrong = bootProblems(l.report);
        for (const line of wrong) console.log(`  PROBLEM: ${line}`);
        // (Each stage's report repeats the ones before it: the last one's count stands.)
        problems = wrong.length;
        // A page that stopped on its error screen never reaches the stage waited for.
        if (l.stage === lastStage || l.stage.endsWith("fatal")) finished = shotDone || l.stage.endsWith("fatal");
      } else if (l.stage === "shot") {
        console.log(`shot: ${await writeShot(l as { width?: number; height?: number })}`);
        shotDone = true;
        finished ||= lines.some((x) => x.stage === lastStage);
      } else if (l.start) console.log(`renderer: ${l.renderer}`);
      else if (l.done) {
        console.log(`done: ${l.totalMs} ms over the programs`);
        finished = true;
      } else if (l.label) {
        console.log(`${l.label.padEnd(28)} ${((l.ms ?? 0) / 1000).toFixed(2).padStart(8)} s${l.ok ? "" : `  FAILED ${l.error ?? ""}`}`);
        if (!l.ok) benchFailed++;
      }
    }
    printed = lines.length;
  }
  if (!finished) {
    console.log(`timed out after ${timeoutS} s`);
    problems++;
  }
} finally {
  await stopChrome();
  chrome.kill();
  server.stop(true);
}
if (problems + benchFailed > 0) {
  console.log(`${problems + benchFailed} problem(s): failed programs, GL errors, a page that stopped, or a timeout`);
  process.exitCode = 1;
}
