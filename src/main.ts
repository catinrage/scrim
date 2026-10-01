/**
 * Entry point: create the renderer, input and game, expose window.__scrim,
 * and start the loop (unless the page was opened with ?manual).
 *
 * URL options: client/url-options.ts (`?manual`, `?live`, `?ai`, `?bots`, `?map`); `?menu=1`: the main menu
 * (ui/shell); `?replay=<file>`: a recorded match played back (client/replay-driver.ts).
 */
// First: the boot timeline starts as the bundle does (client/boot/start.ts).
import { BOOT, heapBytes } from "./client/boot/start";
import { Input } from "./core/input";
import { createDebugApi, type ScrimDebug } from "./client/debug";
import { Game } from "./client/game";
import { registerPerfDebug } from "./client/perf-debug";
import { replayFromQuery, replayOptions } from "./client/replay-driver";
import { optionsFromQuery, registerTestDefs } from "./client/url-options";
import { Renderer } from "./render/renderer";
import { ContextLostError } from "./render/gl-errors";
import type { BootReport } from "./client/boot/timeline";
import { showBootOverlay } from "./ui/boot-overlay";
import { fatalView, showFatalScreen } from "./ui/fatal-screen";
import { SkippedNotice } from "./ui/skipped-notice";
import { benchOptions, pickPrograms, postBootReport, postBootShot, runShaderBench } from "./client/boot/shader-bench";
import { loadFraction, LoadingScreen, shaderStep } from "./ui/loading-screen";
import { prepareShell } from "./ui/shell/open";

BOOT.end("modules");

declare global {
  interface Window {
    __scrim?: ScrimDebug;
  }
}

/** What the page stopped on (the first: the error screen keeps it), null while it runs. */
let fatalMessage: string | null = null;

/** The error screen (ui/fatal-screen.ts), over everything: `message`, and `cause`, the error the page stopped on. */
function showFatal(message: string, cause?: unknown): void {
  if (fatalMessage !== null) return;
  fatalMessage = message;
  showFatalScreen(document.getElementById("fatal"), fatalView(message, cause));
  document.getElementById("loading")?.setAttribute("hidden", "");
  console.error(message);
}

/** Wait for the next frame to be drawn (the loading screen and the boot overlay reach the screen before heavy work). */
const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

async function boot(): Promise<void> {
  const canvas = document.getElementById("view") as HTMLCanvasElement | null;
  if (!canvas) throw new Error("Missing #view canvas");
  const params = new URLSearchParams(location.search);
  const manual = params.has("manual");
  // `?boot=1`: the boot report over the page from the first moment, every program in flight listed, built as usual;
  // `?boot=serial`: the same with programs built one at a time, each named before it goes to the driver (a program the
  // browser hangs on is named on screen; each program's time is its own).
  const bootMode = params.get("boot");
  const bootReport = bootMode === "1" || bootMode === "serial";
  let renderer: Renderer | null = null;
  // An optional program that failed is skipped, and the player told once which effects are off (ui/skipped-notice.ts):
  // as the game starts, and again if one built later in the background fails.
  let announceSkipped: () => void = () => {};
  // (Reading the report reads the GL errors raised since the last read: Renderer.glErrors.)
  const report = (): BootReport =>
    BOOT.report(
      renderer
        ? {
            gl: renderer.glInfo(),
            programs: renderer.programTimings(),
            compiling: renderer.compiling(),
            gpu: renderer.gpuMemory.snapshot(),
            heapBytes: heapBytes(),
            failures: renderer.programFailures(),
            glErrors: renderer.glErrors(),
            probed: renderer.probed,
            fatal: fatalMessage,
          }
        : { heapBytes: heapBytes(), fatal: fatalMessage },
    );
  const overlay = bootReport ? showBootOverlay(report) : null;
  // `?bootpost=<run>` (dev): the boot report to the dev server at the first frame and when every program is built — or
  // as the page stops on its error screen, whenever that is; `&bootreload=first-frame|all`: then the page reloads
  // itself once and reports again (the shader cache warm).
  const bootPost = params.get("bootpost");
  const bootReload = params.get("bootreload");
  if (bootPost) postBootReport(report, bootPost, bootReload === "first-frame" || bootReload === "all" ? bootReload : null);
  const loading = new LoadingScreen(document.getElementById("loading"));
  loading.show("Starting the graphics…", 0.02);
  await nextFrame();
  try {
    // `?fxc=1` / `?fxc=0` (debug): FXC's program set or every other backend's, whatever the GPU (render/backend.ts).
    const fxc = params.get("fxc");
    const programSet = fxc === "1" ? { fxc: true } : fxc === "0" ? { fxc: false } : {};
    // `?gldebug=1` (debug): the GL errors read after every pass, the pass that raised one named in the console and the
    // boot report (render/gl-errors.ts). `?glprobe=0`: no first draw of each program as it is built
    // (render/program-probe.ts): a link that reports success is trusted, as before (the shot harness's default).
    const guard = { glDebug: params.get("gldebug") === "1", probe: params.get("glprobe") !== "0" };
    renderer = BOOT.run(
      "renderer",
      () => new Renderer(canvas, { eager: manual, serial: bootMode === "serial", onPick: () => overlay?.refresh(), onFail: () => announceSkipped(), ...programSet, ...guard }),
    );
  } catch (err) {
    showFatal(err instanceof Error ? err.message : String(err), err);
    return;
  }
  const r = renderer;
  overlay?.refresh();
  const bench = benchOptions(params);
  if (bench) {
    // `?shaderbench=1` (dev): time every program's build, one at a time, and nothing else (client/boot/shader-bench.ts).
    const programs = pickPrograms(r.programSpecs(), bench.only);
    await runShaderBench(r.gl, programs, bench, r.glInfo().renderer, (done, total, last) => {
      const note = last ? `${last.label} ${(last.ms / 1000).toFixed(2)} s${last.ok ? "" : " FAILED"}` : "";
      loading.show(`Shader bench ${done}/${total}…`, total > 0 ? done / total : 1, note);
    });
    loading.show("Shader bench done", 1);
    return;
  }
  loading.show("Building the map…", 0.08);
  await nextFrame();
  BOOT.begin("shaders");
  const input = new Input(canvas);
  registerTestDefs(params);
  // `?menu=1`: the main menu over a match nobody plays (ui/shell/open.ts); any other address opens its match as ever.
  const menu = prepareShell(params);
  // `?replay=<file>`: a recorded match played back, with everything a live one shows (client/replay-driver.ts).
  const replay = menu ? null : await replayFromQuery(params);
  const game = BOOT.run("game", () => new Game(r, input, { ...(menu ? menu.options : replay ? replayOptions(replay) : optionsFromQuery(params)), timeline: BOOT, deferLevel: !manual }));
  const shell = menu?.open(game) ?? null;
  let loaded = false;
  // (In the HUD's layer, which the game's UI has just built.)
  const ui = document.getElementById("ui");
  const notice = ui ? new SkippedNotice(ui) : null;
  announceSkipped = () => {
    if (loaded) notice?.show(r.skippedEffects());
  };
  game.onFatal = showFatal;
  game.onReady = () => {
    loaded = true;
    BOOT.end("shaders");
    BOOT.markFirstFrame();
    BOOT.sampleHeap(heapBytes());
    overlay?.refresh();
    loading.hide();
    shell?.enter();
    announceSkipped();
  };
  // The shaders' progress on the loading screen, until the first frame is drawn.
  const track = (): void => {
    if (loaded) return;
    const p = r.buildProgress();
    loading.show(shaderStep(p.ready, p.wanted), loadFraction(1, p.ready, p.wanted), p.building);
    requestAnimationFrame(track);
  };
  track();
  window.__scrim = createDebugApi(game, report);
  // `&bootshot=<frames>` (dev): the picture that many frames after the page plays, to the dev server too.
  const bootShot = Number(params.get("bootshot") ?? 0);
  if (bootPost && bootShot > 0) postBootShot(r, bootPost, bootShot);
  registerPerfDebug(game, r);
  window.addEventListener("resize", () => r.resize());
  canvas.addEventListener("webglcontextlost", () => {
    // No restore path (the renderer's programs and targets would all need rebuilding): the game stops for good, on
    // the error screen's "The graphics context was lost". (No preventDefault: the browser is not asked to restore the
    // context. The frame under way may have seen the loss first — Renderer.pump — and stopped the game already.)
    game.haltOn(new ContextLostError());
  });
  canvas.focus({ preventScroll: true });
  if (manual) {
    // Deterministic mode for the shot harness: every program built (eager), one whole frame drawn, the clock never
    // started.
    const poll = () => {
      try {
        r.pump();
        if (r.buildsIdle) {
          game.render();
          if (r.frameWhole) {
            r.markBooted();
            game.onReady();
            return;
          }
        }
      } catch (err) {
        game.haltOn(err);
        return;
      }
      requestAnimationFrame(poll);
    };
    poll();
    return;
  }
  game.start();
}

boot().catch((err: unknown) => {
  showFatal(err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err), err);
});
