/**
 * The window filling its screen without Windows' own fullscreen (window.ts; window-mode.ts says which mode): a
 * frameless window laid over its display, neither resizable nor maximizable while it is, and back where it was after.
 *
 * Why not `setFullScreen`: on Windows 11 a Chromium window that goes fullscreen while ANGLE draws on Vulkan (no
 * DirectComposition: gpu-config.ts) leaves "ghost" copies of itself in Alt+Tab, more with every switch, that outlive
 * the app until Explorer restarts. Measured by the owner (2026-10-23): fullscreen and borderless (both Chromium's
 * fullscreen) left ghosts; the same build in a window, and fullscreen on Chromium's own backend (D3D11), left none.
 *
 * No Electron in here: the window is what this needs of one (`FillWindow`), so it is tested without the app.
 */
import type { Rect } from "./window-state";

/** What filling the screen needs of the window (Electron's BaseWindow has it). */
export interface FillWindow {
  isDestroyed(): boolean;
  getBounds(): Rect;
  setBounds(bounds: Rect): void;
  /** Where it is in a window, maximized or not. */
  getNormalBounds(): Rect;
  isMaximized(): boolean;
  maximize(): void;
  unmaximize(): void;
  setResizable(on: boolean): void;
  setMaximizable(on: boolean): void;
}

export class ScreenFill {
  /** Where the window was in a window, while it fills the screen; null: it does not. */
  private windowed: Rect | null = null;
  /** It was maximized in its window before it filled the screen. */
  private maximizedBefore = false;
  private readonly listeners: ((filled: boolean) => void)[] = [];

  /** `displayOf`: the bounds of the display a rectangle is on (the one that shows most of it). */
  constructor(
    private readonly win: FillWindow,
    private readonly displayOf: (bounds: Rect) => Rect,
  ) {}

  /** The window fills its screen. */
  get filled(): boolean {
    return this.windowed !== null;
  }

  /** Where the window goes back to in a window (what is saved between runs: window-state.ts). */
  get normalBounds(): Rect {
    return this.windowed ?? this.win.getNormalBounds();
  }

  /** It is (or was, before it filled the screen) maximized in its window. */
  get maximized(): boolean {
    return this.windowed ? this.maximizedBefore : this.win.isMaximized();
  }

  /** Hear it fill the screen or leave it. */
  onChange(listener: (filled: boolean) => void): void {
    this.listeners.push(listener);
  }

  /**
   * Fill the screen, or go back to the window. `maximized`: whether the window counts as maximized in its window
   * (default: whether it is now) — a window that opens filling the screen was never maximized on it.
   */
  set(on: boolean, maximized?: boolean): void {
    const win = this.win;
    if (win.isDestroyed() || on === this.filled) return;
    if (on) {
      const display = this.displayOf(win.getBounds());
      this.maximizedBefore = maximized ?? win.isMaximized();
      this.windowed = win.getNormalBounds();
      if (win.isMaximized()) win.unmaximize();
      win.setResizable(false);
      win.setMaximizable(false);
      win.setBounds(display);
    } else {
      const back = this.windowed!;
      this.windowed = null;
      win.setResizable(true);
      win.setMaximizable(true);
      win.setBounds(back);
      if (this.maximizedBefore) win.maximize();
    }
    for (const listener of this.listeners) listener(on);
  }

  /** The displays changed (one gone, another resolution): a window that fills its screen fills the one it is on now. */
  refit(): void {
    if (!this.filled || this.win.isDestroyed()) return;
    const display = this.displayOf(this.win.getBounds());
    const now = this.win.getBounds();
    if (now.x !== display.x || now.y !== display.y || now.width !== display.width || now.height !== display.height) this.win.setBounds(display);
  }
}
