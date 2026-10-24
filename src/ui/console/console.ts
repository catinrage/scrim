/**
 * The page's console (docs/plan/milestones/shell.md SH.5): the backquote key
 * brings it down over anything — the main menu, a match, its pause menu, the
 * settings — and takes it away again. This is the glue: the core runs the
 * lines (client/console/core.ts), the model keeps the line being typed
 * (model.ts), the view prints (view.ts) — and the devices are here.
 *
 * **While it is up the page under it gets nothing:** the keys are heard
 * here first (in the capture phase, at the window) and stop here; the game's
 * devices are held (`Input.hold`: what was down comes up, and no key, button,
 * notch or stick presses anything), every screen's own are held (`holdNav`:
 * ui/kit/nav.ts), and a veil takes the pointer. Key releases go through, so
 * whatever was held as it came down is let go.
 *
 * The line is a real text field, so typing, the caret, a selection and a
 * paste are the browser's; the keys with a meaning of their own — Enter, Tab,
 * the arrows, Page Up and Down, Escape, the backquote — are taken before it
 * sees them. A gamepad cannot type, and need not: its B closes the console.
 *
 * It is the page's (src/main.ts makes one for the page's life), not a
 * match's: its scrollback and its history go from one match to the next.
 * Away, it holds nothing of the page: no device, no line in the DOM.
 */
import type { AudioCore } from "../../audio/engine";
import { ConsoleCore, ConsoleHistory, GAME_LOG, standing, type ConsoleEnv, type ConsoleLog } from "../../client/console";
import type { SettingStorage } from "../../client/config/store";
import { registerDebug } from "../../client/debug-ext";
import type { ListenTarget } from "../../core/scope";
import { firstPad, holdNav } from "../kit/nav";
import { UiSounds } from "../kit/sounds";
import { ghostText, initialConsole, listShown, reduce, type ConsoleAction, type ConsoleState, type ModelDeps } from "./model";
import { ConsoleView } from "./view";

/** The key that brings the console down and takes it away (a KeyboardEvent's `code`). */
export const CONSOLE_KEY = "Backquote";
/** A gamepad's B (the standard mapping): it closes the console. */
const PAD_BACK = 1;
/** The panel is away this long after it began to go (ui/css/console.css): its lines leave the page then. */
const AWAY_MS = 300;
/** Function keys a browser acts on by itself, kept from it while the console has the keys (F5, F11 and F12 stay the app's). */
const BROWSER_KEYS: ReadonlySet<string> = new Set(["F1", "F2", "F3", "F4", "F6", "F7", "F8", "F9", "F10"]);

/** What holds the game's devices for the console (core/input.ts `Input.hold`). */
export interface HeldInput {
  hold(): () => void;
}

export interface GameConsoleOptions {
  /** What the console's commands reach (client/console/env.ts). */
  readonly env: ConsoleEnv;
  /** The game's input devices: held while the console is up. Absent: nothing to hold (a test's). */
  readonly input?: HeldInput | null;
  /** The page's audio engine: the kit's sounds play through it. */
  readonly audio?: () => AudioCore | null;
  /** Where the history is kept (null: nowhere — the shot harness's page). */
  readonly storage?: SettingStorage | null;
  /** The shot harness's page: nothing animates, nothing waits. */
  readonly still?: boolean;
  /** The scrollback it shows and writes to (default: the page's, `GAME_LOG`). */
  readonly log?: ConsoleLog;
  /** What it hears the keys on (the window). */
  readonly target?: ListenTarget | null;
  // appended (the itch.io demo: core/demo-gate.ts)
  /** False: its key does not bring it down (the demo); bound keys still run their lines through it. Default: it does. */
  readonly keyed?: boolean;
}

export class GameConsole {
  readonly core: ConsoleCore;
  private state: ConsoleState = initialConsole();
  private readonly view: ConsoleView;
  private readonly sounds: UiSounds;
  private readonly deps: ModelDeps;
  private readonly target: ListenTarget | null;
  private readonly offLog: () => void;
  private readonly offDebug: () => void;
  /** Lets go of the devices held while it is up. */
  private releases: (() => void)[] = [];
  /** What had the keyboard's focus as it came down: it gets it back. */
  private focused: HTMLElement | null = null;
  private awayTimer: ReturnType<typeof setTimeout> | null = null;
  /** The gamepad's B was down at the last look: only a fresh press closes. */
  private padDown = false;
  private ticking = false;
  /** The world the head last named, and what was on screen then. */
  private shown: { world: unknown; screen: string } = { world: undefined, screen: "" };
  private disposed = false;

  constructor(
    parent: HTMLElement,
    private readonly o: GameConsoleOptions,
  ) {
    const log = o.log ?? GAME_LOG;
    const history = new ConsoleHistory(o.storage ?? null);
    this.core = new ConsoleCore(o.env, { log, history, close: () => this.hide() });
    this.deps = { complete: (line, caret, all) => this.core.complete(line, caret, all), history: (dir, shown) => history.step(dir, shown) };
    this.sounds = new UiSounds(o.audio ?? (() => null));
    this.view = new ConsoleView(parent, {
      edit: (text, caret) => this.act({ type: "edit", text, caret }),
      pick: (index) => {
        this.act({ type: "pick", index });
        this.view.focus();
      },
      selected: (text) => this.copy(text),
    });
    this.view.setStill(o.still === true);
    this.view.render(this.state);
    this.target = o.target === undefined ? (typeof window === "undefined" ? null : window) : o.target;
    this.target?.addEventListener("keydown", this.onKeyDown as EventListener, true);
    this.view.root.addEventListener("pointerdown", this.onPointerDown);
    this.offLog = log.on((added) => {
      if (!this.state.open) return;
      if (added === null) this.view.setLines([]);
      else this.view.addLine(added);
    });
    this.offDebug = registerDebug("console", {
      /** Is it up, what its line holds, what is offered for the caret's word, the walk's place among them. */
      state: () => ({ open: this.state.open, text: this.state.text, candidates: (this.state.cycle?.from ?? this.state.completion).candidates.map((c) => c.value), at: this.state.cycle?.at ?? -1, ghost: ghostText(this.state), list: listShown(this.state) }),
      show: () => this.show(),
      hide: () => this.hide(),
      /** Put `text` in the line, as if it had been typed. */
      type: (text: string) => this.type(text),
      /** Run a line, as if it had been typed and entered. */
      run: (line: string) => this.run(line),
      /** The scrollback, a line each as "kind text". */
      lines: () => log.lines.map((l) => `${l.kind} ${l.tag ? `[${l.tag}] ` : ""}${l.text}`),
    });
  }

  get open(): boolean {
    return this.state.open;
  }

  /** Bring it down: the devices are held, the scrollback printed, the line has the keyboard. */
  show(): void {
    if (this.state.open || this.disposed) return;
    if (this.awayTimer !== null) clearTimeout(this.awayTimer);
    this.awayTimer = null;
    const active = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
    this.focused = active && active !== this.view.input ? active : null;
    if (this.o.input) this.releases.push(this.o.input.hold());
    this.releases.push(holdNav());
    this.padDown = firstPad()?.buttons[PAD_BACK]?.pressed === true;
    this.view.setLines(this.core.log.lines);
    this.printWhere(true);
    this.act({ type: "open" });
    this.view.toEnd();
    this.view.focus();
    if (!this.ticking) this.tick();
  }

  /** Take it away: the devices go back to the page, the keyboard's focus to what had it. */
  hide(): void {
    if (!this.state.open) return;
    this.act({ type: "close" });
    for (const release of this.releases.splice(0)) release();
    // (Away, it keeps no hold on the world it last named.)
    this.shown = { world: undefined, screen: "" };
    this.view.input.blur();
    const back = this.focused?.isConnected ? this.focused : typeof document === "undefined" ? null : document.getElementById("view");
    this.focused = null;
    back?.focus({ preventScroll: true });
    // Its lines leave the page once the panel is away (at once where nothing animates).
    if (this.o.still === true) this.view.dropLines();
    else {
      this.awayTimer = setTimeout(() => {
        this.awayTimer = null;
        if (!this.state.open) this.view.dropLines();
      }, AWAY_MS);
    }
  }

  toggle(): void {
    if (this.state.open) this.hide();
    else this.show();
  }

  /** Put `text` in the line, the caret at its end (a scenario's hand). */
  type(text: string): void {
    this.act({ type: "edit", text, caret: text.length });
  }

  /** Run `line` as if it had been typed and entered. */
  run(line: string): void {
    this.act({ type: "edit", text: line, caret: line.length });
    this.act({ type: "submit" });
  }

  dispose(): void {
    if (this.disposed) return;
    this.hide();
    this.disposed = true;
    if (this.awayTimer !== null) clearTimeout(this.awayTimer);
    this.awayTimer = null;
    this.offLog();
    this.offDebug();
    this.target?.removeEventListener("keydown", this.onKeyDown as EventListener, true);
    this.view.dispose();
  }

  // ------------------------------------------------------------------ model
  private act(action: ConsoleAction): void {
    const step = reduce(this.state, action, this.deps);
    // (An action that changes nothing — the caret reported where it already was — prints nothing.)
    if (step.state !== this.state) {
      this.state = step.state;
      this.view.render(this.state);
    }
    for (const effect of step.effects) {
      if (effect.type === "sound") this.sounds.play(effect.sound);
      else {
        this.core.run(effect.line);
        this.view.toEnd();
        // (What a line did may change what the next could be: another match, a setting.)
        if (this.state.open) this.act({ type: "refresh" });
      }
    }
  }

  // ---------------------------------------------------------------- devices
  private onKeyDown = (e: KeyboardEvent): void => {
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey;
    if (e.code === CONSOLE_KEY && plain && this.o.keyed !== false) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) this.toggle();
      return;
    }
    if (!this.state.open) return;
    // The console's key: nobody else on the page hears it.
    e.stopImmediatePropagation();
    this.view.setDevice("keys");
    // (With Ctrl, Alt or the system's key held it is the browser's: copy, paste, select all — on the line or on the scrollback.)
    if (!plain) return;
    const input = this.view.input;
    const taken = this.special(e);
    if (taken) e.preventDefault();
    else if (BROWSER_KEYS.has(e.code)) e.preventDefault();
    // Whatever is typed is typed into the line, wherever the focus had gone.
    else if (typeof document !== "undefined" && document.activeElement !== input) this.view.focus();
  };

  /** A key with a meaning of its own, carried out. False: it is the text field's. */
  private special(e: KeyboardEvent): boolean {
    switch (e.code) {
      case "Escape":
        this.hide();
        return true;
      case "Enter":
      case "NumpadEnter":
        this.act({ type: "submit" });
        return true;
      case "Tab":
        this.act({ type: "tab", dir: e.shiftKey ? -1 : 1 });
        return true;
      case "ArrowUp":
        this.act({ type: "history", dir: -1 });
        return true;
      case "ArrowDown":
        this.act({ type: "history", dir: 1 });
        return true;
      case "ArrowRight":
      case "End":
        // At the line's end, with a ghost after it: it is taken.
        if (ghostText(this.state) === "") return false;
        this.act({ type: "ghost" });
        return true;
      case "PageUp":
        this.view.page(-1);
        return true;
      case "PageDown":
        this.view.page(1);
        return true;
      default:
        return false;
    }
  }

  /** A press on the panel outside its text: the line keeps the keyboard. (On the scrollback, the pointer selects.) */
  private onPointerDown = (e: Event): void => {
    if (!this.state.open) return;
    const on = e.target as HTMLElement | null;
    if (on?.closest?.(".console-scroll, .console-input")) return;
    e.preventDefault();
    this.view.focus();
  };

  /** Once a frame while it is up: a gamepad's B closes it; the head follows the world that runs. */
  private tick = (): void => {
    this.ticking = false;
    if (!this.state.open || this.disposed) return;
    const pad = firstPad();
    const down = pad?.buttons[PAD_BACK]?.pressed === true;
    if (pad?.buttons.some((b) => b.pressed)) this.view.setDevice("pad");
    const fresh = down && !this.padDown;
    this.padDown = down;
    if (fresh) return this.hide();
    this.printWhere(false);
    if (typeof requestAnimationFrame !== "function") return;
    this.ticking = true;
    requestAnimationFrame(this.tick);
  };

  /** The head's print: where the player is and as what — when the world that runs, or the screen, has changed. */
  private printWhere(force: boolean): void {
    const env = this.o.env;
    const world = env.world();
    const screen = env.session?.screen ?? "";
    if (!force && world === this.shown.world && screen === this.shown.screen) return;
    const changed = world !== this.shown.world;
    this.shown = { world, screen };
    const s = standing(env);
    const place = s.match ? `${s.match.sim.map.data.def.name} · ${s.mode}` : screen === "menu" ? "Main menu" : "";
    const role = !s.match ? "" : s.replaying ? "Replay" : s.operator ? "Operator" : "Guest";
    this.view.setWhere({ place, role });
    if (changed && !force) this.act({ type: "refresh" });
  }

  /** Text of the scrollback the pointer selected: to the clipboard, and said. */
  private copy(text: string): void {
    const done = (): void => this.view.flash("Copied");
    try {
      if (typeof document !== "undefined" && typeof document.execCommand === "function" && document.execCommand("copy")) return done();
    } catch {
      // (The page may not: the clipboard's own way is tried.)
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).then(done, () => {});
  }
}
