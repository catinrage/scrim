/**
 * The player's scripts in the page (M10 SC3): the desktop app's addons/ folder (client/desktop-api.ts `AddonBridge`)
 * — what the menu's Scripts row lists (`addonNames`, read as the page boots: `refreshAddons`) and what single player
 * hosts on the page's own server (`hostAddons`: client/listen.ts). A browser's page has no such folder: it lists none
 * and hosts none.
 *
 * The scripts run in the page's V8 as they run on a server — QuickJS in WebAssembly (src/script/), loaded only when a
 * match has scripts —, attached before the match's first tick where their engines are made by then (the curtain is
 * down meanwhile), else by a `script` action, which its tape records. Their saved stores are the page's storage's.
 * What a script says and what goes wrong with one go to the page's console (its log); the match goes on.
 */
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
let page: { readonly names: string; readonly host: ScriptHost } | null = null;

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

/** Host addons `names` on `server` (the page's own: single player). Nothing without the folder, or with no names. */
export function hostAddons(server: MatchServer, names: readonly string[], bridge: DesktopBridge | null = desktopBridge()): void {
  if (!bridge?.addons || names.length === 0) return;
  const key = names.join("\n");
  void (async () => {
    // (The engine and the API's library are fetched now: a page whose matches have no scripts never loads them.)
    const { ScriptHost, scriptIdOf } = await import("../script/host/host");
    if (page?.names !== key) {
      page?.host.close();
      const host = new ScriptHost(await sourcesOf(bridge, names, scriptIdOf), {
        // (What a script says, and what goes wrong with one, is the page's console's: as a server's log has it.)
        report: (r) => (r.level === "info" ? GAME_LOG.note("Script", `${r.script}: ${r.text}`) : GAME_LOG[r.level](`script ${r.script}: ${r.text}`, "Script")),
        saved: pageStores(),
      });
      page = { names: key, host };
    }
    await page.host.attachTo(server);
  })().catch((err: unknown) => GAME_LOG.error(`the match's scripts could not be hosted: ${err instanceof Error ? err.message : String(err)}`, "Script"));
}
