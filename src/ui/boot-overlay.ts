/**
 * The `?boot=1` overlay (load performance): the boot report (client/boot/timeline.ts) over the page, from the
 * loading screen on — the GPU and driver at the top (so a screenshot says where it ran), the time to the first frame,
 * the main thread's long tasks, the JS heap and GPU memory, the slowest steps and the slowest shader programs. It
 * refreshes twice a second until every program is built, then keeps its last numbers. Formatting is pure
 * (`bootOverlayHtml`); the element only shows it.
 */
import type { BootReport } from "../client/boot/timeline";
import { escapeHtml } from "./dom";

const REFRESH_MS = 500;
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
  const heap = r.heap ? `${r.heap.usedMB} MB · peak ${r.heap.peakMB} MB` : "n/a";
  const gpu = r.gpu ? `${r.gpu.totalMB} MB · peak ${r.gpu.peakMB} MB` : "n/a";
  return [
    `<p class="boot-gpu">${escapeHtml(r.gl.renderer || "unknown GPU")}</p>`,
    `<p class="boot-vendor">${escapeHtml(r.gl.vendor || "unknown vendor")} · parallel shader compile ${r.gl.parallelCompile ? "on" : "off"}</p>`,
    `<div class="boot-block">`,
    row("First frame", secs(r.firstFrameMs), `bundle ran at ${secs(r.bundleMs)}`),
    row("Programs", `${p.ready} / ${p.total}`, `first frame ${p.firstFrame} ready at ${secs(p.firstFrameDoneMs)} · all at ${secs(p.allDoneMs)}`),
    row("Long tasks", String(r.longTasks.count), `${secs(r.longTasks.totalMs)} in all · longest ${secs(r.longTasks.maxMs)}`),
    row("JS heap", heap),
    row("GPU memory", gpu, r.gpu ? `textures ${r.gpu.texturesMB} · buffers ${r.gpu.buffersMB} · depth ${r.gpu.renderbuffersMB} MB` : ""),
    `</div>`,
    `<p class="boot-head">Slowest steps</p><div class="boot-block">${steps}</div>`,
    `<p class="boot-head">Slowest programs</p><div class="boot-block">${programs || row("—", "building…")}</div>`,
  ].join("");
}

/** Show the overlay, reading the report from `read` until every program is built. */
export function showBootOverlay(read: () => BootReport): void {
  const panel = document.createElement("aside");
  panel.className = "boot-overlay";
  panel.setAttribute("aria-label", "Boot report");
  document.body.append(panel);
  let last = "";
  const refresh = (): boolean => {
    const r = read();
    const html = bootOverlayHtml(r);
    if (html !== last) panel.innerHTML = html;
    last = html;
    return r.programs.allDoneMs !== null && r.firstFrameMs !== null;
  };
  refresh();
  const timer = setInterval(() => {
    try {
      if (refresh()) clearInterval(timer);
    } catch {
      clearInterval(timer);
    }
  }, REFRESH_MS);
}
