/**
 * The player's scripts in the page (M10 SC3): the desktop app's addons/ folder (client/desktop-api.ts `AddonBridge`)
 * — what the menu's Scripts row lists (`addonNames`, read as the page boots: `refreshAddons`) and what single player
 * hosts on the page's own server (`hostAddons`: client/listen.ts). A browser lists no folder addons; bundled custom games are available in both clients.
 *
 * The scripts run in the page's V8 as they run on a server — QuickJS in WebAssembly (src/script/), loaded only when a
 * match has scripts —, attached before the match's first tick where their engines are made by then (the curtain is
 * down meanwhile), else by a `script` action, which its tape records. Their saved stores are the page's storage's.
 * What a script says and what goes wrong with one go to the page's console (its log); the match goes on.
 */
import { customGameScripts, starterCustomScript } from "../custom-games/catalog";
import type { MatchServer } from "../server/match-server";
import type { ScriptHost, ScriptSource } from "../script/host/host";
import type { SavedStores } from "../script/host/options";
import type { Json } from "../sim/scripts/types";
import { parseAddonMeta, type AddonMeta } from "./addon-meta";
import { GAME_LOG } from "./console/log";
import { isAddonName } from "./desktop-api";
import { desktopBridge, type DesktopBridge } from "./desktop-bridge";

/** The addons the folder had when it was last read. */
let known: readonly string[] = [];
/** Parsed metadata of each local addon file (title, blurb, preferred mode/map). */
let metas: readonly AddonMeta[] = [];

/** The addons' names, as last read (`refreshAddons`). */
export const addonNames = (): readonly string[] => known;

/** Parsed metadata for every addon file found in `%APPDATA%\Scrim\addons\`. */
export const addonMetas = (): readonly AddonMeta[] => metas;

/** Whether the host desktop app exposes the `addons/` folder to open in the file manager. */
export const canOpenAddonsFolder = (bridge: DesktopBridge | null = desktopBridge()): boolean => typeof bridge?.addons?.reveal === "function";

/** Open the profile's `addons/` folder in the OS file manager (desktop app only). */
export async function openAddonsFolder(bridge: DesktopBridge | null = desktopBridge()): Promise<boolean> {
  try {
    return bridge?.addons?.reveal ? (await bridge.addons.reveal()) === true : false;
  } catch {
    return false;
  }
}

/** Read the folder's list and script headers again (the page's boot and Custom tab do; nothing without the bridge's folder). */
export async function refreshAddons(bridge: DesktopBridge | null = desktopBridge()): Promise<readonly string[]> {
  try {
    const list = bridge?.addons ? await bridge.addons.list() : [];
    known = (Array.isArray(list) ? list : []).filter(isAddonName).slice(0, 64);
    if (bridge?.addons && known.length > 0) {
      const parsed: AddonMeta[] = [];
      for (const name of known) {
        const code = await bridge.addons.read(name).catch(() => null);
        parsed.push(parseAddonMeta(name, code ?? ""));
      }
      metas = parsed;
    } else {
      metas = [];
    }
  } catch {
    known = [];
    metas = [];
  }
  return known;
}

/** The key a script's saved store is kept under in the page's storage. */
const SAVED_KEY = "scrim.script.";

/** Saved stores in the page's storage (none there — a private window —: in memory, for the page's life). */
function pageStores(): SavedStores {
  const kept = new Map<string, Record<string, Json>>();
  const storage = (): Storage | null => {
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  };
  return {
    load(id) {
      try {
        const v = JSON.parse(storage()?.getItem(SAVED_KEY + id) ?? "null") as unknown;
        if (v !== null && typeof v === "object" && !Array.isArray(v)) return v as Record<string, Json>;
      } catch {
        // (A store that is not JSON starts empty.)
      }
      return { ...kept.get(id) };
    },
    save(id, values) {
      kept.set(id, JSON.parse(JSON.stringify(values)) as Record<string, Json>);
      try {
        storage()?.setItem(SAVED_KEY + id, JSON.stringify(values));
      } catch {
        // (Full, or none: kept in memory.)
      }
    },
  };
}

/** The page's host, and the scripts it hosts (one at a time: a new match takes it over, the last one's engines let go). */
let page: { readonly names: string; readonly host: ScriptHost; readonly server: MatchServer } | null = null;
let pending: { readonly server: MatchServer; readonly turn: number } | null = null;
let nextTurn = 0;
let stores: SavedStores | null = null;

/** The owning replica is closing: flush saves and release every engine and server reference. */
export function closeAddons(server: object): void {
  if (pending?.server === server) pending = null;
  if (page?.server !== server) return;
  const host = page.host;
  page = null;
  host.close();
}

/** The sources of `names`, read from the folder first and falling back to shipped starter custom games. */
async function sourcesOf(bridge: DesktopBridge | null, names: readonly string[], idOf: (file: string) => string): Promise<ScriptSource[]> {
  const out: ScriptSource[] = [];
  for (const name of names) {
    const code = bridge?.addons && isAddonName(name) ? await bridge.addons.read(name) : null;
    if (code !== null) {
      if (!out.some((s) => s.id === idOf(name))) out.push({ id: idOf(name), file: name, code });
      continue;
    }
    const starter = starterCustomScript(name);
    if (starter) {
      if (!out.some((s) => s.id === starter.id)) out.push(starter);
      continue;
    }
    GAME_LOG.warn(`script ${name} could not be read from the addons folder: it is left out`, "Script");
  }
  return out;
}

/** Host the mode's bundled game and selected folder/starter scripts on the page's own authoritative server. */
export function hostAddons(server: MatchServer, names: readonly string[], bridge: DesktopBridge | null = desktopBridge()): void {
  const builtins = customGameScripts(server.sim.state.mode.id);
  const hasRequested = names.length > 0 && (Boolean(bridge?.addons) || names.some((n) => starterCustomScript(n) !== null));
  if (builtins.length === 0 && !hasRequested) return;
  const key = [server.sim.state.mode.id, ...names].join("\n");
  const turn = ++nextTurn;
  pending = { server, turn };
  const current = (): boolean => pending?.turn === turn && !server.ended;
  void (async () => {
    const { ScriptHost, scriptIdOf } = await import("../script/host/host");
    if (!current()) return;
    const extra = await sourcesOf(bridge, names, scriptIdOf);
    if (!current()) return;
    page?.host.close();
    const host = new ScriptHost([...builtins, ...extra.filter((s) => !builtins.some((b) => b.id === s.id))], {
      report: (r) => (r.level === "info" ? GAME_LOG.note("Script", `${r.script}: ${r.text}`) : GAME_LOG[r.level](`script ${r.script}: ${r.text}`, "Script")),
      saved: stores ??= pageStores(),
      clock: () => performance.now(),
    });
    page = { names: key, host, server };
    await host.attachTo(server);
  })().catch((err: unknown) => {
    if (!server.ended) GAME_LOG.error(`the match's scripts could not be hosted: ${err instanceof Error ? err.message : String(err)}`, "Script");
  }).finally(() => { if (pending?.turn === turn) pending = null; });
}
