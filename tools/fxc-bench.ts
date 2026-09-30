/**
 * Time every shader program's build in Chrome on Windows (ANGLE's D3D11 backend: each program is translated to HLSL
 * and compiled by FXC on the CPU), from WSL, without touching the user's own browser.
 *
 *   bun tools/fxc-bench.ts [--only=entity:soldier,scene] [--hlsl | --translate] [--keep-cache] [--window]
 *
 * Serves the game on PORT (default 4455) with the dev-only `/__bench` route, opens
 * `?shaderbench=1` (src/client/boot/shader-bench.ts) in Windows Chrome with a throwaway profile
 * (C:\Temp\echo-fxc-bench; wiped first unless --keep-cache), headless on the discrete GPU, waits for the page to
 * report every program, then stops that Chrome (only processes started with that profile). Results: one JSON line
 * per program in out/bench/shader-bench.jsonl; --hlsl also writes ANGLE's HLSL of each shader to out/bench/hlsl/
 * (--translate: the HLSL only, no FXC: seconds).
 *
 * Environment: PORT, BENCH_TIMEOUT (s, default 1800), CHROME_EXE (the Windows chrome.exe, as a WSL path).
 */
import index from "../src/index.html";
import { BENCH_FILE, benchRoute } from "./bench-route";

const args = process.argv.slice(2);
const flag = (name: string): boolean => args.includes(`--${name}`);
const value = (name: string): string | null => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : null;
};

const CHROME = process.env.CHROME_EXE ?? "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE_WIN = "C:\\Temp\\echo-fxc-bench";
const PROFILE_WSL = "/mnt/c/Temp/echo-fxc-bench";
const port = Number(process.env.PORT ?? 4455);
const timeoutS = Number(process.env.BENCH_TIMEOUT ?? 1800);
const run = `r${Date.now()}`;

const query = new URLSearchParams({ shaderbench: "1", run });
const only = value("only");
if (only) query.set("only", only);
if (flag("translate")) query.set("hlsl", "only");
else if (flag("hlsl")) query.set("hlsl", "1");

/** Stop the Chrome processes started with the bench's profile, and no other. */
async function stopChrome(): Promise<void> {
  const ps =
    "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -like '*echo-fxc-bench*' } | " +
    "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
  await Bun.$`powershell.exe -NoProfile -Command ${ps}`.quiet().nothrow();
}

interface Line {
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
  `http://localhost:${port}/?${query}`,
];
console.log(`bench ${run}: ${only ?? "every program"}${flag("translate") ? " (translate only)" : ""}`);
const chrome = Bun.spawn([CHROME, ...chromeArgs], { stdout: "ignore", stderr: "ignore" });

const t0 = performance.now();
let printed = 0;
let finished = false;
try {
  while (!finished && performance.now() - t0 < timeoutS * 1000) {
    await Bun.sleep(500);
    const lines = await readRun();
    for (const l of lines.slice(printed)) {
      if (l.start) console.log(`renderer: ${l.renderer}`);
      else if (l.done) {
        console.log(`done: ${l.totalMs} ms over the programs`);
        finished = true;
      } else if (l.label) console.log(`${l.label.padEnd(28)} ${((l.ms ?? 0) / 1000).toFixed(2).padStart(8)} s${l.ok ? "" : `  FAILED ${l.error ?? ""}`}`);
    }
    printed = lines.length;
  }
  if (!finished) console.log(`timed out after ${timeoutS} s`);
} finally {
  await stopChrome();
  chrome.kill();
  server.stop(true);
}
