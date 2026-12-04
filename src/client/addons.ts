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
import { customGameScripts } from "../custom-games/catalog";
import type { MatchServer } from "../server/match-server";
import type { ScriptHost, ScriptSource } from "../script/host/host";
import type { SavedStores } from "../script/host/options";
import type { Json } from "../sim/scripts/types";
import { GAME_LOG } from "./console/log";
import { isAddonName } from "./desktop-api";
import { desktopBridge, type DesktopBridge } from "./desktop-bridge";

/** The addons the folder had when it was last read. */
let known: readonly string[] = [];

/** The addons' names, as last read (`refreshAddons`). */
export const addonNames = (): readonly string[] => known;

/** Read the folder's list again (the page's boot does; nothing without the bridge's folder). */
export async function refreshAddons(bridge: DesktopBridge | null = desktopBridge()): Promise<readonly string[]> {
  try {
    const list = bridge?.addons ? await bridge.addons.list() : [];
    known = (Array.isArray(list) ? list : []).filter(isAddonName).slice(0, 64);
  } catch {
    known = [];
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

/** The sources of `names`, read from the folder (one that cannot be read is said, and left out). */
async function sourcesOf(bridge: DesktopBridge, names: readonly string[], idOf: (file: string) => string): Promise<ScriptSource[]> {
  const out: ScriptSource[] = [];
  for (const name of names) {
    const code = isAddonName(name) ? await bridge.addons!.read(name) : null;
    if (code === null) GAME_LOG.warn(`script ${name} could not be read from the addons folder: it is left out`, "Script");
    else if (!out.some((s) => s.id === idOf(name))) out.push({ id: idOf(name), file: name, code });
  }
  return out;
}

/** Host the mode's bundled game and selected folder addons on the page's own authoritative server. */
export function hostAddons(server: MatchServer, names: readonly string[], bridge: DesktopBridge | null = desktopBridge()): void {
  const builtins = customGameScripts(server.sim.state.mode.id);
  if (builtins.length === 0 && (!bridge?.addons || names.length === 0)) return;
  const key = [server.sim.state.mode.id, ...names].join("\n");
  const turn = ++nextTurn;
  pending = { server, turn };
  const current = (): boolean => pending?.turn === turn && !server.ended;
  void (async () => {
    const { ScriptHost, scriptIdOf } = await import("../script/host/host");
    if (!current()) return;
    const extra = bridge?.addons ? await sourcesOf(bridge, names, scriptIdOf) : [];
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
