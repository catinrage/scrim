/**
 * The window's mode (docs/plan/milestones/shell.md SH.7): a framed window, the whole screen without a frame, or the
 * screen as the game's own — and what moves it between them: the page (through the bridge: desktop/bridge.ts), F11,
 * the system itself.
 *
 * Chromium has no exclusive fullscreen, and the app does not use Chromium's (it leaves ghosts in Alt+Tab on Vulkan):
 * the window fills the screen as a frameless window laid over its display (screen-fill.ts), which is what the
 * `ModeWindow` here calls full screen. So "borderless" is that window, which stays up when another takes the focus;
 * and "fullscreen" is the same window as the screen's own: it steps aside (minimizes) when it loses the focus and
 * fills the screen again when it is brought back, as a game that owns the screen does.
 *
 * It steps aside a moment after the focus went, and only if it has not come back: Windows says "blur" for more than
 * another window taking the screen. Measured in the app (the owner, 2026-10-02: "when minimized, its impossible to
 * bring it back up again"): brought back with Alt+Tab, the window is restored, given the keyboard and told "blur" on
 * the way — enter-full-screen, blur (the window focused), focus, within 30 ms — and a window that minimized on that
 * blur went down again every time it came up.
 *
 * No Electron in here: the window is what this needs of one (`ModeWindow`), so it is tested without the app.
 */
import type { WindowMode } from "../src/client/desktop-api";

/** How long after the focus went the screen's own window steps aside, if the focus has not come back (ms). */
export const STEP_ASIDE_AFTER = 250;

/** The modes that fill the screen. */
export type FilledMode = Exclude<WindowMode, "windowed">;

/** What a window's mode needs of the window (Electron's BrowserWindow has it). */
export interface ModeWindow {
  isDestroyed(): boolean;
  isFullScreen(): boolean;
  setFullScreen(on: boolean): void;
  isMinimized(): boolean;
  /** The window has the keyboard. */
  isFocused(): boolean;
  minimize(): void;
  on(event: "enter-full-screen" | "leave-full-screen" | "blur" | "focus", listener: () => void): unknown;
}

export interface WindowModesOptions {
  /** The mode the window last filled the screen in: F11 goes back to it. */
  readonly filled: FilledMode;
  /** A test run's window (desktop/boot-report.ts): it never has the focus, and never steps aside. */
  readonly testRun: boolean;
  /** The mode changed, whoever changed it. */
  changed(mode: WindowMode): void;
  /** Run `fn` in `ms`; answers the way to call it off (default: a timer; a test's own). */
  readonly later?: (fn: () => void, ms: number) => () => void;
}

const timer = (fn: () => void, ms: number): (() => void) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export class WindowModes {
  private filledMode: FilledMode;
  /** The mode last said (`changed` hears a mode once). */
  private said: WindowMode;
  /** Calls off the step aside that waits (the focus went a moment ago); null: none waits. */
  private callOff: (() => void) | null = null;

  constructor(
    private readonly win: ModeWindow,
    private readonly o: WindowModesOptions,
  ) {
    this.filledMode = o.filled;
    this.said = this.mode;
    // Whoever filled the screen or left it (the page, F11, the system): the mode is read off the window.
    win.on("enter-full-screen", () => this.settle());
    win.on("leave-full-screen", () => this.settle());
    win.on("blur", () => this.lostFocus());
    win.on("focus", () => this.stay());
  }

  /** The mode the window is in now. */
  get mode(): WindowMode {
    return !this.win.isDestroyed() && this.win.isFullScreen() ? this.filledMode : "windowed";
  }

  /** The mode the window last filled the screen in (kept between runs: desktop/window-state.ts). */
  get filled(): FilledMode {
    return this.filledMode;
  }

  /** Ask for a mode; answers the one the window is in after. */
  set(mode: WindowMode): WindowMode {
    const win = this.win;
    if (win.isDestroyed()) return this.said;
    if (mode !== "windowed") this.filledMode = mode;
    const fill = mode !== "windowed";
    if (win.isFullScreen() !== fill) win.setFullScreen(fill);
    // (Where the system fills the screen a moment later, the window's own event settles it; the answer is what was asked.)
    return this.settle(win.isFullScreen() === fill ? undefined : mode);
  }

  /** F11: out of the screen into the window, or back as the screen was last filled. */
  toggle(): WindowMode {
    return this.set(this.mode === "windowed" ? this.filledMode : "windowed");
  }

  /** Say the mode, if it is not the one last said. */
  private settle(expected?: WindowMode): WindowMode {
    const now = expected ?? this.mode;
    if (now !== this.said) {
      this.said = now;
      this.o.changed(now);
    }
    return now;
  }

  /** The focus went: the screen's own window steps aside in a moment, unless it is back by then (see the header). */
  private lostFocus(): void {
    if (this.o.testRun) return;
    this.stay();
    this.callOff = (this.o.later ?? timer)(() => {
      this.callOff = null;
      this.stepAside();
    }, STEP_ASIDE_AFTER);
  }

  /** The focus is back (or went again): the step aside that waited is off. */
  private stay(): void {
    this.callOff?.();
    this.callOff = null;
  }

  /** Another window has the focus still: the screen's own window minimizes for it. */
  private stepAside(): void {
    const win = this.win;
    if (win.isDestroyed() || this.mode !== "fullscreen" || win.isMinimized() || win.isFocused()) return;
    win.minimize();
  }
}
