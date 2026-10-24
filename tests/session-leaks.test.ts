/**
 * No leaks, proven (docs/plan/milestones/shell.md SH.3): twenty matches are
 * started and left — different maps and modes, the main menu's backdrop in
 * between — on the real session, renderer, input, audio engine, shell and
 * HUD, over the fake GL (tests/fake-gl.ts), the fake audio context
 * (fake-audio.ts) and the fake page (fake-dom.ts). After each cycle, back at
 * the menu, what the page holds is counted:
 *
 * - **listeners** on the window and the document, and on the page's elements;
 * - **DOM nodes** under the document;
 * - **GL objects** made and not freed (textures, framebuffers, buffers …);
 * - **audio nodes** that feed the output, the ones still sounding among
 *   them, and sources nobody asked to stop;
 * - **the heap's match objects**: every game, sim, state, map, shell and HUD
 *   root ever made — and every match's server and the sim it steps (a game's
 *   own sim is its replica: client/listen.ts) — held only weakly here: how
 *   many the collector still finds;
 * - **the servers and the links**: every match left has its server ended, its
 *   link closed and no listener left on either sim.
 *
 * On the way the menu's own stage is changed under it — Heist's entry puts a
 * heist at the Depot behind the menu, and back (client/session `restage`) —
 * and the console is brought down over the menu and over the match, a line
 * run in it, and taken away (ui/console): neither leaves anything behind.
 *
 * And replays (docs/plan D23): every match is recorded, and the ones that
 * end are kept in the player's store (in memory here); the menu's Replays
 * page is opened and closed at every menu; a match that ended is watched
 * again from its results — the viewer's bar driven by its keys and by the
 * pointer, its head put at its end — and a tape is watched from the Replays
 * page and left, the menu coming back on that page. None of it leaves
 * anything behind either.
 *
 * None of them grows from the second cycle on: the page's counts are the
 * same number after every cycle, and of the fifty-odd games made the
 * collector finds the one that runs (a collector that scans the stack may
 * take a turn longer to let the one before it go: never more than that, and
 * in the end exactly one world is left).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AudioCore } from "../src/audio/engine";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game } from "../src/client/game";
import { pageEnv } from "../src/client/console/page-env";
import { TapeKeeper } from "../src/client/replays/keeper";
import { MemoryTapes, ReplayStore } from "../src/client/replays/store";
import { ReplicaDriver } from "../src/client/replica-driver";
import type { MatchServer } from "../src/server/match-server";
import type { PageRoot } from "../src/client/config/apply";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore } from "../src/client/config/store";
import { Session, type MenuPort } from "../src/client/session/session";
import type { MatchPlan } from "../src/client/session/spec";
import { Input } from "../src/core/input";
import { mapById, mapSuits } from "../src/maps";
import { applyDamage } from "../src/sim/damage/damage";
import { BUTTON } from "../src/sim/command";
import { modeById } from "../src/sim/teams/modes";
import { GameConsole } from "../src/ui/console/console";
import { Curtain } from "../src/ui/shell/curtain";
import { STAGE_REST } from "../src/ui/shell/feed";
import { menuGames } from "../src/ui/shell/games";
import { prepareShell } from "../src/ui/shell/open";
import { blow } from "./damage-fixtures";
import { FakeAudioContext, withFakeAudio } from "./fake-audio";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { fakeRenderer, pumpToIdle } from "./fake-gl";

let dom: FakeDom | null = null;
/** The page a test opened (ended after it: nothing of it stays in the process for the next test file). */
let opened: { readonly session: Session; readonly console: GameConsole } | null = null;

afterEach(() => {
  // The world that still runs ends too: its systems, and the debug helpers registered for it.
  if (opened?.session.started) opened.session.game.dispose();
  opened?.console.dispose();
  opened = null;
  dom?.restore();
  dom = null;
});

/** Let the event loop turn (what a weak reference kept alive for the job under way is let go). */
const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Everything a cycle is counted by. */
interface Count {
  readonly nodes: number;
  readonly pageListeners: number;
  readonly elementListeners: number;
  readonly gl: number;
  readonly audioLive: number;
  readonly audioSounding: number;
  readonly audioEndless: number;
  readonly simListeners: number;
  readonly debugTracks: number;
  /** Servers of the matches left that have not ended, and their links still open (none). */
  readonly serversRunning: number;
}

/** The server a game's match is stepped by (every game here goes through one: a replica's driver). */
function serverOf(game: Game): { readonly driver: ReplicaDriver; readonly server: MatchServer } {
  const driver = game.driver;
  if (!(driver instanceof ReplicaDriver) || !driver.server) throw new Error("a game that is not a replica of a server in the page");
  return { driver, server: driver.server as MatchServer };
}

/** The page: what main.ts makes, on the fakes. */
function page() {
  const d = (dom = installFakeDom("?manual&menu=1"));
  const { renderer, fake } = fakeRenderer({ eager: true });
  pumpToIdle(renderer);
  const input = new Input(d.document.getElementById("view") as unknown as HTMLElement);
  const audio = new AudioCore();
  audio.unlock();
  /** Games built so far (counted, not kept: nothing here may hold one). */
  const built = { games: 0 };
  /** Every match object ever made, held weakly, with what it is: games, their sims, states and maps, each shell, each HUD's root. */
  const made: { readonly kind: string; readonly ref: WeakRef<object> }[] = [];
  /** The games built since they were last looked at, each with its driver and its server (`running`: emptied there, so nothing is held). */
  const hosted: { game: Game; driver: ReplicaDriver; server: MatchServer }[] = [];
  const track = (kind: string, object: object): void => void made.push({ kind, ref: new WeakRef(object) });
  // The page's settings, live, as main.ts makes them (nothing remembered: the harness's page).
  const profile = new SettingsHost(new SettingsStore(null), { input, root: d.document.documentElement as unknown as PageRoot });
  profile.start();
  // The player's replays, as main.ts makes them on the harness's page: in memory — the last three kept by themselves.
  const tapes = new ReplayStore(new MemoryTapes(false), { bound: () => 3 });
  const shell = prepareShell(new URLSearchParams("menu=1&manual"), profile, undefined, tapes);
  const menu: MenuPort = {
    backdrop: (stage) => shell.backdrop(stage),
    open(game, play, restage) {
      const handle = shell.open(game, play, restage);
      track("shell", handle);
      track("shell root", d.document.getElementById("shell")!);
      return handle;
    },
  };
  const fatal: string[] = [];
  const session: Session = new Session({
    renderer,
    input,
    audio,
    menu,
    first: {},
    curtain: new Curtain(d.document.body as unknown as HTMLElement, { progress: () => session.progress(), still: true }),
    manual: true,
    profile,
    tapes: new TapeKeeper({ store: tapes, build: "test" }),
    onFatal: (message) => void fatal.push(message),
    onMatch: (game) => {
      built.games++;
      track("game", game);
      track("sim", game.sim);
      track("state", game.sim.state);
      track("map", game.sim.map);
      track("scope", game.scope);
      const { driver, server } = serverOf(game);
      track("server", server);
      track("server sim", server.sim);
      hosted.push({ game, driver, server });
      const hud = d.document.getElementById("ui")!.firstElementChild;
      if (hud) track("hud root", hud);
    },
  });
  // The page's console, as main.ts makes it: before the first world, for the page's life.
  const gameConsole = new GameConsole(d.document.body as unknown as HTMLElement, { env: pageEnv({ session, settings: profile, replays: tapes }), input, audio: () => audio, storage: null, still: true });
  /**
   * Of the games built since the last look, those that have ended whose server still runs, whose link is still open or
   * whose server's sim still has a listener: none may. (The game that runs now is not counted; the list is let go.)
   */
  const running = (): number => {
    const left = hosted.splice(0).filter((h) => h.game.disposed);
    return left.filter((h) => !h.server.ended || h.driver.linked || h.server.clients > 0 || h.server.sim.events.listeners > 0).length;
  };
  return { d, renderer, fake, input, audio, session, built, made, fatal, running, console: gameConsole, tapes };
}

type Page = ReturnType<typeof page>;

/** What the collector finds of the menu's world alone: its game and what hangs on it, its shell, and what it mounted in the match's layer. */
const ONE_WORLD = "game 1, hud root 1, map 1, scope 1, server 1, server sim 1, shell 1, shell root 1, sim 1, state 1";

/** The match objects the collector still finds, by kind, as print ("game 1, sim 1, …") — or how many of one kind. */
function aliveOf(p: Page): string;
function aliveOf(p: Page, kind: string): number;
function aliveOf(p: Page, kind?: string): string | number {
  const by = new Map<string, number>();
  for (const m of p.made) if (m.ref.deref() !== undefined) by.set(m.kind, (by.get(m.kind) ?? 0) + 1);
  if (kind !== undefined) return by.get(kind) ?? 0;
  return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k} ${n}`).join(", ");
}

/** A key pressed and let go, as the page's devices hear it. */
function key(p: Page, code: string): void {
  p.d.window.fire(fakeEvent("keydown", { code }));
  p.d.window.fire(fakeEvent("keyup", { code }));
}

/** Frames of the world that runs, drawn. */
function frames(p: Page, n: number): void {
  for (let i = 0; i < n; i++) {
    p.audio.ctx && (p.audio.ctx as unknown as FakeAudioContext).advance(1 / 30);
    p.session.game.advance(1 / 30);
  }
}

const click = (p: Page, selector: string): void => {
  const node = p.d.document.querySelector<FakeElement>(selector);
  if (!node) throw new Error(`nothing matches ${selector}`);
  node.click();
};

/**
 * The menu's own way to a match: Play, a game `game` rows down from the one in focus, its setup's map stepped `maps`
 * times on (round the grounds that game is offered: a heist has its level alone), Start — by the keyboard.
 */
function startFromMenu(p: Page, game: number, maps: number): void {
  const shell = DEBUG_EXT.shell!;
  const act = shell.act as (action: string) => void;
  const setup = (): { mode: string; map: string } => (shell.state as () => { setup: { mode: string; map: string } | null })().setup!;
  act("accept");
  for (let i = 0; i < game; i++) act("down");
  act("accept");
  // From Start, down wraps to the first row (the map); back up to Start afterwards.
  act("down");
  for (let i = 0; i < maps; i++) act("right");
  // Whatever it stepped to is a ground the game is played on.
  expect({ ...setup(), suits: mapSuits(mapById(setup().map), setup().mode) }).toEqual({ ...setup(), suits: true });
  act("up");
  key(p, "Enter");
}

/**
 * The console over whatever is up: brought down by its key, a line run in it, taken away — and nothing of it left in
 * the page (its lines are in the DOM only while it is up; the devices it held are let go).
 */
function useConsole(p: Page, line: string): void {
  key(p, "Backquote");
  expect([p.console.open, p.input.held]).toEqual([true, true]);
  (DEBUG_EXT.console!.run as (line: string) => void)(line);
  expect(p.d.document.querySelectorAll(".console-line").length).toBeGreaterThan(0);
  if (p.console.open) key(p, "Backquote");
  expect([p.console.open, p.input.held, p.d.document.querySelectorAll(".console-line").length]).toEqual([false, false, 0]);
}

/**
 * The menu's stage changed under it: Play, down the games to Heist — whose scene is the Depot's —, a moment's rest, and
 * a heist with nobody playing runs behind the menu; then back up the list and to the main level, and the yard is behind
 * it again. The menu itself is the same one throughout.
 */
function restage(p: Page): void {
  const shell = DEBUG_EXT.shell!;
  const act = shell.act as (action: string) => void;
  const state = (): { stage: string; focus: number } => (shell.state as () => { stage: string; focus: number })();
  const stage = (): string => state().stage;
  const root = p.d.document.getElementById("shell");
  const rest = Math.ceil(STAGE_REST * 30) + 2;
  const yard = p.session.game;
  const games = menuGames();
  const heist = games.findIndex((g) => g.id === "heist");
  act("accept");
  // (The list is where it was last left: down to Heist from there, and back to there afterwards.)
  const from = state().focus;
  for (let i = 0; i < games.length && state().focus !== heist; i++) act("down");
  expect(state().focus).toBe(heist);
  // Running down the list changes nothing: the stage waits for the focus to rest.
  frames(p, 3);
  expect([stage(), p.session.game === yard]).toEqual(["dust-yard", true]);
  frames(p, rest);
  const depot = p.session.game;
  expect([yard.disposed, depot.backdrop, depot.sim.map.data.def.id, depot.sim.state.mode.id, stage(), p.session.screen]).toEqual([true, true, "depot", "heist", "depot", "menu"]);
  expect(depot.sim.state.soldiers.filter((s) => s.isBot && s.team === 1).length).toBe(9);
  frames(p, 6);
  for (let i = 0; i < games.length && state().focus !== from; i++) act("up");
  act("back");
  frames(p, rest);
  expect([depot.disposed, p.session.game.sim.map.data.def.id, stage(), p.d.document.getElementById("shell") === root, p.fatal]).toEqual([true, "dust-yard", "dust-yard", true, []]);
}

/** The menu's state, as its debug helpers say it. */
const shellState = (): { focus: number; replays: boolean; level: string } => (DEBUG_EXT.shell!.state as () => { focus: number; replays: boolean; level: string })();

/**
 * The menu's Replays page: opened from the main list — unless the menu came up on it (a tape watched from it was left)
 * —, what it lists read from the store, and closed again, the main list's focus back on Play. `watch`: the newest tape
 * is watched from it first, its bar used, and left by the pause menu: the menu comes back on the page. True when one
 * was (there was one to watch).
 */
async function replaysPage(p: Page, watch: boolean): Promise<boolean> {
  // (The menu that is up now: a tape watched and left brings another.)
  const act = (action: string): void => (DEBUG_EXT.shell!.act as (action: string) => void)(action);
  const open = (): void => {
    if (shellState().replays) return;
    const at = [...p.d.document.querySelectorAll<FakeElement>(".shell-list--main .k-entry-label")].findIndex((n) => n.textContent === "Replays");
    expect(at).toBeGreaterThan(0);
    for (let i = shellState().focus; i < at; i++) act("down");
    act("accept");
  };
  const rows = (): number => p.d.document.querySelectorAll(".replays-row").length;
  open();
  await turn();
  const kept = (await p.tapes.list()).length;
  expect([shellState().replays, rows(), p.d.document.querySelector<FakeElement>(".replays-empty")?.hidden]).toEqual([true, kept, kept > 0]);
  const watched = watch && kept > 0;
  if (watched) {
    // (No game is held across a turn of the event loop here: what waits is counted, not kept.)
    const built = p.built.games;
    act("accept");
    for (let i = 0; i < 8 && p.built.games === built; i++) await turn();
    expect(p.built.games).toBe(built + 1);
    watchAndLeave(p);
    // The menu that follows a tape watched from the page opens on the page.
    await turn();
    expect([shellState().replays, rows()]).toEqual([true, kept]);
  }
  act("back");
  expect([shellState().replays, shellState().level]).toEqual([false, "main"]);
  for (let i = shellState().focus; i > 0; i--) act("up");
  return watched;
}

/** The tape that plays, watched a moment — the free camera, twice as fast — and left by its pause menu. */
function watchAndLeave(p: Page): void {
  const replay = p.session.game;
  expect([replay.watch !== undefined, p.session.replaying, p.session.screen, p.fatal]).toEqual([true, true, "playing", []]);
  frames(p, 4);
  key(p, "KeyF");
  key(p, "KeyE");
  frames(p, 4);
  expect([replay.watch!.follow, replay.watch!.speed, replay.watch!.at > 0]).toEqual([-1, 2, true]);
  key(p, "Escape");
  frames(p, 2);
  click(p, '[data-ui="pause"] [data-action="leave"]');
  expect([replay.disposed, replay.sim.events.listeners, p.session.screen]).toEqual([true, 0, "menu"]);
}

/**
 * A match that ended, watched again from its results: its replay in its place, the viewer's bar driven by its keys and
 * by the pointer, its head put at its end — where a replay offers itself again, a match like it, and the way out —
 * and left for the menu. Returns the replay's game.
 */
function watchAgain(p: Page, played: Game): Game {
  click(p, '[data-ui="mode-actions"] [data-action="watch"]');
  const replay = p.session.game;
  const port = replay.watch!;
  expect([played.disposed, played.sim.events.listeners, replay === played, port !== undefined, p.session.replaying, p.session.screen, p.fatal]).toEqual([true, 0, false, true, true, "playing", []]);
  expect(p.d.document.getElementById("ui")!.classList.contains("is-watching")).toBe(true);
  frames(p, 4);
  const follows = port.players().map((r) => r.id);
  key(p, "Space");
  expect(port.held).toBe(true);
  key(p, "Space");
  key(p, "KeyE");
  key(p, "Digit2");
  expect([port.held, port.speed, port.follow]).toEqual([false, 2, follows[1]!]);
  // The pointer: the list of whom to follow, and a row of it.
  click(p, ".spectate-follow");
  expect(p.d.document.querySelector<FakeElement>(".spectate-list")?.hidden).toBe(false);
  click(p, ".spectate-rows .spectate-row");
  expect([port.follow, p.d.document.querySelector<FakeElement>(".spectate-list")?.hidden]).toEqual([follows[0]!, true]);
  // The free camera: nobody's HUD.
  key(p, "KeyF");
  frames(p, 2);
  expect([port.follow, p.d.document.getElementById("ui")!.classList.contains("is-free")]).toEqual([-1, true]);
  key(p, "KeyF");
  // Its head at its end: the replay's own results.
  key(p, "End");
  for (let i = 0; i < 400 && (port.seeking !== null || p.session.screen !== "results"); i++) frames(p, 1);
  // (The HUD hears of it in the frame after the session does.)
  frames(p, 2);
  expect([port.at, port.length, port.differsAt, p.session.screen]).toEqual([port.length!, port.length, -1, "results"]);
  expect([...p.d.document.querySelectorAll<FakeElement>('[data-ui="mode-actions"] .mode-action')].map((b) => b.textContent)).toEqual(["Watch again", "Play again", "Main menu"]);
  click(p, '[data-ui="mode-actions"] [data-action="leave"]');
  expect([replay.disposed, p.d.document.getElementById("ui")!.classList.contains("is-watching"), p.d.document.querySelector(".spectate")]).toEqual([true, false, null]);
  return replay;
}

/** How a match is left for the menu, in turn: what the page offers. */
const WAYS_OUT = ["pause", "restart-then-pause", "results", "another-mode-then-pause", "another-map-then-pause"] as const;

/** Play the match a moment and leave it for the menu, by this cycle's way out. Returns what still listens on the sim of the match left (nothing may). */
function leave(p: Page, cycle: number): number {
  const ended = play(p, cycle);
  return ended.sim.events.listeners;
}

/** Returns the game that was left for the menu. */
function play(p: Page, cycle: number): Game {
  expect([p.fatal, p.session.screen]).toEqual([[], "playing"]);
  const game = p.session.game;
  game.forced = { buttons: BUTTON.Fire };
  frames(p, 5);
  // The console over the match: a tool run in it (an action through the match's own dispatch), and it is gone again.
  if (cycle % 2 === 0) useConsole(p, "give ak47");
  const way = WAYS_OUT[cycle % WAYS_OUT.length]!;
  const pauseAndLeave = (): Game => {
    const last = p.session.game;
    key(p, "Escape");
    frames(p, 2);
    expect(p.session.screen).toBe("paused");
    // The pause menu says where the player is and what is played there.
    const said = (part: string): string => p.d.document.querySelector<FakeElement>(`[data-ui="pause"] [data-ui="${part}"]`)!.textContent;
    expect([said("map-name"), said("mode-name")]).toEqual([last.sim.map.data.def.name, modeById(last.sim.state.mode.id).name]);
    // The frame it paused on is held by the post chain, and the HUD — drawn over it — has stepped back.
    const hud = p.d.document.getElementById("ui")!;
    expect([last.post.hold, hud.classList.contains("has-screen"), hud.classList.contains("has-result")]).toEqual([1, true, false]);
    click(p, '[data-ui="pause"] [data-action="leave"]');
    expect(last.disposed).toBe(true);
    return last;
  };
  if (way === "restart-then-pause") {
    key(p, "Escape");
    frames(p, 2);
    click(p, '[data-ui="pause"] [data-action="restart"]');
    expect(p.session.game).not.toBe(game);
    frames(p, 4);
  } else if (way === "another-mode-then-pause") {
    key(p, "F1");
    frames(p, 2);
    click(p, p.session.game.sim.state.mode.id === "dm" ? '[data-control="play-tdm"]' : '[data-control="play-dm"]');
    expect(p.session.game).not.toBe(game);
    frames(p, 4);
  } else if (way === "another-map-then-pause") {
    key(p, "F1");
    frames(p, 2);
    // Another of the grounds the match's mode is played on: the panel offers no other. (A heist has its level alone:
    // another mode takes the match's place then.)
    const here = p.session.game.sim.map.data.def.id;
    const other = ["dust-yard", "dust-valley"].find((id) => id !== here && Boolean(p.d.document.querySelector(`[data-control="ground-${id}"]`)));
    click(p, other ? `[data-control="ground-${other}"]` : '[data-control="play-tdm"]');
    expect(p.session.game).not.toBe(game);
    frames(p, 4);
  } else if (way === "results") {
    // The match ends (its plan asks for one point), and its results offer the way back. Every other time it is played
    // to that point by its bots, no hand on its state: its tape is whole, and it is watched again from its results.
    const watched = Math.floor(cycle / WAYS_OUT.length) % 2 === 1;
    if (watched) for (let i = 0; i < 2400 && !game.matchOver; i++) frames(p, 1);
    else {
      const victim = game.sim.state.soldiers.find((s) => s.id !== game.localId && s.alive)!;
      // (A blow dealt by hand: to the sim that is stepped, the server's — a match written by hand has no tape.)
      applyDamage(game.authority, victim.id, blow({ damage: 500, attackerId: game.localId }));
    }
    frames(p, 4);
    expect([game.matchOver, p.session.screen]).toEqual([true, "results"]);
    expect(p.d.document.querySelector<FakeElement>('[data-ui="mode-actions"]')?.hidden).toBe(false);
    // Behind a result at the centre the frame is held, the HUD stepped back (a caption under the scene holds nothing).
    const held = game.post.hold ?? 0;
    const caption = p.d.document.querySelector<FakeElement>('[data-ui="mode-banner"]')?.dataset.look === "caption";
    expect([held, p.d.document.getElementById("ui")!.classList.contains("has-result")]).toEqual(caption ? [0, false] : [1, true]);
    // Play again has the focus (Enter plays again), whichever came first: the way on, or the banner it stands under.
    expect(p.d.document.activeElement.dataset.action).toBe("again");
    // A tape that is whole is offered beside Play again, and watched; a match written by hand has none, and none is offered.
    expect([...p.d.document.querySelectorAll<FakeElement>('[data-ui="mode-actions"] .mode-action')].map((b) => b.dataset.action)).toEqual(watched ? ["again", "watch", "leave"] : ["again", "leave"]);
    if (watched) return watchAgain(p, game);
    click(p, '[data-ui="mode-actions"] [data-action="leave"]');
    expect(game.disposed).toBe(true);
    return game;
  }
  return pauseAndLeave();
}

describe("no leaks", () => {
  test(
    "twenty matches started and left, the backdrop in between: listeners, DOM nodes, GL objects, audio nodes and the heap's match objects do not grow from the second cycle on",
    async () => {
      await withFakeAudio(async () => {
        const p = (opened = page());
        p.session.boot();
        expect([p.session.screen, p.fatal]).toEqual(["menu", []]);
        const ctx = FakeAudioContext.made[0]!;
        // Plans the menu does not make itself (a test's map, a mode on a ground it is not offered) and the heist's own …
        const direct: readonly MatchPlan[] = [{ mode: "heist" }, { map: mapById("test-yard") }, { map: mapById("test-annex"), mode: "dm" }, { map: mapById("depot"), mode: "heist" }];
        // … and matches that end at their first point, for the results' way back.
        const short: readonly MatchPlan[] = [
          { map: mapById("dust-valley"), mode: "tdm" },
          { map: mapById("test-yard"), mode: "dm" },
          { map: mapById("depot"), mode: "tdm" },
          { map: mapById("dust-yard"), mode: "dm" },
        ];
        const counts: Count[] = [];
        /** Games the collector still finds after each cycle (of all those made so far). */
        const alive: number[] = [];
        const worlds: string[] = [];
        /** The cycles in which a tape was watched from the Replays page: two worlds more — the replay, and the menu after it. */
        const taped = new Set<number>();
        for (let cycle = 0; cycle < 20; cycle++) {
          // The menu a moment: its backdrop runs, the camera drifts, the guards walk.
          frames(p, 3);
          // Its Replays page, opened and closed — and, now and then, a tape watched from it and left.
          if (await replaysPage(p, cycle % 4 === 3)) taped.add(cycle);
          // Every third time the menu's stage is changed under it and back, and the console is used over the menu.
          if (cycle % 3 === 0) restage(p);
          if (cycle % 3 === 1) useConsole(p, "find fog");
          // Start: through the menu's own keys (its games, a map stepped), or a plan handed to the session.
          const quick = { spawnProtection: 0, settings: { botsAi: true } };
          if (WAYS_OUT[cycle % WAYS_OUT.length] === "results") p.session.play({ ...short[Math.floor(cycle / WAYS_OUT.length) % short.length]!, modeOptions: { scoreLimit: 1 }, ...quick });
          else if (cycle % 2 === 0) startFromMenu(p, (cycle / 2) % 3, cycle % 4 === 0 ? 0 : 1);
          else p.session.play({ ...direct[((cycle - 1) / 2) % direct.length]!, ...quick });
          worlds.push(`${p.session.game.sim.state.mode.id}@${p.session.game.sim.map.data.def.id}`);
          const simListeners = leave(p, cycle);
          expect([p.session.screen, p.session.game.backdrop, p.fatal]).toEqual(["menu", true, []]);
          // Counted here, back at the menu, before its backdrop has made a sound (the UI's own short sounds aside:
          // they play on the engine's bus, and are the browser's to collect once they have rung out).
          const audio = ctx.census(p.audio.ui);
          const page = p.d.census();
          // (The fake GL's own record of every call is the test's to drop: its count of live objects stays.)
          p.fake.calls.length = 0;
          await turn();
          Bun.gc(true);
          await turn();
          counts.push({
            nodes: page.nodes,
            pageListeners: page.page,
            elementListeners: page.elements,
            gl: p.fake.objects().total,
            audioLive: audio.live,
            audioSounding: audio.sounding,
            audioEndless: audio.endless,
            simListeners,
            debugTracks: Object.keys(DEBUG_EXT).length,
            serversRunning: p.running(),
          });
          // What the collector still finds of the games made so far: the one that runs and — it scans the stack as it
          // finds it — the last one or two a stale word may still point at. A cycle that made more worlds than most
          // (the menu's stage changed and back, a tape watched and left) is given a few turns more to let them go.
          let found = aliveOf(p, "game");
          for (let i = 0; i < 6 && found > 3; i++) {
            await turn();
            Bun.gc(true);
            await turn();
            found = aliveOf(p, "game");
          }
          alive.push(found);
          await turn();
        }
        // Different maps and modes, and every way out, were exercised.
        expect(new Set(worlds).size).toBeGreaterThanOrEqual(8);
        expect([...new Set(worlds.map((w) => w.split("@")[1]))].sort()).toEqual(["depot", "dust-strike", "dust-valley", "dust-yard", "test-annex", "test-yard"]);
        // (Four modes at the least: which the menu's keys land on moves with the length of its list of games.)
        expect(new Set(worlds.map((w) => w.split("@")[0])).size).toBeGreaterThanOrEqual(4);
        // Twenty matches and their backdrops, and those made by a restart or a change of mode or map on the way.
        expect(p.built.games).toBeGreaterThanOrEqual(41 + 12);
        expect(p.made.length).toBeGreaterThan(400);
        // From the second cycle on, nothing has grown: every count is the second cycle's.
        const second = counts[1]!;
        for (const [i, c] of counts.entries()) if (i >= 1) expect({ cycle: i + 1, ...c }).toEqual({ cycle: i + 1, ...second });
        // And what is left is one world's worth: the menu's backdrop that runs now. Every match that was left took its
        // server and its link with it.
        expect([second.simListeners, second.audioSounding, second.audioEndless, second.serversRunning]).toEqual([0, 0, 0, 0]);
        // The heap: of every game made, the collector finds the one that runs — and at most the one or two before it,
        // which a stale word on the stack may hold a turn longer (it scans the stack as it finds it). Never more as
        // the cycles go by; and given a few turns, exactly one world is left: the menu's backdrop, its shell, and
        // what it put in the match's layer.
        // (A cycle that changed the menu's stage and back made two games more, inside the frames of the ones before
        // them: those may be found a turn longer too — as the two a tape watched from the Replays page makes, the
        // replay and the menu that follows it.)
        expect(taped.size).toBeGreaterThanOrEqual(2);
        expect(Math.max(...alive.slice(1))).toBeLessThanOrEqual(5);
        expect(Math.max(...alive.filter((_, cycle) => cycle % 3 !== 0))).toBeLessThanOrEqual(3);
        let left = aliveOf(p);
        for (let i = 0; i < 20 && left !== ONE_WORLD; i++) {
          await turn();
          Bun.gc(true);
          await turn();
          left = aliveOf(p);
        }
        expect(left).toBe(ONE_WORLD);
        expect(second.pageListeners).toBeLessThan(24);
      });
    },
    120_000,
  );
});
