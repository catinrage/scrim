/**
 * A headless session for tests (not a test file itself): the real `Session`
 * (client/session) and the real games it builds, over the fake renderer and
 * an idle input, with a curtain and a menu that only remember what they were
 * asked. No DOM, no WebGL, no audio device.
 *
 * `live` sessions run their games' own frame loop on a manual
 * requestAnimationFrame (`frames`); `manual` ones (the shot harness's page)
 * never start a clock.
 */
import { backdropOptions } from "../src/client/backdrop/director";
import type { Game } from "../src/client/game";
import { MENU_STAGE, STAGES } from "../src/client/looks/backdrops";
import { Session, type CurtainPort, type FencePort, type JoinPort, type MenuPort, type SessionOptions } from "../src/client/session/session";
import type { MatchPlan, WorldLabel } from "../src/client/session/spec";
import type { SettingsHost } from "../src/client/config/host";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { AudioCore } from "../src/audio/engine";
import type { Renderer } from "../src/render/renderer";
import { fakeGameRenderer, ScriptedInput, type FakeRenderer } from "./game-fixtures";

/** A curtain that remembers: what it was closed for, and whether it is down. */
export interface FakeCurtain extends CurtainPort {
  /** Every label it was closed with, in order. */
  readonly labels: WorldLabel[];
  down: boolean;
  opens: number;
  /** Hold a closing until the test lets it finish (`finish`): what a real curtain's 320 ms are. */
  hold: boolean;
  /** Let a held closing finish. */
  finish(): void;
}

export function fakeCurtain(): FakeCurtain {
  let pending: (() => void) | null = null;
  const curtain: FakeCurtain = {
    labels: [],
    down: false,
    opens: 0,
    hold: false,
    close(label, done) {
      curtain.labels.push(label);
      const finish = (): void => {
        curtain.down = true;
        done();
      };
      if (curtain.hold) pending = finish;
      else finish();
    },
    finish() {
      const run = pending;
      pending = null;
      run?.();
    },
    open(then) {
      curtain.opens++;
      curtain.down = false;
      then();
    },
  };
  return curtain;
}

/** The GPU's word, as the test gives it: `done` says whether what was marked is drawn. */
export interface FakeFence extends FencePort {
  /** How often a frame was marked. */
  marks: number;
  /** How often it was asked. */
  asked: number;
  done: boolean;
}

export function fakeFence(): FakeFence {
  return {
    marks: 0,
    asked: 0,
    done: false,
    mark() {
      this.marks++;
    },
    get passed() {
      this.asked++;
      return this.done;
    },
  };
}

/** A menu that remembers: the games it was opened on, how often it came in and left, and the way it starts a match. */
export interface FakeMenu extends MenuPort {
  readonly opened: Game[];
  entered: number;
  left: number;
  /** The games it was handed as its stage changed under it, and how often it was left without one in between. */
  readonly staged: Game[];
  unstaged: number;
  /** Start a match, as the menu's Start would (the session's `play`, handed over as the menu was last opened). */
  start(plan: MatchPlan): void;
  /** Ask for another stage behind the menu, as the menu would (the session's `restage`): a map's id. */
  restage(stage: string): boolean;
}

export function fakeMenu(): FakeMenu {
  let play: ((plan: MatchPlan) => void) | null = null;
  let another: ((stage: string) => boolean) | null = null;
  const menu: FakeMenu = {
    opened: [],
    entered: 0,
    left: 0,
    staged: [],
    unstaged: 0,
    backdrop: (stage) => backdropOptions(STAGES[stage ?? ""] ?? MENU_STAGE, DEFAULT_SETTINGS),
    open(game, how, restage) {
      menu.opened.push(game);
      play = how;
      another = restage ?? null;
      return { enter: () => void menu.entered++, leave: () => void menu.left++, unstage: () => void menu.unstaged++, stage: (next) => void menu.staged.push(next) };
    },
    start(plan) {
      if (!play) throw new Error("the menu was never opened");
      play(plan);
    },
    restage(stage) {
      if (!another) throw new Error("the menu was never opened");
      return another(stage);
    },
  };
  return menu;
}

/** A manual requestAnimationFrame: `frames(n)` runs the pending callbacks n times, 16 ms apart. */
export interface ManualRaf {
  frames(n?: number): void;
  readonly pending: number;
  /** Put the page's own back (gone again when there was none). */
  restore(): void;
}

export function manualRaf(): ManualRaf {
  type Raf = (cb: (now: number) => void) => number;
  const g = globalThis as unknown as { requestAnimationFrame?: Raf };
  const real = g.requestAnimationFrame;
  let queue: ((now: number) => void)[] = [];
  let now = 0;
  g.requestAnimationFrame = (cb) => queue.push(cb);
  return {
    frames(n = 1) {
      for (let i = 0; i < n; i++) {
        now += 16;
        const run = queue;
        queue = [];
        for (const cb of run) cb(now);
      }
    },
    get pending() {
      return queue.length;
    },
    restore() {
      if (real === undefined) delete g.requestAnimationFrame;
      else g.requestAnimationFrame = real;
    },
  };
}

export interface HeadlessSession {
  readonly session: Session;
  readonly renderer: FakeRenderer;
  readonly input: ScriptedInput;
  readonly curtain: FakeCurtain;
  readonly menu: FakeMenu | null;
  readonly audio: AudioCore;
  /** What the page was told: every fatal, every first whole frame (`true`: the page's first), every game built. */
  readonly fatal: string[];
  readonly ready: boolean[];
  readonly games: Game[];
}

export interface HeadlessSessionOptions {
  /** The page has a main menu. */
  menu?: boolean;
  /** The page opens on its menu (default) — or, false, on the match its address names, the menu a way back from it. */
  menuFirst?: boolean;
  /** The match the page opens when it does not open on the menu. */
  first?: MatchPlan;
  /** The shot harness's page: no clock (default true: a test steps its games itself). */
  manual?: boolean;
  /** The GPU's word on a world's first frame (none: the curtain lifts as soon as the frame is asked for). */
  fence?: FencePort;
  /** Are the shaders being prepared for the first time on this machine (none: not known)? */
  firstShaders?: () => boolean;
  /** How the session joins a server elsewhere (none: it joins none). */
  join?: JoinPort;
  /** The page's settings, live (none: each game reads the page's storage itself). */
  profile?: SettingsHost;
  /** Hears what the player is told as it is put back at the menu (the game it was a guest of went with its host). */
  notice?: SessionOptions["notice"];
  /** The player's replays (none: the session keeps no tapes). */
  tapes?: SessionOptions["tapes"];
}

/** The sessions made and not ended yet (`endSessions`). */
const running: HeadlessSession[] = [];

/**
 * End the worlds of every session made since the last call (a test file's `afterEach`): nothing of a test's sessions
 * stays in the process for the next file — its games' systems, the debug helpers registered for them.
 */
export function endSessions(): void {
  for (const h of running.splice(0)) for (const game of h.games) game.dispose();
}

/** A session, not booted yet. Its matches fight at once (no spawn protection), as a headless game's do. */
export function headlessSession(opts: HeadlessSessionOptions = {}): HeadlessSession {
  const renderer = fakeGameRenderer();
  const input = new ScriptedInput();
  const curtain = fakeCurtain();
  const menu = opts.menu ? fakeMenu() : null;
  const audio = new AudioCore();
  const fatal: string[] = [];
  const ready: boolean[] = [];
  const games: Game[] = [];
  const options: SessionOptions = {
    renderer: renderer as unknown as Renderer,
    input,
    audio,
    menu,
    ...(opts.menuFirst === undefined ? {} : { menuFirst: opts.menuFirst }),
    first: { spawnProtection: 0, ...opts.first },
    curtain,
    ...(opts.fence ? { fence: opts.fence } : {}),
    ...(opts.firstShaders ? { firstShaders: opts.firstShaders } : {}),
    ...(opts.join ? { join: opts.join } : {}),
    ...(opts.profile ? { profile: opts.profile } : {}),
    ...(opts.notice ? { notice: opts.notice } : {}),
    ...(opts.tapes ? { tapes: opts.tapes } : {}),
    manual: opts.manual ?? true,
    onFatal: (message) => void fatal.push(message),
    onReady: (first) => void ready.push(first),
    onMatch: (game) => void games.push(game),
  };
  const made: HeadlessSession = { session: new Session(options), renderer, input, curtain, menu, audio, fatal, ready, games };
  running.push(made);
  return made;
}
