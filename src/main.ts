/**
 * Entry point: create the renderer, input and game, expose window.__echo,
 * and start the loop (unless the page was opened with ?manual).
 *
 * URL options: client/url-options.ts (`?manual`, `?live`, `?ai`, `?bots`, `?map`).
 */
// First: the boot timeline starts as the bundle does (client/boot/start.ts).
import { BOOT, heapBytes } from "./client/boot/start";
import { Input } from "./core/input";
import { createDebugApi, type EchoDebug } from "./client/debug";
import { Game } from "./client/game";
import { registerPerfDebug } from "./client/perf-debug";
import { optionsFromQuery } from "./client/url-options";
import { Renderer } from "./render/renderer";
import type { BootReport } from "./client/boot/timeline";
import { showBootOverlay } from "./ui/boot-overlay";

BOOT.end("modules");

declare global {
  interface Window {
    __echo?: EchoDebug;
  }
}

function showFatal(message: string): void {
  const el = document.getElementById("fatal");
  if (el) {
    el.textContent = message;
    el.hidden = false;
  }
  document.getElementById("loading")?.setAttribute("hidden", "");
  console.error(message);
}

function boot(): void {
  const canvas = document.getElementById("view") as HTMLCanvasElement | null;
  if (!canvas) throw new Error("Missing #view canvas");
  const params = new URLSearchParams(location.search);
  let renderer: Renderer;
  try {
    renderer = BOOT.run("renderer", () => new Renderer(canvas));
  } catch (err) {
    showFatal(err instanceof Error ? err.message : String(err));
    return;
  }
  const r = renderer;
  const report = (): BootReport => BOOT.report({ gl: r.glInfo(), programs: r.programTimings(), gpu: r.gpuMemory.snapshot(), heapBytes: heapBytes() });
  if (params.get("boot") === "1") showBootOverlay(report);
  BOOT.begin("shaders");
  const input = new Input(canvas);
  const game = BOOT.run("game", () => new Game(renderer, input, { ...optionsFromQuery(params), timeline: BOOT }));
  game.onFatal = showFatal;
  game.onReady = () => {
    BOOT.end("shaders");
    BOOT.markFirstFrame();
    BOOT.sampleHeap(heapBytes());
    document.getElementById("loading")?.setAttribute("hidden", "");
  };
  window.__echo = createDebugApi(game, report);
  registerPerfDebug(game, renderer);
  window.addEventListener("resize", () => renderer.resize());
  canvas.addEventListener("webglcontextlost", () => {
    // No restore path (the renderer's programs and targets would all need rebuilding): stop the game for good.
    game.halt("The graphics context was lost (the GPU may have been reset). Please reload the page.");
  });
  canvas.focus({ preventScroll: true });
  if (params.has("manual")) {
    // Deterministic mode for the shot harness: build shaders, never start the clock.
    const poll = () => {
      try {
        if (renderer.ready) {
          game.render();
          game.onReady();
          return;
        }
      } catch (err) {
        game.halt(err instanceof Error ? err.message : String(err));
        return;
      }
      requestAnimationFrame(poll);
    };
    poll();
    return;
  }
  game.start();
}

try {
  boot();
} catch (err) {
  showFatal(err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
}
