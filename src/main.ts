/**
 * Entry point: create what lives as long as the page — the renderer, the
 * input devices, the audio engine — and the session that runs matches on
 * them (client/session), expose window.__scrim, and open the page's first
 * world: the match its address names, or the main menu over its backdrop.
 *
 * URL options: client/url-options.ts (`?manual`, `?live`, `?ai`, `?bots`, `?map`); with none of them the page opens
 * on the main menu (ui/shell/gate.ts; `?menu=0`: the match, `?menu=1`: the menu, whatever else is named); `?replay=<file>`: a recorded match played back (client/replay-driver.ts). Every match is recorded and its tape kept (client/replays).
 */
// First: the boot timeline starts as the bundle does (client/boot/start.ts).
import { BOOT, heapBytes } from "./client/boot/start";
import { AudioCore } from "./audio/engine";
import { Input } from "./core/input";
import { createDebugApi, type ScrimDebug } from "./client/debug";
import { registerDebug } from "./client/debug-ext";
import { registerPerfDebug } from "./client/perf-debug";
import { RecentServers } from "./client/join/recent";
import { netStatus } from "./client/join/status";
import { replayFromQuery, replayOptions } from "./client/replay-driver";
import { pageReplays } from "./client/replays";
import { replaysDebug } from "./client/replays/debug";
import { FrameFence } from "./render/frame-fence";
import { attachContextRecovery, type ContextRecoveryHandle } from "./client/session/context-recovery";
import { Session } from "./client/session/session";
import { SettingsHost, storedBindings } from "./client/config/host";
import { canHost, desktopBridge, DesktopWindow, hostGame, laneSocket, stopHosting } from "./client/desktop-bridge";
import { browserStorage, SettingsStore } from "./client/config/store";
import { optionsFromQuery, registerTestDefs } from "./client/url-options";
import { Renderer } from "./render/renderer";
import { DEFAULT_MODE } from "./sim/teams/modes";
import type { BootReport } from "./client/boot/timeline";
import { GAME_LOG } from "./client/console";
import { pageEnv } from "./client/console/page-env";
import { listenBoundKeys } from "./client/console/bound-keys";
import { canQuit, quitApp } from "./client/desktop-bridge";
import { showBootOverlay } from "./ui/boot-overlay";
import { GameConsole } from "./ui/console/console";
import { fatalView, showFatalScreen } from "./ui/fatal-screen";
import { UiSounds } from "./ui/kit/sounds";
import { KitToasts } from "./ui/kit/toast";
import { SkippedNotice } from "./ui/skipped-notice";
import { benchOptions, pickPrograms, postBootReport, postBootShot, runShaderBench } from "./client/boot/shader-bench";
import { ShaderHistory } from "./client/boot/shader-history";
import { LoadingBuild } from "./ui/loading-build";
import { loadFraction, LoadingScreen, shaderStep } from "./ui/loading-screen";
import { Curtain } from "./ui/shell/curtain";
import { menuRequested } from "./ui/shell/gate";
import { joinPort } from "./ui/shell/join-port";
import { JoinScreen } from "./ui/shell/join-screen";
import { prepareShell } from "./ui/shell/open";
import { EditorHost } from "./editor/host";
import { isToolsQuery } from "./tools-app/bridge";
import { ToolsHost } from "./tools-app/host";
import type { MatchPlan } from "./client/session/spec";
import { refreshAddons } from "./client/addons";
import { SoundNotice } from "./ui/sound-notice";
import { TipDeck } from "./ui/tips/deck";
import { TipLine } from "./ui/tips/tip-line";
import { TIPS } from "./ui/tips/tips";

BOOT.end("modules");

declare global {
  interface Window {
    __scrim?: ScrimDebug;
  }
}

/** What the page stopped on (the first: the error screen keeps it), null while it runs. */
let fatalMessage: string | null = null;
/** Active WebGL context recovery controller, disposed if the page stops fatally. */
let contextRecovery: ContextRecoveryHandle | null = null;
let editorHost: EditorHost | null = null;
let toolsHost: ToolsHost | null = null;

/** The error screen (ui/fatal-screen.ts), over everything: `message`, and `cause`, the error the page stopped on. */
function showFatal(message: string, cause?: unknown): void {
  if (fatalMessage !== null) return;
  fatalMessage = message;
  contextRecovery?.dispose();
  contextRecovery = null;
  showFatalScreen(document.getElementById("fatal"), fatalView(message, cause));
  document.getElementById("loading")?.setAttribute("hidden", "");
  console.error(message);
  GAME_LOG.error(message.split("\n")[0] ?? message);
}

// What goes wrong on the page and is caught by nobody is in the game's own log too (the console shows it).
window.addEventListener("error", (e) => GAME_LOG.error(e.message || "An error nobody caught."));
window.addEventListener("unhandledrejection", (e) => GAME_LOG.error(e.reason instanceof Error ? e.reason.message : String(e.reason)));

/** Wait for the next frame to be drawn (the loading screen and the boot overlay reach the screen before heavy work). */
const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  editorHost = new EditorHost();
  toolsHost = new ToolsHost();
  const toolsFirst = isToolsQuery(params) ? toolsHost.prepareBoot(params.get("tools")) : undefined;
  const editorFirst = !toolsFirst && params.has("editor") ? editorHost.prepareBoot(params.get("editor")) : undefined;
  await bootSession(params, undefined, toolsFirst ?? editorFirst);
}

async function bootSession(
  params: URLSearchParams,
  overridePlan?: MatchPlan | null,
  editorFirst?: ReturnType<EditorHost["prepareBoot"]>,
): Promise<void> {
  const canvas = document.getElementById("view") as HTMLCanvasElement | null;
  if (!canvas) throw new Error("Missing #view canvas");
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
  // Behind the card, a map put up in wireframe while the game loads (ui/loading-build.ts).
  const loadingBuild = new LoadingBuild(document.getElementById("loading"), { still: manual });
  // What the player keeps (client/config): nothing on the shot harness's page. Read first, for the tips' keys.
  const store = new SettingsStore(manual ? null : browserStorage());
  // The tips on every loading screen (ui/tips): one deck for the page, so each wait goes on through them — from a
  // random one, or the first on the shot harness's page —, each key printed with the player's binding.
  const tips = { deck: new TipDeck(TIPS, manual ? () => 0 : (n) => Math.random() * n), bindings: () => storedBindings(store) };
  // The first loading screen's: the mode the address names — none for the menu, a replay, or a server (its mode is
  // not known until it answers).
  const loadingTip = new TipLine(document.getElementById("loading") ?? document.body, { ...tips, still: manual });
  const openMenuFirst = editorFirst ? true : overridePlan !== undefined ? overridePlan === null : menuRequested(params);
  const firstMode = openMenuFirst || params.has("join") || params.has("replay") ? null : (overridePlan?.mode ?? params.get("mode") ?? DEFAULT_MODE);
  loadingTip.start(firstMode);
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
      // (`staged`: the page opens on its main menu — where builds block, the optional programs are left for the menu's time.)
      () => new Renderer(canvas, { eager: manual, staged: openMenuFirst, serial: bootMode === "serial", onPick: () => overlay?.refresh(), onFail: () => announceSkipped(), ...programSet, ...guard }),
    );
  } catch (err) {
    loadingTip.stop();
    loadingBuild.stop();
    showFatal(err instanceof Error ? err.message : String(err), err);
    return;
  }
  const r = renderer;
  overlay?.refresh();
  // Has this machine prepared these shaders before? The first time takes a while, and the loading states say so
  // (client/boot/shader-history.ts; nothing is known — or claimed — on the shot harness's page).
  const shaders = new ShaderHistory(manual ? null : browserStorage(), r.programSpecs(), r.glInfo().renderer);
  loading.firstTime(shaders.firstTime);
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
  // The page's audio engine: every match plays through it, and the menu's own sounds (it outlives them all).
  const audio = new AudioCore();
  // Its guard's word, the one time the sound had to be restarted (audio/guard.ts): a toast, and a line in the game's log.
  audio.onFault = new SoundNotice().hear;
  // The page's settings (client/config): what the player keeps — nothing on the shot harness's page —, applied to the
  // page and to the devices' bindings now, and to every world the session builds.
  // Inside the desktop app its window is there too (client/desktop-bridge.ts): its mode is a setting the app keeps.
  const bridge = desktopBridge();
  // The scripts the app keeps (its addons/: client/addons.ts), listed for the menu's Scripts row while the page boots.
  void refreshAddons(bridge);
  const appWindow = bridge ? new DesktopWindow(bridge, (mode, before) => profile.windowChanged(mode, before)) : null;
  const profile: SettingsHost = new SettingsHost(store, { input, root: document.documentElement, window: appWindow });
  profile.start();
  // (The shot harness's test-only content, in a build with the harness alone.)
  if (globalThis.SCRIM_DEBUG_API !== false) registerTestDefs(params);
  // The page's toasts (ui/kit/toast.ts): over whatever screen is up — the menu, a match, its pause menu.
  // (Each effect that is off, and each program that failed under it, has its line in the game's log.)
  const toasts = new KitToasts(document.body);
  const notice = new SkippedNotice(toasts, (line) => GAME_LOG.warn(line));
  const failed = new Set<string>();
  let loaded = false;
  announceSkipped = () => {
    if (!loaded) return;
    notice.show(r.skippedEffects());
    for (const f of r.programFailures()) {
      if (failed.has(f.label)) continue;
      failed.add(f.label);
      GAME_LOG.warn(`Shader program ${f.label} failed: ${f.error.split("\n")[0] ?? ""}`);
    }
  };
  // `?replay=<file>`: a recorded match played back, with everything a live one shows (client/replay-driver.ts).
  const replay = await replayFromQuery(params);
  // The player's replays (client/replays): every match's tape is kept as a file as it ends — in the app's profile
  // through its bridge, in a browser's own storage (in memory on the shot harness's page, which remembers nothing).
  const replays = pageReplays({ bridge, manual, bound: () => Number(profile.store.get("game.replays_kept")), note: (text) => GAME_LOG.note("Replay", text), warn: (text) => GAME_LOG.warn(text) });
  // The session: one match at a time on the renderer, the input and the audio above. An address that names no match
  // opens on the main menu, over a match nobody plays (ui/shell/open.ts); one that names a match opens it as ever,
  // and comes to the menu by "Main menu".
  const curtain = new Curtain(document.body, { progress: () => session.progress(), still: manual, tips });
  // Joining a server elsewhere (the menu's Join a server, `?join=ws://host:port`): what the page remembers of servers,
  // and the screen that says how a join goes (ui/shell/join-screen.ts), over whatever is up.
  const servers = new RecentServers(manual ? null : browserStorage());
  const uiSounds = new UiSounds(() => audio);
  const joinScreen = new JoinScreen(document.body, { sound: (sound) => uiSounds.play(sound), tips: { ...tips, still: manual } });
  const session: Session = new Session({
    renderer: r,
    input,
    audio,
    menu: prepareShell(params, profile, servers, replays.store, (target) => editorHost?.open(target)),
    // (Inside the desktop app a game can be hosted too: the app starts its server — client/desktop-bridge.ts.)
    // (In the desktop app a link to a server gets the app's datagram socket for what may be lost: net/lane.ts.)
    join: joinPort(joinScreen, servers, { datagrams: () => laneSocket() }, canHost() ? { start: hostGame, stop: stopHosting } : undefined),
    // The game the player was a guest of went with its host: back at the menu, it is told so.
    notice: (what) => {
      toasts.show({ title: what.title, text: what.message, seconds: 9 });
      GAME_LOG.note("net", `${what.title}. ${what.message}`);
    },
    menuFirst: openMenuFirst,
    ...(editorFirst ? { editorFirst } : {}),
    firstShaders: () => shaders.firstTime,
    profile,
    first: overridePlan ?? (replay ? replayOptions(replay.replay, replay.marks) : optionsFromQuery(params)),
    tapes: replays.keeper,
    curtain,
    fence: new FrameFence(r.gl),
    manual,
    timeline: BOOT,
    onFatal: showFatal,
    onMatch: (game) => {
      editorHost?.onMatch(game);
      toolsHost?.onMatch(game);
    },
    onReady: (first) => {
      if (!first) return;
      loaded = true;
      BOOT.end("shaders");
      BOOT.markFirstFrame();
      BOOT.sampleHeap(heapBytes());
      overlay?.refresh();
      loading.hide();
      loadingBuild.stop();
      loadingTip.stop();
      announceSkipped();
      editorHost?.onSessionReady(first);
      toolsHost?.onSessionReady(first);
      // Every program built (or given up on): this machine has prepared them, and the next start is not a first one.
      const settle = (): void => {
        if (r.programTimings().every((t) => t.readyAt >= 0 || (t.failedAt ?? -1) >= 0)) shaders.done();
        else setTimeout(settle, 1000);
      };
      settle();
    },
  });
  contextRecovery = attachContextRecovery({
    canvas,
    renderer: r,
    session,
    root: document.body,
    manual,
    onRestoredManual: () => {
      if (!session.started || session.game.disposed) return;
      while (!r.buildsIdle) r.pump();
      session.game.render();
    },
    log: (msg) => GAME_LOG.warn(msg),
  });
  // The console (ui/console): the backquote brings it down over whatever the session shows. Made before the first
  // world, so its keys are heard before any screen's.
  const pageConsole = new GameConsole(document.body, {
    env: pageEnv({ session, settings: profile, quit: canQuit() ? quitApp : null, replays: replays.store }),
    input,
    audio: () => audio,
    storage: manual ? null : browserStorage(),
    still: manual,
  });
  editorHost?.attach(session, toasts);
  toolsHost?.attach(session, toasts);
  // The keys bound to console lines (`bind f "say hi"`: client/console/bound-keys.ts), run through it as they are pressed in play.
  listenBoundKeys({ input, settings: profile, run: (line) => pageConsole.core.run(line, true), live: () => session.started && !session.game.disposed && session.game.controlsLive && !editorHost?.isOpen && !toolsHost?.isOpen });
  // The shaders' progress on the loading screen, until the first frame is drawn — and before that, on a page that
  // opened with a server's address, that the server is being asked.
  const track = (): void => {
    if (loaded) return;
    const asking = session.connecting;
    const p = r.buildProgress();
    if (asking) loading.show(`Connecting to ${asking}…`, 0.06);
    else loading.show(shaderStep(p.ready, p.wanted), loadFraction(1, p.ready, p.wanted), p.building);
    // (While the server is asked the join screen is over the page, with a tip of its own.)
    if (asking) loadingTip.stop();
    else loadingTip.start(firstMode);
    requestAnimationFrame(track);
  };
  // The first world, under the loading screen: on the shot harness's page every program is built, one whole frame is
  // drawn and the clock never starts; else the game's own loop runs from here.
  BOOT.run("game", () => session.boot());
  // (It could not be made: the error screen is up, and there is nothing to drive. A page that opened with a server's
  // address has no world yet either, and goes on: the server is being asked.)
  if (!session.started && session.screen !== "connecting" && session.screen !== "failed") return;
  track();
  // `&bootshot=<frames>` (dev): the picture that many frames after the page plays, to the dev server too.
  const bootShot = Number(params.get("bootshot") ?? 0);
  if (bootPost && bootShot > 0) postBootShot(r, bootPost, bootShot);
  // The debug harness, in a build that has one (src/core/debug-gate.ts: the dev server, a check build; never a release —
  // the bundler cuts all of this out of one): `window.__scrim`, its helpers, what the checks drive the page by.
  if (globalThis.SCRIM_DEBUG_API !== false) {
    harness(session, r, report, joinScreen, curtain, manual);
    // `__scrim.ext.replays`: the player's replays — what is kept, this match kept now, one of them watched.
    registerDebug("replays", replaysDebug(replays.store, session.replays));
  }
  window.addEventListener("resize", () => r.resize());
  canvas.focus({ preventScroll: true });
}

/**
 * The debug harness (the shot harness's and the desktop checks' way in; src/core/debug-gate.ts): `window.__scrim`,
 * following the match that runs (the session's), the page's own helpers under `__scrim.ext`, the renderer's figures.
 */
function harness(session: Session, r: Renderer, report: () => BootReport, joinScreen: JoinScreen, curtain: Curtain, manual: boolean): void {
  // The debug API follows the match that runs (the session's): the harness and the console hold one `__scrim`.
  window.__scrim = createDebugApi(() => session.game, report, session);
  registerPerfDebug(() => session.game, r);
  // `__scrim.ext.session`: the page's own way from one match to the next, for the scenarios and the console.
  registerDebug("session", {
    /** What is on screen: boot, menu, loading, playing, paused, results — or halted. */
    screen: () => session.screen,
    /** A match by its address's options, in the page: `play("mode=tdm&map=dust-yard&bots=2v3")`. */
    play: (query: string = "") => {
      const asked = new URLSearchParams(query);
      // (On the shot harness's page a match is the harness's: a still world, its bots idle, unless the query says otherwise.)
      if (manual && !asked.has("manual")) asked.set("manual", "");
      session.play(optionsFromQuery(asked));
    },
    restart: () => session.restart(),
    /** Back to the main menu (a page opened with one). */
    leave: () => session.leave(),
    /** Join the server at `address` (as the menu's Join a server does), under `name` (default: the one the page remembers). */
    join: (address: string, name?: string) => session.join({ address, ...(name ? { name } : {}) }),
    /** Hold the curtain down when it next closes (true), or let it go on (false): the loading state, to look at. */
    hold: (on: boolean) => curtain.hold(on),
  });
  // `__scrim.ext.server`: the server the page is on, and where everyone its client knows of stands (a test run posts
  // it); `screen()`: what the join screen says (`__scrim.ext.net` is the link's own figures: client/systems/net-graph.ts).
  // `pick(side)`: answer the team pick, as its screen would (a team in play; null: the server's choice).
  registerDebug("server", { status: () => netStatus(session), screen: () => joinScreen.shown, pick: (side: number | null = null) => session.pickSide(side) });
}

boot().catch((err: unknown) => {
  showFatal(err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err), err);
});
