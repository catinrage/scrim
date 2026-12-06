/**
 * The game's window as Electron makes it (window.ts loads the game in it): frameless, the game's page a view in it, and
 * above that page — while the window is a window — its title bar, another view (title-bar.ts). It fills its screen by
 * its own bounds (screen-fill.ts), never by Windows' fullscreen: that leaves ghosts in Alt+Tab on Vulkan.
 */
import { BaseWindow, screen, WebContentsView } from "electron";
import { ORIGIN_ARG, TOOLS_ARG } from "./channels";
import { originOf } from "./bridge";
import { ScreenFill } from "./screen-fill";
import { titleBar } from "./title-bar";
import { TITLE_HEIGHT } from "./title-bar-page";
import type { GameWindowOptions } from "./window";
import type { ModeWindow } from "./window-mode";
import { MIN_HEIGHT, MIN_WIDTH, type WindowState } from "./window-state";

/** The page's own background (src/index.html's theme colour): no white flash before its first paint. */
export const BACKGROUND = "#120d08";

/**
 * The window itself: frameless (it fills the screen by its own bounds, never Windows' fullscreen: screen-fill.ts),
 * its title bar a view of its own (title-bar.ts) above the game's while it is a window, the game's alone while it
 * fills the screen.
 */
export function frame(o: GameWindowOptions, state: WindowState): { readonly window: BaseWindow; readonly game: WebContentsView; readonly fill: ScreenFill } {
  const window = new BaseWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    title: o.title,
    icon: o.icon,
    backgroundColor: BACKGROUND,
    show: false,
    frame: false,
    // (Square: the window's corners are the screen's while it fills it, and a frameless window cannot change them after.)
    roundedCorners: false,
    focusable: o.testRun === false,
    autoHideMenuBar: true,
  });
  const game = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webviewTag: false,
      // The bridge (preload.ts), given to the game's own page alone: the preload is told that page's origin.
      preload: o.preload,
      additionalArguments: [`${ORIGIN_ARG}${originOf(o.url)}`, ...(o.toolsMode ? [TOOLS_ARG] : [])],
      spellcheck: false,
      backgroundThrottling: o.testRun === false,
    },
  });
  game.setBackgroundColor(BACKGROUND);
  const bar = titleBar(window, o.title, BACKGROUND, () => {
    if (!game.webContents.isDestroyed()) game.webContents.focus();
  });
  window.contentView.addChildView(game);
  window.contentView.addChildView(bar);
  const fill = new ScreenFill(window, (bounds) => screen.getDisplayMatching(bounds).bounds);
  const layout = (): void => {
    if (window.isDestroyed()) return;
    const [width = 0, height = 0] = window.getContentSize();
    const top = fill.filled ? 0 : TITLE_HEIGHT;
    bar.setVisible(top > 0);
    bar.setBounds({ x: 0, y: 0, width, height: top });
    game.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  };
  layout();
  window.on("resize", layout);
  fill.onChange(layout);
  // A display gone or changed: the window that fills its screen fills the one it is on now.
  const refit = (): void => fill.refit();
  screen.on("display-metrics-changed", refit);
  screen.on("display-removed", refit);
  window.on("focus", () => {
    if (!game.webContents.isDestroyed()) game.webContents.focus();
  });
  // (A window's views are not closed with it: their pages go when it does.)
  window.on("closed", () => {
    screen.off("display-metrics-changed", refit);
    screen.off("display-removed", refit);
    for (const view of [game, bar]) if (!view.webContents.isDestroyed()) view.webContents.close();
  });
  return { window, game, fill };
}

/** The window as its mode moves it (window-mode.ts): filling the screen is the window's own (screen-fill.ts). */
export function modeWindowOf(window: BaseWindow, fill: ScreenFill): ModeWindow {
  return {
    isDestroyed: () => window.isDestroyed(),
    isFullScreen: () => fill.filled,
    setFullScreen: (on) => fill.set(on),
    isMinimized: () => window.isMinimized(),
    isFocused: () => window.isFocused(),
    minimize: () => window.minimize(),
    on(event, listener) {
      if (event === "enter-full-screen") fill.onChange((filled) => filled && listener());
      else if (event === "leave-full-screen") fill.onChange((filled) => !filled && listener());
      else if (event === "blur") window.on("blur", listener);
      else window.on("focus", listener);
      return this;
    },
  };
}
