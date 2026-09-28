/**
 * Entry point: create the renderer, input and game, expose window.__echo,
 * and start the loop (unless the page was opened with ?manual).
 *
 * URL options: client/url-options.ts (`?manual`, `?live`, `?ai`, `?bots`, `?map`).
 */
import { Input } from "./core/input";
import { createDebugApi, type EchoDebug } from "./client/debug";
import { Game } from "./client/game";
import { registerPerfDebug } from "./client/perf-debug";
import { optionsFromQuery } from "./client/url-options";
import { Renderer } from "./render/renderer";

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
    renderer = new Renderer(canvas);
  } catch (err) {
    showFatal(err instanceof Error ? err.message : String(err));
    return;
  }
  const input = new Input(canvas);
  const game = new Game(renderer, input, optionsFromQuery(params));
  game.onFatal = showFatal;
  game.onReady = () => document.getElementById("loading")?.setAttribute("hidden", "");
  window.__echo = createDebugApi(game);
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
          document.getElementById("loading")?.setAttribute("hidden", "");
          game.render();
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
