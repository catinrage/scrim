/**
 * The preload of the game's window (docs/plan/milestones/shell.md SH.7; desktop/build.ts bundles it beside the main
 * process, desktop/window.ts names it): it runs before the page, in a world of its own — the page stays sandboxed,
 * its context isolated, with no Node — and writes one object into the page's world (`window.scrimDesktop`,
 * src/client/desktop-api.ts): quit, and the window's mode — read it, ask for another, hear it change. Nothing else.
 *
 * Every call is a message to the app (desktop/bridge.ts answers); the page is handed no Electron object, only plain
 * values and its own listener's results.
 */
import { contextBridge, ipcRenderer } from "electron";
import { BRIDGE_GLOBAL, isWindowMode, type DesktopBridge, type WindowMode } from "../src/client/desktop-api";
import { CHANNEL } from "./channels";

const bridge: DesktopBridge = {
  quit: () => ipcRenderer.send(CHANNEL.quit),
  windowMode: () => ipcRenderer.invoke(CHANNEL.mode) as Promise<WindowMode>,
  setWindowMode: (mode) => ipcRenderer.invoke(CHANNEL.setMode, mode) as Promise<WindowMode>,
  onWindowMode(listener) {
    const heard = (_event: unknown, mode: unknown): void => {
      if (isWindowMode(mode)) listener(mode);
    };
    ipcRenderer.on(CHANNEL.changed, heard);
    return () => {
      ipcRenderer.removeListener(CHANNEL.changed, heard);
    };
  },
};

contextBridge.exposeInMainWorld(BRIDGE_GLOBAL, bridge);
ipcRenderer.send(CHANNEL.hello);
