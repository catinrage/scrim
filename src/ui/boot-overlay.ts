/**
 * The `?boot=1` overlay (load performance): the boot report (client/boot/timeline.ts) over the page from the first
 * moment — the GPU and driver at the top (so a screenshot says where it ran), then what is happening now (the step
 * running, every program being compiled and for how long; under `?boot=serial` programs build one at a time, each
 * named here before it goes to the driver, so if the browser hangs on one, the screen still names it), the time to the first
 * frame, the main thread's long tasks, the JS heap and GPU memory, the slowest steps and programs — and, when there are
 * any, the programs that failed and the GL errors read (defect K4). It refreshes four
 * times a second (and as each program is picked) until every program is built, then keeps its last numbers.
 * Formatting is pure (`bootOverlayHtml`); the element only shows it.
 */
import { bootProblems, type BootReport } from "../client/boot/timeline";
import { escapeHtml } from "./dom";

const REFRESH_MS = 250;
/** Steps and programs listed. */
const ROWS = 8;

const secs = (ms: number | null): string => (ms === null ? "…" : ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);

function row(name: string, value: string, note = ""): string {
  return `<div class="boot-row"><span>${escapeHtml(name)}</span><b>${escapeHtml(value)}</b>${note ? `<i>${escapeHtml(note)}</i>` : ""}</div>`;
}

/** The overlay's markup for a report (escaped: the GPU strings come from the driver). */
export function bootOverlayHtml(r: BootReport): string {
  const p = r.programs;
  const steps = [...r.steps]
    .filter((s) => s.ms !== 0)
    .sort((a, b) => (b.ms < 0 ? Infinity : b.ms) - (a.ms < 0 ? Infinity : a.ms))
    .slice(0, ROWS)
    .map((s) => row(s.name, s.ms < 0 ? "running" : secs(s.ms), `at ${secs(s.startMs)}`))
    .join("");
  const programs = p.slowest
    .slice(0, ROWS)
    .map((q) => row(q.label, secs(q.ms), q.firstFrame ? "first frame" : "background"))
    .join("");
  const now = [
    ...r.steps.filter((s) => s.ms < 0).map((s) => row(`Step: ${s.name}`, "running", `since ${secs(s.startMs)}`)),
    ...p.compiling.map((c) => row(`Compiling ${c.label}`, secs(c.ms), `${p.ready} of ${p.total} built`)),
  ].join("");
  // What failed (programs, GL errors, the stop), a line each: the report's own words (the tools print the same).
  const problems = bootProblems(r)
    .map((line) => `<p class="boot-problem">${escapeHtml(line)}</p>`)
    .join("");
  const built = `${p.ready} / ${p.total}${p.failed > 0 ? ` · ${p.failed} failed` : ""}`;
  const heap = r.heap ? `${r.heap.usedMB} MB · peak ${r.heap.peakMB} MB` : "n/a";
  const gpu = r.gpu ? `${r.gpu.totalMB} MB · peak ${r.gpu.peakMB} MB` : "n/a";
  return [
    `<p class="boot-gpu">${escapeHtml(r.gl.renderer || "unknown GPU")}</p>`,
    `<p class="boot-vendor">${escapeHtml(r.gl.vendor || "unknown vendor")} · parallel shader compile ${r.gl.parallelCompile ? "on" : "off"}</p>`,
    problems ? `<p class="boot-head boot-bad">Failed</p><div class="boot-block boot-bad">${problems}</div>` : "",
    now ? `<div class="boot-block boot-now">${now}</div>` : "",
    `<div class="boot-block">`,
    row("First frame", secs(r.firstFrameMs), `bundle ran at ${secs(r.bundleMs)}`),
    row("Programs", built, `first frame ${p.firstFrame} ready at ${secs(p.firstFrameDoneMs)} · all at ${secs(p.allDoneMs)}`),
    row("First draws", String(p.probed), p.probed > 0 ? `${secs(p.probeMs)} in all · ${p.afterFirstFrame} built after the first frame` : "none yet (off with ?glprobe=0)"),
    row("Long tasks", String(r.longTasks.count), `${secs(r.longTasks.totalMs)} in all · longest ${secs(r.longTasks.maxMs)}`),
    row("JS heap", heap),
    row("GPU memory", gpu, r.gpu ? `textures ${r.gpu.texturesMB} · buffers ${r.gpu.buffersMB} · depth ${r.gpu.renderbuffersMB} MB` : ""),
    `</div>`,
    `<p class="boot-head">Slowest steps</p><div class="boot-block">${steps}</div>`,
    `<p class="boot-head">Slowest programs</p><div class="boot-block">${programs || row("—", "building…")}</div>`,
  ].join("");
}

/** Show the overlay, reading the report from `read` until every program is built; `refresh` redraws it at once. */
export function showBootOverlay(read: () => BootReport): { refresh(): void } {
  const panel = document.createElement("aside");
  panel.className = "boot-overlay";
  panel.setAttribute("aria-label", "Boot report");
  document.body.append(panel);
  let last = "";
  let done = false;
  const refresh = (): void => {
    if (done) return;
    try {
      const r = read();
      const html = bootOverlayHtml(r);
      if (html !== last) panel.innerHTML = html;
      last = html;
      // (… or the page stopped on its error screen: nothing more will change.)
      done = (r.programs.total > 0 && r.programs.allDoneMs !== null && r.firstFrameMs !== null) || r.fatal !== null;
    } catch {
      // A report that cannot be read (the context lost): keep the last one on screen.
    }
  };
  refresh();
  const timer = setInterval(() => {
    refresh();
    if (done) clearInterval(timer);
  }, REFRESH_MS);
  return { refresh };
}
