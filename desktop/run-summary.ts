/**
 * A test run of the desktop app in a few figures (desktop/boot-check.ts prints them and judges the run;
 * desktop/gpu-matrix.ts lines them up, one GPU configuration to a row): the GPU, how Chromium composites the window,
 * the times to the first frame and to every program built, the frame rates, the GPU's time per frame — and what is
 * wrong with the run.
 */
import { bootProblems } from "../src/client/boot/timeline";
import type { Post } from "./boot-run";
import { presentProblem, type FrameStats } from "./frames";
import { gpuTrouble, type GpuFeatures } from "./gpu-config";

export interface RunSummary {
  /** The GPU and the API WebGL runs on, short ("RTX 3070 Laptop GPU, Vulkan"), or "" before a first frame. */
  readonly gpu: string;
  /**
   * How Chromium puts the window on the screen: "GPU" — with what it draws with (Skia's backend) and "DComp" when it
   * presents through DirectComposition —, or "software": the page composited on the CPU, each WebGL frame read back
   * from the GPU for it.
   */
  readonly compositing: string;
  /** Seconds from the app's start to the first frame, and to every program built. */
  readonly firstFrameS: number | null;
  readonly allBuiltS: number | null;
  readonly refreshHz: number | null;
  readonly match: FrameStats | null;
  readonly panel: FrameStats | null;
  readonly pause: FrameStats | null;
  /** GPU time per frame (ms), the size it was drawn at, and the game's resolution scale. */
  readonly gpuMs: number | null;
  readonly drawn: string;
  /** Errors the GPU process logged (chrome://gpu's log), without their repeats. */
  readonly gpuErrors: readonly string[];
  /** What the frame report could not measure. */
  readonly notes: readonly string[];
}

const round = (v: number, digits: number): number => Math.round(v * 10 ** digits) / 10 ** digits;
const seconds = (ms: number | null | undefined): number | null => (ms === null || ms === undefined ? null : round(ms / 1000, 2));

/** "ANGLE (NVIDIA, Vulkan 1.4.325 (NVIDIA NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD)), NVIDIA)" as "RTX 3070 Laptop GPU, Vulkan". */
export function shortRenderer(renderer: string): string {
  const inner = /^ANGLE \((.*)\)$/.exec(renderer.trim())?.[1];
  if (!inner) return renderer.trim();
  const api = /Direct3D ?\d+|Vulkan|OpenGL(?: ES)?|Metal|SwiftShader/.exec(inner)?.[0] ?? "";
  const device =
    /(GeForce [^()/,]*|Radeon [^()/,]*|(?:Intel\(R\) )?(?:UHD|Iris|HD|Arc)[^()/,]*|SwiftShader[^()/,]*|llvmpipe[^()/,]*|Microsoft Basic Render Driver)/.exec(inner)?.[1]?.trim() ??
    inner.split(",")[1]?.trim() ??
    inner;
  return [device.replace(/^GeForce /, "").replace(/ Direct3D.*$/, ""), api].filter((s) => s !== "").join(", ");
}

/** The errors in chrome://gpu's log, each once: "[pid:date/time:ERROR:file:line] : message" as "message". */
export function gpuErrors(page: string): string[] {
  const out: string[] = [];
  for (const line of page.split("\n")) {
    const m = /^\* \[[^\]]*:ERROR:[^\]]*\]\s*:?\s*(.*)$/.exec(line);
    const text = m?.[1]?.replace(/\s*\(this message will no longer repeat\)\s*$/, "").trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

interface GpuAux {
  readonly skiaBackendType?: string;
  readonly overlayInfo?: { readonly directComposition?: boolean };
}

/** How Chromium composites, from the "gpu" stage: its feature status and Electron's GPU info. */
function compositingOf(gpu: Post | undefined): string {
  if (!gpu) return "";
  const features = (gpu.features ?? {}) as Readonly<Record<string, string>>;
  const aux = ((gpu.info as { auxAttributes?: GpuAux } | null | undefined)?.auxAttributes ?? {}) as GpuAux;
  const status = features.gpu_compositing ?? "";
  if (!status.startsWith("enabled")) return `software (${status || "unknown"}; WebGL ${features.webgl ?? "unknown"})`;
  return ["GPU", aux.skiaBackendType ?? "", aux.overlayInfo?.directComposition ? "DComp" : ""].filter((s) => s !== "").join(", ");
}

export function summarise(posts: readonly Post[]): RunSummary {
  const first = posts.find((p) => p.stage === "first-frame");
  const all = posts.find((p) => p.stage === "all");
  const frames = posts.find((p) => p.stage === "frames");
  const gpu = posts.find((p) => p.stage === "gpu");
  const g = frames?.gpu ?? null;
  return {
    gpu: first?.report ? shortRenderer(first.report.gl.renderer) : "",
    compositing: compositingOf(gpu),
    firstFrameS: seconds(first?.sinceLaunchMs),
    allBuiltS: seconds(all?.sinceLaunchMs),
    refreshHz: frames?.display?.refreshHz ?? null,
    match: frames?.match ?? null,
    panel: frames?.panel ?? null,
    pause: frames?.pause ?? null,
    gpuMs: g ? round(g.totalMs, 2) : null,
    drawn: g ? `${g.width}×${g.height} (scale ${g.renderScale.toFixed(2)})` : "",
    gpuErrors: gpuErrors(gpu?.page ?? ""),
    notes: frames?.notes ?? [],
  };
}

/** A run that built every program and counted no frames (a run with `--boot-offscreen` counts none by design). */
export const NO_FRAMES = "no frames were counted";

/**
 * What is wrong with a run ([] for a first frame, every program built, none failed, no GL error, frames presented as
 * fast as the GPU draws them, and a window composited on the GPU): what the check fails by — the app stopped on its
 * error screen; no first frame; programs not built; slow presenting with the GPU idle; software compositing; and what
 * the boot report itself says failed (src/client/boot/timeline.ts `bootProblems`).
 */
export function problems(posts: readonly Post[]): string[] {
  const out: string[] = [];
  if (posts.some((p) => p.stage === "fatal")) out.push("the app stopped on its error screen");
  if (!posts.some((p) => p.stage === "first-frame")) out.push("no first frame");
  const all = posts.find((p) => p.stage === "all")?.report?.programs;
  if (!all) out.push("not every program was built");
  else if ((all.failed ?? 0) > 0 || all.ready < all.total) out.push(`${all.total - all.ready} of ${all.total} programs were not built`);
  const frames = posts.find((p) => p.stage === "frames");
  if (frames?.match && frames.display) {
    const slow = presentProblem({ fps: frames.match.fps, refreshHz: frames.display.refreshHz, gpuMs: frames.gpu?.totalMs ?? null });
    if (slow) out.push(slow);
  } else if (all) out.push(NO_FRAMES);
  // What the slow frames come from, by name: Chromium compositing in software (it does not say so by itself).
  const trouble = gpuTrouble((posts.find((p) => p.stage === "gpu")?.features ?? {}) as GpuFeatures);
  if (trouble) out.push(trouble);
  // What the app's last boot report says failed (each report repeats the ones before it): defect K4.
  return [...out, ...bootProblems(posts.findLast((p) => p.report)?.report)];
}

const fps = (s: FrameStats | null): string => (s ? `${s.fps.toFixed(0)} fps` : "—");

/** The frame report's lines, as the check prints them. */
export function frameLines(s: RunSummary): string[] {
  const m = s.match;
  const lines = [
    m
      ? `frames: ${m.fps.toFixed(1)} fps in the match (${m.meanMs.toFixed(1)} ms a frame; median ${m.p50Ms.toFixed(1)}, 99th percentile ${m.p99Ms.toFixed(1)}) on a ${s.refreshHz ?? "?"} Hz display; ${fps(s.panel)} with the sandbox panel open, ${fps(s.pause)} under the pause menu`
      : "frames: none counted",
    s.gpuMs === null ? "GPU: no time per frame (no timer queries)" : `GPU: ${s.gpuMs.toFixed(2)} ms per frame, drawn at ${s.drawn}`,
  ];
  for (const n of s.notes) lines.push(`  note: ${n}`);
  return lines;
}

/** The GPU setup's lines, as the check prints them. */
export function setupLines(s: RunSummary): string[] {
  const lines = [`Chromium composites the window ${s.compositing.startsWith("GPU") ? "on the " : "in "}${s.compositing || "(unknown)"}`];
  for (const e of s.gpuErrors.slice(0, 4)) lines.push(`  GPU process: ${e}`);
  return lines;
}

/** One configuration's row of the matrix: its name, the switches it ran with, and its runs (cold: a fresh profile). */
export interface MatrixRow {
  readonly name: string;
  readonly switches: string;
  readonly cold: RunSummary | null;
  readonly warm: RunSummary | null;
}

const cell = (v: number | null | undefined, digits = 1): string => (v === null || v === undefined ? "—" : v.toFixed(digits));

/** The matrix as a Markdown table: frame rates from the warm run (the cold one when there is no other). */
export function matrixTable(rows: readonly MatrixRow[]): string {
  const head = ["configuration", "GPU, API", "composited", "fps match", "p99 ms", "fps panel", "fps pause", "GPU ms", "first frame cold / warm s", "all built cold / warm s"];
  const lines = [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`];
  for (const r of rows) {
    const s = r.warm ?? r.cold;
    lines.push(
      `| ${[
        `${r.name}${r.switches ? `<br>\`${r.switches}\`` : ""}`,
        s?.gpu || "—",
        s?.compositing || "—",
        cell(s?.match?.fps),
        cell(s?.match?.p99Ms),
        cell(s?.panel?.fps),
        cell(s?.pause?.fps),
        cell(s?.gpuMs, 2),
        `${cell(r.cold?.firstFrameS, 2)} / ${cell(r.warm?.firstFrameS, 2)}`,
        `${cell(r.cold?.allBuiltS, 2)} / ${cell(r.warm?.allBuiltS, 2)}`,
      ].join(" | ")} |`,
    );
  }
  return lines.join("\n");
}
