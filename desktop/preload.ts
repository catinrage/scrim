/**
 * The preload of the game's window (docs/plan/milestones/shell.md SH.7; desktop/build.ts bundles it beside the main
 * process, desktop/window.ts names it): it runs before the page, in a world of its own — the page stays sandboxed,
 * its context isolated, with no Node — and writes one object into the page's world (`window.scrimDesktop`,
 * src/client/desktop-api.ts): quit, the window's mode — read it, ask for another, hear it change —, and hosting a
 * game: a setup of plain values to start the server with, and the word to stop it. Nothing else.
 *
 * Every call is a message to the app (desktop/bridge.ts answers); the page is handed no Electron object, only plain
 * values and its own listener's results. It is given to the game's own page alone (the app names that page's origin
 * on the page's command line: desktop/window.ts).
 */
import { contextBridge, ipcRenderer } from "electron";
import { BRIDGE_GLOBAL, cleanHostSetup, isWindowMode, type DesktopBridge, type HostAnswer, type WindowMode } from "../src/client/desktop-api";
import { CHANNEL, ORIGIN_ARG } from "./channels";

/** The origin of the game's own page, as the app says it on this page's command line (`ORIGIN_ARG`); "": not said. */
const gameOrigin = process.argv.find((a) => a.startsWith(ORIGIN_ARG))?.slice(ORIGIN_ARG.length) ?? "";

const bridge: DesktopBridge = {
  quit: () => {
    ipcRenderer.send(CHANNEL.quit);
  },
  windowMode: () => ipcRenderer.invoke(CHANNEL.mode) as Promise<WindowMode>,
  // (Only a mode crosses: what is not one is answered the mode as it is.)
  setWindowMode: (mode) => (isWindowMode(mode) ? ipcRenderer.invoke(CHANNEL.setMode, mode) : ipcRenderer.invoke(CHANNEL.mode)) as Promise<WindowMode>,
  onWindowMode(listener) {
    const heard = (_event: unknown, mode: unknown): void => {
      if (isWindowMode(mode)) listener(mode);
    };
    ipcRenderer.on(CHANNEL.changed, heard);
    // (Nothing of Electron's goes back to the page: the way to stop answers nothing.)
    return () => {
      ipcRenderer.removeListener(CHANNEL.changed, heard);
    };
  },
  // (Only a setup crosses, as plain values held to their ranges: what is not one is answered here.)
  host: (setup) => {
    const clean = cleanHostSetup(setup);
    if (!clean) return Promise.resolve<HostAnswer>({ ok: false, reason: "setup", message: "That is not a game the app can host." });
    return ipcRenderer.invoke(CHANNEL.host, clean) as Promise<HostAnswer>;
  },
  stopHost: () => {
    ipcRenderer.send(CHANNEL.stopHost);
  },
};

// Only the game's own page gets the bridge: a page the window shows meanwhile (a message when a load failed, the old
// origin's settings being carried over) gets nothing.
if (gameOrigin !== "" && `${location.protocol}//${location.host}` === gameOrigin) {
  contextBridge.exposeInMainWorld(BRIDGE_GLOBAL, bridge);
  ipcRenderer.send(CHANNEL.hello);
}
