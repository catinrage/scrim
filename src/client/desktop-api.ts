/**
 * What the desktop app exposes to its page (docs/plan/milestones/shell.md
 * SH.7), as both sides read it: the app's preload writes it
 * (desktop/preload.ts), the page reads it (client/desktop-bridge.ts). Quit,
 * and the window's mode — read it, ask for another, hear it change — and
 * nothing else.
 *
 * It imports nothing: the preload is this file and a few lines.
 */

/** The window's modes: a framed window; the whole screen without a frame; the screen as the game's own. */
export const WINDOW_MODES = ["windowed", "borderless", "fullscreen"] as const;
export type WindowMode = (typeof WINDOW_MODES)[number];

export const isWindowMode = (v: unknown): v is WindowMode => typeof v === "string" && (WINDOW_MODES as readonly string[]).includes(v);

/** The global the preload writes in the page's world. */
export const BRIDGE_GLOBAL = "scrimDesktop";

export interface DesktopBridge {
  /** Close the app. */
  quit(): void;
  /** The window's mode now. */
  windowMode(): Promise<WindowMode>;
  /** Ask for another; answers the mode the window is in after. */
  setWindowMode(mode: WindowMode): Promise<WindowMode>;
  /** Hear the mode change, whoever changed it (F11, the app's own); returns the way to stop. */
  onWindowMode(listener: (mode: WindowMode) => void): () => void;
}
