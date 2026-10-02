/**
 * window.__scrim — the debug API the shot harness and the console drive.
 * `?manual` pages never start the real-time loop: time only moves through
 * debugStep(), so screenshots are deterministic. `?live` runs the loop.
 *
 * It is the page's, not a match's: when the page starts another match or
 * goes back to its menu (client/session), `game` and everything here follow
 * the match that runs now.
 *
 * It is the operator's hand on the match, so the sim it reaches is the one
 * that is stepped — the page's server's, through the game's debug channel
 * (client/debug-channel.ts: `Game.debug`, `Game.authority`), not the replica
 * the game shows: `__scrim.game.sim` reads the truth — a bot's mind, the
 * bodies the player cannot see — and what a scenario writes there (a soldier
 * added, a field set by hand, `sim.step` wrapped) lands in the match. The
 * game's own picture follows at once where the API can tell (its own calls,
 * a helper of `__scrim.ext`, the next step or frame): `Game.sync`. A game
 * with no channel (a guest's; a server elsewhere) shows the API its own sim:
 * what its client was sent.
 */
import { BUTTON, type Command } from "../sim/command";
import { debugAction, type ItemFields } from "../sim/debug-ops";
import { categoryIndex, held, pickOf, type ItemInstance } from "../sim/items/inventory";
import { DEBUG_EXT, type DebugHelpers } from "./debug-ext";
import type { CameraOverride } from "./camera";
import type { Sim } from "../sim/sim";
import type { Game } from "./game";
import { TIME_PRESETS, type TimePreset } from "./sky";
import type { BootReport } from "./boot/timeline";
import type { Screen } from "./session/machine";

export interface ScrimDebug {
  /** The match that runs now (the menu's backdrop while the menu is up); its `sim` is the sim that is stepped (see the header). */
  readonly game: Game;
  /** Button bits for `hold` / `debugStep` commands, e.g. { buttons: __scrim.BUTTON.Fire }. */
  readonly BUTTON: typeof BUTTON;
  /** Per-track helpers registered with registerDebug() (client/debug-ext.ts). */
  readonly ext: Readonly<Record<string, DebugHelpers>>;
  /** True once every shader is built and the match that runs has drawn (false again while another is being made). */
  readonly ready: boolean;
  /** What is on screen (client/session/machine.ts): boot, menu, loading, playing, paused, results — or halted. */
  readonly screen: Screen;
  /** The boot report (client/boot/timeline.ts): steps, program builds, long tasks, memory; null without one. */
  readonly boot: BootReport | null;
  /** Advance `seconds` of real time at `fps` frames per second, forcing command fields, then render. */
  debugStep(seconds: number, fps?: number, command?: Partial<Command>): void;
  /** Hold command fields for every following tick (live mode), or clear with null. */
  hold(command: Partial<Command> | null): void;
  teleport(x: number, y: number, id?: number): void;
  /** Aim the local player at a world point (null: back to the cursor). */
  setAim(x: number | null, y?: number): void;
  /** Pin camera fields (x, y, viewHeight, height), or null to follow again. */
  camera(overrides: CameraOverride | null): void;
  /** Sandbox restart (ClientContext.restart). */
  restart(): void;
  /** Hours (0..24) or a preset name. */
  timeOfDay(t: number | TimePreset): void;
  /** 1, 0.5 or 0.25. */
  slowMotion(scale: number): void;
  /** JSON dump of the sim state (and the camera). */
  dump(): string;
  /** Short summary of a soldier (default: the local player). */
  soldier(id?: number): { id: number; x: number; y: number; vx: number; vy: number; aim: number; alive: boolean } | null;
  // Items (foundation P3b: the inventory, sim/items/inventory.ts) — the scenario kits' shortcuts, never play: no
  // event, nothing drops. `id` defaults to the local player; `fields` sets the instance's magazine, reserve or count.
  /** Put `item` in hand at once, drawn and ready (a fresh one in its category; a belt's kind carried is raised as it is). */
  arm(item: string, fields?: ItemFields, id?: number): ItemInstance | null;
  /** Put a fresh `item` in its category, the hands left alone (unless it took the place of what was in them). */
  stow(item: string, fields?: ItemFields, id?: number): ItemInstance | null;
  /** Hold the carried `item` at once, the timers untouched (a belt's other kind: what setting `grenadeKind` did). */
  pick(item: string, id?: number): ItemInstance | null;
  /** What a soldier holds: the item, its category (`Command.slot`) and its instance (null: nothing). */
  held(id?: number): { item: string; category: number; instance: ItemInstance } | null;
  /** The item a soldier's category holds (its pick: what its key raises; the instance itself), or null. */
  carried(category: number, id?: number): ItemInstance | null;
}

export type { ItemFields };

/** Soldier `id`'s carried item `uid` (what a kit shortcut answers: the instance itself, for the scenario to read), or null. */
const carriedItem = (sim: Sim, id: number, uid: unknown): ItemInstance | null => sim.soldier(id)?.items.find((it) => it.uid === uid) ?? null;

/**
 * The sim that is stepped, through the game's debug channel (client/debug-channel.ts: the page's server's, there for
 * the operator of a match stepped in the page) — or, where there is none (a guest's game; a server elsewhere), the
 * game's own sim: what its client was sent, and nothing of the server's own. `writing`: it is handed out (the scenario
 * may write to it, and the game then looks for what changed every frame); false: read here.
 */
const truthOf = (game: Game, writing = true): Sim => game.debug?.sim(writing) ?? game.sim;

const FACES = new WeakMap<Game, Game>();

/**
 * The game as the API hands it out (`__scrim.game`): itself — its methods run on it, what is set is set on it —
 * except that its `sim` is the sim that is stepped (see the header). Whatever is reached through it first shows the
 * game what was written to that sim since: an action or an event at any touch, a field written by hand before a
 * method runs.
 */
function faceOf(game: Game): Game {
  let face = FACES.get(game);
  if (!face) {
    face = new Proxy(game, {
      get(target, key) {
        target.sync(false);
        if (key === "sim") return truthOf(target);
        const value: unknown = Reflect.get(target, key, target);
        if (typeof value !== "function") return value;
        target.sync();
        return (value as (...args: unknown[]) => unknown).bind(target);
      },
      set: (target, key, value) => Reflect.set(target, key, value, target),
    });
    FACES.set(game, face);
  }
  return face;
}

/** What the API reads of the page's session: the screen it is on (a game on its own is always being played). */
export interface DebugSession {
  readonly screen: Screen;
  /** A world has been made (absent: there is one). False on a page that opened with a server's address, until that server's match is there. */
  readonly started?: boolean;
}

/** `current`: the game, or how to find the one that runs now (the session's). */
export function createDebugApi(current: Game | (() => Game), boot?: () => BootReport, session?: DebugSession): ScrimDebug {
  const now = typeof current === "function" ? current : () => current;
  const screen = (): Screen => session?.screen ?? "playing";
  /** The game, shown what was written to the stepped sim since (a scenario's poke before this call). */
  const shown = (): Game => {
    const game = now();
    game.sync();
    return game;
  };
  const api: ScrimDebug = {
    get game() {
      return faceOf(now());
    },
    BUTTON,
    get ext() {
      // A helper reads the game's own picture: it is the match's as it stands. (With no game yet, the page's own
      // helpers are there all the same: `ext.server` says how the join goes.)
      if (session?.started !== false) now().sync();
      return DEBUG_EXT;
    },
    get ready() {
      const s = screen();
      // (While a server is asked for its match, or would not have it, there may be no game at all yet.)
      if (s === "boot" || s === "loading" || s === "connecting" || s === "failed") return false;
      return now().ready;
    },
    get screen() {
      return screen();
    },
    get boot() {
      return boot ? boot() : null;
    },
    debugStep(seconds, fps = 60, command) {
      const game = now();
      const frames = Math.max(1, Math.round(seconds * fps));
      const before = game.forced;
      if (command) game.forced = { ...before, ...command };
      try {
        // (A step may end the match — the menu's Start, a restart: the rest of it is the next match's.)
        for (let i = 0; i < frames; i++) now().advance(1 / fps, false);
      } finally {
        game.forced = before;
      }
      now().render();
    },
    hold(command) {
      now().forced = command;
    },
    teleport(x, y, id) {
      shown().teleport(x, y, id);
    },
    setAim(x, y) {
      now().aimOverride = x === null ? null : { x, y: y ?? 0 };
    },
    camera(overrides) {
      now().cameraOverride = overrides;
    },
    restart() {
      // No fade to black: scenario stills right after a restart stay deterministic.
      shown().restart(false);
    },
    timeOfDay(t) {
      now().settings.timeOfDay = typeof t === "number" ? t : TIME_PRESETS[t];
    },
    slowMotion(scale) {
      now().settings.slowMotion = scale === 0.5 || scale === 0.25 ? scale : 1;
      now().applySettings();
    },
    dump() {
      const game = shown();
      return JSON.stringify({ state: truthOf(game, false).state, camera: game.camera.view(), aim: game.aim });
    },
    soldier(id = shown().localId) {
      const s = truthOf(now(), false).soldier(id);
      if (!s) return null;
      return { id: s.id, x: s.x, y: s.y, vx: s.vx, vy: s.vy, aim: s.aim, alive: s.alive };
    },
    // The kit shortcuts are debug operations of the sim (sim/debug-ops.ts), dispatched like any action; what they
    // answer is the instance in the stepped sim (a scenario may read it, and set a field of it).
    arm(item, fields, id = shown().localId) {
      const game = shown();
      return carriedItem(truthOf(game), id, game.dispatch(debugAction("kit.arm", id, item, fields ?? null)));
    },
    stow(item, fields, id = shown().localId) {
      const game = shown();
      return carriedItem(truthOf(game), id, game.dispatch(debugAction("kit.stow", id, item, fields ?? null)));
    },
    pick(item, id = shown().localId) {
      const game = shown();
      return carriedItem(truthOf(game), id, game.dispatch(debugAction("kit.pick", id, item)));
    },
    held(id = shown().localId) {
      const s = truthOf(now()).soldier(id);
      const it = s ? held(s) : null;
      return it ? { item: it.def, category: categoryIndex(it.def), instance: it } : null;
    },
    carried(category, id = shown().localId) {
      const s = truthOf(now()).soldier(id);
      return s ? pickOf(s, category, { infiniteAmmo: true }) : null;
    },
  };
  return api;
}
