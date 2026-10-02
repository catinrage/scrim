/**
 * The desktop app's bridge, as the page sees it (docs/plan/milestones/shell.md
 * SH.7; desktop/preload.ts exposes it as `window.scrimDesktop`, the page
 * still sandboxed and isolated; client/desktop-api.ts is its shape): quit,
 * the window's mode — read it, ask for another, hear it change —, hosting a
 * game (the app starts the server program: desktop/host.ts) and nothing else.
 *
 * In a browser there is no bridge: `desktopBridge()` is null, the menus offer
 * no Quit and no Host a game, the settings page shows no window row, and
 * nothing here does anything.
 */
import { BRIDGE_GLOBAL, cleanHostAnswer, isWindowMode, type DesktopBridge, type HostAnswer, type HostSetup, type WindowMode } from "./desktop-api";
import type { WindowPort } from "./config/apply";

export { BRIDGE_GLOBAL, type DesktopBridge, type WindowMode };

/** The bridge, when the page runs inside the desktop app and what is exposed has the shape this reads; else null. */
export function desktopBridge(host: object = globalThis): DesktopBridge | null {
  const b = (host as Record<string, unknown>)[BRIDGE_GLOBAL] as Partial<Record<keyof DesktopBridge, unknown>> | undefined;
  if (!b || typeof b.quit !== "function" || typeof b.windowMode !== "function" || typeof b.setWindowMode !== "function" || typeof b.onWindowMode !== "function") return null;
  return b as unknown as DesktopBridge;
}

/** Can the page close the app (the menus' Quit shows)? Only through the bridge: a browser's page cannot close itself. */
export const canQuit = (bridge: DesktopBridge | null = desktopBridge()): boolean => bridge !== null;

/** Close the app (nothing where there is no bridge). */
export function quitApp(bridge: DesktopBridge | null = desktopBridge()): void {
  bridge?.quit();
}

/** Can the page host a game (the menu's Host a game shows)? Only inside a desktop app that starts the server for it: a browser's tab cannot accept connections. */
export const canHost = (bridge: DesktopBridge | null = desktopBridge()): boolean => bridge !== null && typeof bridge.host === "function" && typeof bridge.stopHost === "function";

/** What a page that cannot host is answered. */
const NO_HOST: HostAnswer = { ok: false, reason: "missing", message: "This game cannot host: only the desktop app can." };

/** Ask the app to host `setup`: its answer, held to an answer's shape (a bridge that fails, or answers anything else, is "it did not start"). */
export async function hostGame(setup: HostSetup, bridge: DesktopBridge | null = desktopBridge()): Promise<HostAnswer> {
  if (!bridge || !canHost(bridge)) return NO_HOST;
  try {
    return cleanHostAnswer(await bridge.host!(setup)) ?? { ok: false, reason: "start", message: "The app did not say whether the game started." };
  } catch (err) {
    return { ok: false, reason: "start", message: `The app could not start the game (${err instanceof Error ? err.message : String(err)}).` };
  }
}

/** Stop the game this page hosts (nothing where there is no bridge, or it hosts none). */
export function stopHosting(bridge: DesktopBridge | null = desktopBridge()): void {
  try {
    bridge?.stopHost?.();
  } catch {
    // (An app that is going has nobody to stop.)
  }
}

/**
 * The app's window, for the settings (client/config/apply.ts `WindowPort`): its mode as the app last said — asked for
 * once at the start, then heard as it changes —, and the way to ask for another. `changed` hears every change with
 * what it was (the settings page shows it at once).
 */
export class DesktopWindow implements WindowPort {
  mode: WindowMode | null = null;
  private readonly off: () => void;

  constructor(
    private readonly bridge: DesktopBridge,
    private readonly changed: (mode: WindowMode, before: WindowMode | null) => void = () => {},
  ) {
    this.off = bridge.onWindowMode((mode) => this.heard(mode));
    void bridge.windowMode().then(
      (mode) => this.heard(mode),
      () => {},
    );
  }

  setMode(mode: string): void {
    if (!isWindowMode(mode)) return;
    void this.bridge.setWindowMode(mode).then(
      (now) => this.heard(now),
      () => {},
    );
  }

  dispose(): void {
    this.off();
  }

  private heard(mode: unknown): void {
    if (!isWindowMode(mode) || mode === this.mode) return;
    const before = this.mode;
    this.mode = mode;
    this.changed(mode, before);
  }
}
