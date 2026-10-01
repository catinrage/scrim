/**
 * The shader bench (dev only, `?shaderbench=1`): every program the renderer registers, compiled one at a time on a
 * page that runs nothing else, each timed from the moment its sources go to the driver until the driver says it is
 * built (KHR_parallel_shader_compile's COMPLETION_STATUS, polled; without the extension the link blocks and is
 * timed as it is). Each result is POSTed to the dev server's `/__bench` route (index.ts), which appends it to a
 * file, so a browser driven from outside (tools/fxc-bench.ts: Chrome on Windows, ANGLE's D3D11 backend, FXC) reports
 * without anyone reading its console.
 *
 * Query options:
 *  - `only=a,b` — only the programs with these labels (`entity:soldier`, `scene:clear` …);
 *  - `hlsl=1` — send each shader's translated source too (WEBGL_debug_shaders: ANGLE's HLSL on D3D);
 *  - `hlsl=only` — translate only (compile, never link: no FXC), for reading the HLSL fast;
 *  - `run=<id>` — a tag the results carry (the driver script's).
 */

export interface BenchProgram {
  readonly label: string;
  readonly vs: string;
  readonly fs: string;
}

export interface BenchOptions {
  readonly only: readonly string[] | null;
  readonly hlsl: boolean;
  readonly translateOnly: boolean;
  readonly run: string;
}

export interface BenchResult {
  readonly run: string;
  readonly label: string;
  readonly ms: number;
  readonly ok: boolean;
  readonly vsChars: number;
  readonly fsChars: number;
  readonly error?: string;
}

/** How often the driver is asked whether a program is built (ms). */
const POLL_MS = 5;

/** The bench's options from the page URL (null: not a bench page). */
export function benchOptions(params: URLSearchParams): BenchOptions | null {
  if (params.get("shaderbench") !== "1") return null;
  const only = params.get("only");
  const hlsl = params.get("hlsl");
  return {
    only: only ? only.split(",").map((s) => s.trim()).filter(Boolean) : null,
    hlsl: hlsl === "1" || hlsl === "only",
    translateOnly: hlsl === "only",
    run: params.get("run") ?? String(Date.now()),
  };
}

/** The programs to bench, in registration order (all, or the `only` ones). */
export function pickPrograms(all: readonly BenchProgram[], only: readonly string[] | null): BenchProgram[] {
  if (!only) return [...all];
  return all.filter((p) => only.includes(p.label));
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function post(body: unknown): Promise<void> {
  try {
    await fetch("/__bench", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    // No dev server route (a production build): the page still shows the result.
  }
}

/** A file name for a program's label (`entity:soldier:clear` → `entity-soldier-clear`). */
export function benchFileName(label: string): string {
  return label.replace(/[^a-zA-Z0-9_-]+/g, "-");
}

interface Built {
  readonly program: WebGLProgram;
  readonly vs: WebGLShader;
  readonly fs: WebGLShader;
}

function submit(gl: WebGL2RenderingContext, p: BenchProgram, link: boolean): Built {
  const program = gl.createProgram();
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  if (!program || !vs || !fs) throw new Error(`${p.label}: could not create the program`);
  gl.shaderSource(vs, p.vs);
  gl.shaderSource(fs, p.fs);
  gl.compileShader(vs);
  gl.compileShader(fs);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  if (link) gl.linkProgram(program);
  return { program, vs, fs };
}

function release(gl: WebGL2RenderingContext, b: Built): void {
  gl.deleteShader(b.vs);
  gl.deleteShader(b.fs);
  gl.deleteProgram(b.program);
}

/** Compile, link and time one program (ms from submission to built). */
async function benchOne(gl: WebGL2RenderingContext, parallel: KHR_parallel_shader_compile | null, p: BenchProgram, options: BenchOptions): Promise<BenchResult> {
  const t0 = performance.now();
  const built = submit(gl, p, !options.translateOnly);
  if (!options.translateOnly && parallel) {
    while (gl.getProgramParameter(built.program, parallel.COMPLETION_STATUS_KHR) !== true) await sleep(POLL_MS);
  }
  const ok = options.translateOnly
    ? gl.getShaderParameter(built.vs, gl.COMPILE_STATUS) === true && gl.getShaderParameter(built.fs, gl.COMPILE_STATUS) === true
    : gl.getProgramParameter(built.program, gl.LINK_STATUS) === true;
  const ms = performance.now() - t0;
  const result: BenchResult = {
    run: options.run,
    label: p.label,
    ms: Math.round(ms * 10) / 10,
    ok,
    vsChars: p.vs.length,
    fsChars: p.fs.length,
    ...(ok ? {} : { error: `${gl.getShaderInfoLog(built.fs) ?? ""}\n${gl.getProgramInfoLog(built.program) ?? ""}`.slice(0, 4000) }),
  };
  const files: Record<string, string> = {};
  if (options.hlsl) {
    const debug = gl.getExtension("WEBGL_debug_shaders");
    if (debug) {
      const name = benchFileName(p.label);
      files[`${name}.vs.hlsl`] = debug.getTranslatedShaderSource(built.vs);
      files[`${name}.fs.hlsl`] = debug.getTranslatedShaderSource(built.fs);
    }
  }
  release(gl, built);
  await post({ ...result, files });
  return result;
}

/**
 * Bench `programs` one at a time on `gl`; `onProgress` hears each result. Posts a first line (the GPU and driver) and
 * a last one (`done`, the total).
 */
export async function runShaderBench(
  gl: WebGL2RenderingContext,
  programs: readonly BenchProgram[],
  options: BenchOptions,
  renderer: string,
  onProgress: (done: number, total: number, last: BenchResult | null) => void,
): Promise<BenchResult[]> {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  await post({ run: options.run, start: true, renderer, parallel: parallel !== null, programs: programs.length, hardwareConcurrency: navigator.hardwareConcurrency });
  const results: BenchResult[] = [];
  onProgress(0, programs.length, null);
  for (const p of programs) {
    const r = await benchOne(gl, parallel, p, options);
    results.push(r);
    onProgress(results.length, programs.length, r);
  }
  const total = results.reduce((n, r) => n + r.ms, 0);
  await post({ run: options.run, done: true, totalMs: Math.round(total), programs: results.length });
  return results;
}

/**
 * `?bootpost=<run>` (dev): the boot report (client/boot/timeline.ts) POSTed to `/__bench` once the first frame is
 * drawn and again once every program is built (the background's too) — tools/fxc-bench.ts --load reads them: a real
 * cold load on Windows (ANGLE, FXC), timed without anyone reading the page. `reloadAfter` (`?bootreload=first-frame`
 * or `all`): once that stage is posted, the page reloads itself, once (the same browser, its shader cache as the
 * first load left it), and the reload posts its stages as "reload first-frame" and "reload all". A page that stopped
 * on its error screen (a program the game cannot draw without failed, the context was lost) posts "fatal" instead,
 * once, with the report that says why.
 */
export function postBootReport(
  read: () => { firstFrameMs: number | null; programs: { allDoneMs: number | null }; fatal?: string | null },
  run: string,
  reloadAfter: "first-frame" | "all" | null = null,
): void {
  const key = `echo-bootreload-${run}`;
  let again = false;
  try {
    again = sessionStorage.getItem(key) === "1";
  } catch {
    // (No session storage: no reload.)
  }
  const prefix = again ? "reload " : "";
  const sent = (stage: "first-frame" | "all"): void => {
    if (reloadAfter !== stage || again) return;
    try {
      sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    // A moment for the browser to keep what it caches, then the same page again.
    setTimeout(() => location.reload(), 1000);
  };
  let sentFirst = false;
  const tick = (): void => {
    let r: ReturnType<typeof read>;
    try {
      r = read();
    } catch {
      setTimeout(tick, 1000);
      return;
    }
    if (r.fatal) {
      void post({ run, stage: `${prefix}fatal`, report: r });
      return;
    }
    if (!sentFirst && r.firstFrameMs !== null) {
      sentFirst = true;
      void post({ run, stage: `${prefix}first-frame`, report: r }).then(() => sent("first-frame"));
    }
    if (sentFirst && r.programs.allDoneMs !== null) {
      void post({ run, stage: `${prefix}all`, report: r }).then(() => sent("all"));
      return;
    }
    setTimeout(tick, 500);
  };
  tick();
}

/** What postBootShot reads of the renderer. */
interface ShotSource {
  render(view: never): void;
  readonly ready: boolean;
  readonly gl: WebGL2RenderingContext;
  readonly width: number;
  readonly height: number;
}

/**
 * `?bootshot=<frames>` (dev, with `?bootpost=<run>`): `frames` frames after the page plays, the picture as drawn (the
 * canvas' pixels, RGBA, bottom row first, base64) POSTed to `/__bench`, saved beside the results as
 * boot-shot-<run>.rgba.b64 — a look at what a real Chrome on Windows draws (tools/fxc-bench.ts --shot).
 */
export function postBootShot(r: ShotSource, run: string, frames: number): void {
  const render = r.render.bind(r);
  let played = 0;
  (r as { render(view: never): void }).render = (view: never): void => {
    render(view);
    if (!r.ready || ++played !== frames) return;
    const { gl, width, height } = r;
    const px = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let bin = "";
    for (let i = 0; i < px.length; i += 0x8000) bin += String.fromCharCode(...px.subarray(i, i + 0x8000));
    void post({ run, stage: "shot", width, height, files: { [`boot-shot-${run}.rgba.b64`]: btoa(bin) } });
  };
}
