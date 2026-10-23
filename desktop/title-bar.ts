/**
 * The game window's own title bar (title-bar-page.ts is its page): a view of its own above the game's while the window
 * is a window (window.ts lays them out), sandboxed, with no preload and nowhere to go. Its buttons minimize, maximize
 * and close the window; it shows whether the window is maximized and has the focus; and it never keeps the keyboard:
 * that goes back to the game.
 */
import { WebContentsView, type BaseWindow } from "electron";
import { TITLE_STATE, titleAction, titleBarHtml } from "./title-bar-page";

export function titleBar(win: BaseWindow, title: string, background: string, refocus: () => void): WebContentsView {
  const view = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false } });
  view.setBackgroundColor(background);
  const contents = view.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  // (Its buttons say what they ask for on its console: title-bar-page.ts.)
  contents.on("console-message", (details) => {
    if (win.isDestroyed()) return;
    const action = titleAction(details.message);
    if (action === "minimize") win.minimize();
    else if (action === "maximize") {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === "close") win.close();
  });
  contents.on("focus", refocus);
  const show = (): void => {
    if (win.isDestroyed() || contents.isDestroyed()) return;
    contents.executeJavaScript(TITLE_STATE(win.isMaximized(), win.isFocused())).catch(() => undefined);
  };
  contents.on("did-finish-load", show);
  win.on("maximize", show);
  win.on("unmaximize", show);
  win.on("focus", show);
  win.on("blur", show);
  contents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(titleBarHtml(title, background))}`).catch(() => undefined);
  return view;
}
