/**
 * The player's scripts and Dota-style folder packages in the page (M10 SC3/SC6): the desktop app's addons/ folder
 * (client/desktop-api.ts `AddonBridge`) — what the menu's Scripts row and Custom tab list (`addonNames`, `addonMetas`,
 * `addonPackageBundle`, read as the page boots: `refreshAddons`), what single player hosts on the page's own server
 * (`hostAddons`: client/listen.ts), and live script hot-reloading (`reloadAddon`: `script.reload <name>`).
 */
import { customGameScripts, firstPartyScript, starterCustomScript } from "../custom-games/catalog";
import { parseJsonMap } from "../maps/json-map";
import { applyPackageDataToSim, parseAttributesData, parseTeamsData, type PackageAttributesData, type PackageDataBundle, type TeamDisplayOverride } from "../packages/data";
import { parseItemsData, type CustomItemSpec } from "../packages/items";
import { parseModelsData, type PackageModelsData } from "../packages/models";
import { parseVfxData, type VfxRecipe } from "../packages/vfx";
import { parsePackageShaders, type ValidatedPackageShader } from "../packages/shaders";
import { normalizeUiAssetPath, normalizeUiEntryPath, type PackageUiBundle } from "../packages/ui";
import type { ScriptHost, ScriptSource } from "../script/host/host";
import type { SavedStores } from "../script/host/options";
import type { MatchServer } from "../server/match-server";
import type { MapDef } from "../sim/map-types";
import type { Json } from "../sim/scripts/types";
import { parseAddonMeta, type AddonMeta } from "./addon-meta";
import { GAME_LOG } from "./console/log";
import { isAddonName, isAddonPackageName, type AddonPackagePayload, type CreateAddonPackageRequest, type CreateAddonPackageResult } from "./desktop-api";
import { desktopBridge, type DesktopBridge } from "./desktop-bridge";

/** Parsed custom map, static data bundle, and optional Surface UI for a local folder addon package. */
export interface LocalAddonPackageData {
  readonly customMap?: MapDef;
  readonly data?: PackageDataBundle;
  readonly ui?: PackageUiBundle;
  readonly shaders?: ReadonlyMap<string, ValidatedPackageShader>;
}

/** The addons the folder had when it was last read. */
let known: readonly string[] = [];
/** Parsed metadata of each local addon file or folder package (title, blurb, preferred mode/map/bots). */
let metas: readonly AddonMeta[] = [];
/** Parsed custom maps & static data for local folder packages (refreshed alongside `metas`). */
const localPackages = new Map<string, LocalAddonPackageData>();

/** The addons' names, as last read (`refreshAddons`). */
export const addonNames = (): readonly string[] => known;

/** Parsed metadata for every addon file or folder package found in `%APPDATA%\Scrim\addons\`. */
export const addonMetas = (): readonly AddonMeta[] => metas;

/** Cached custom map and `data/*.json` bundle for a local folder package (null if none or plain script). */
export const addonPackageBundle = (name: string): LocalAddonPackageData | null => localPackages.get(name) ?? null;

/** Whether the host desktop app exposes the `addons/` folder to open in the file manager. */
export const canOpenAddonsFolder = (bridge: DesktopBridge | null = desktopBridge()): boolean => typeof bridge?.addons?.reveal === "function";

/** Whether the host desktop app can scaffold a new Dota-style Custom Game package. */
export const canCreateAddonPackage = (bridge: DesktopBridge | null = desktopBridge()): boolean => typeof bridge?.addons?.createPackage === "function";

/** Open the profile's `addons/` folder in the OS file manager (desktop app only). */
export async function openAddonsFolder(bridge: DesktopBridge | null = desktopBridge()): Promise<boolean> {
  try {
    return bridge?.addons?.reveal ? (await bridge.addons.reveal()) === true : false;
  } catch {
    return false;
  }
}

/** Scaffold a new Dota-style Custom Game package inside `%APPDATA%\Scrim\addons\` (desktop app only). */
export async function createNewAddonPackage(
  req: CreateAddonPackageRequest,
  bridge: DesktopBridge | null = desktopBridge(),
): Promise<CreateAddonPackageResult> {
  if (!bridge?.addons?.createPackage) return { ok: false, error: "Package creation requires the desktop app." };
  const res = await bridge.addons.createPackage(req);
  if (res.ok) await refreshAddons(bridge);
  return res;
}

/** Save a validated `.scrimmap.json` directly into an existing folder package and refresh cached addon data. */
export async function saveAddonPackageMap(
  name: string,
  json: string,
  bridge: DesktopBridge | null = desktopBridge(),
): Promise<boolean> {
  if (!bridge?.addons?.writePackageMap) return false;
  const ok = await bridge.addons.writePackageMap(name, json);
  if (ok) await refreshAddons(bridge);
  return ok;
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Parse raw JSON/UI payloads returned by `bridge.addons.packageData(name)` into validated `MapDef`, `PackageDataBundle`, and `PackageUiBundle`. */
export function parseLocalPackagePayload(payload: AddonPackagePayload): LocalAddonPackageData {
  let customMap: MapDef | undefined;
  if (payload.mapJson !== undefined) customMap = parseJsonMap(payload.mapJson);
  let attributes: PackageAttributesData | undefined;
  if (payload.attributesJson !== undefined) attributes = parseAttributesData(payload.attributesJson);
  let teams: readonly TeamDisplayOverride[] | undefined;
  if (payload.teamsJson !== undefined) teams = parseTeamsData(payload.teamsJson);
  let items: readonly CustomItemSpec[] | undefined;
  if (payload.itemsJson !== undefined) items = parseItemsData(payload.itemsJson);
  let models: PackageModelsData | undefined;
  if (payload.modelsJson !== undefined) models = parseModelsData(payload.modelsJson);
  let vfx: readonly VfxRecipe[] | undefined;
  if (payload.vfxJson !== undefined) vfx = parseVfxData(payload.vfxJson);
  const data: PackageDataBundle | undefined =
    attributes || teams || items || models || vfx
      ? {
          ...(attributes ? { attributes } : {}),
          ...(teams ? { teams } : {}),
          ...(items ? { items } : {}),
          ...(models ? { models } : {}),
          ...(vfx ? { vfx } : {}),
        }
      : undefined;
  let ui: PackageUiBundle | undefined;
  if (payload.uiEntry && payload.uiFiles) {
    const entry = normalizeUiEntryPath(payload.uiEntry);
    if (entry) {
      const files = new Map<string, Uint8Array>();
      for (const [k, b64] of Object.entries(payload.uiFiles)) {
        const norm = normalizeUiAssetPath(k);
        if (norm && typeof b64 === "string") files.set(norm, decodeBase64Bytes(b64));
      }
      if (files.has(entry)) ui = { entry, files };
    }
  }
  let shaders: ReadonlyMap<string, ValidatedPackageShader> | undefined;
  if (payload.shaderFiles) {
    const enc = new TextEncoder();
    const rawMap = new Map<string, Uint8Array>();
    for (const [k, src] of Object.entries(payload.shaderFiles)) {
      if (typeof src === "string") rawMap.set(k, enc.encode(src));
    }
    const parsed = parsePackageShaders(rawMap);
    if (parsed.size > 0) shaders = parsed;
  }
  return { ...(customMap ? { customMap } : {}), ...(data ? { data } : {}), ...(ui ? { ui } : {}), ...(shaders ? { shaders } : {}) };
}

/** Read the folder's list, metadata, and package maps/data again (page boot and Custom tab). */
export async function refreshAddons(bridge: DesktopBridge | null = desktopBridge()): Promise<readonly string[]> {
  try {
    const list = bridge?.addons ? await bridge.addons.list() : [];
    known = (Array.isArray(list) ? list : []).filter(isAddonName).slice(0, 64);
    localPackages.clear();
    if (bridge?.addons && known.length > 0) {
      const parsed: AddonMeta[] = [];
      for (const name of known) {
        const meta = bridge.addons.meta ? await bridge.addons.meta(name).catch(() => null) : null;
        if (meta) {
          parsed.push(meta);
          if (meta.isPackage && bridge.addons.packageData) {
            const payload = await bridge.addons.packageData(name).catch(() => null);
            if (payload) {
              try {
                localPackages.set(name, parseLocalPackagePayload(payload));
              } catch (err) {
                GAME_LOG.warn(`addon package ${name}: could not parse map/data (${err instanceof Error ? err.message : String(err)})`, "Script");
              }
            }
          }
          continue;
        }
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
    localPackages.clear();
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
let activeServer: MatchServer | null = null;
let pending: { readonly server: MatchServer; readonly turn: number } | null = null;
let nextTurn = 0;
let stores: SavedStores | null = null;
const packageCleanups = new WeakMap<object, (() => void)[]>();

/** Register a match-scoped package cleanup callback (custom items / hooks) released when `closeAddons(server)` runs. */
export function registerPackageCleanup(server: object, cleanup: () => void): void {
  let list = packageCleanups.get(server);
  if (!list) {
    list = [];
    packageCleanups.set(server, list);
  }
  list.push(cleanup);
}

/** The owning replica is closing: flush saves and release every engine, package item, and server reference. */
export function closeAddons(server: object): void {
  const cleanups = packageCleanups.get(server);
  if (cleanups) {
    packageCleanups.delete(server);
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]!();
  }
  if (activeServer === server) activeServer = null;
  if (pending?.server === server) pending = null;
  if (page?.server !== server) return;
  const host = page.host;
  page = null;
  host.close();
}

/** Prefix identifying a bundled first-party scripted game (`first-party:ctf`, `first-party:tdm`, ...). */
export const FIRST_PARTY_PREFIX = "first-party:";

function resolveFirstPartyScript(name: string): ScriptSource | null {
  return name.startsWith(FIRST_PARTY_PREFIX) ? firstPartyScript(name.slice(FIRST_PARTY_PREFIX.length)) : null;
}

/** Read all server scripts for one addon (first-party game, single file, multi-script folder package, or shipped starter fallback). */
async function readAddonSources(
  bridge: DesktopBridge | null,
  name: string,
  idOf: (file: string) => string,
  validId: RegExp,
): Promise<ScriptSource[]> {
  const firstParty = resolveFirstPartyScript(name);
  if (firstParty) return [firstParty];
  if (bridge?.addons && isAddonName(name)) {
    const meta = bridge.addons.meta ? await bridge.addons.meta(name).catch(() => null) : null;
    const baseId = meta?.id && validId.test(meta.id) ? meta.id : idOf(name);
    if (isAddonPackageName(name) && bridge.addons.readScripts) {
      const entries = await bridge.addons.readScripts(name).catch(() => null);
      if (entries !== null) {
        return entries.map((entry, idx) => ({
          id: idx === 0 ? baseId : `${baseId}-${idOf(entry.file.split("/").pop() ?? entry.file)}`,
          file: entry.file,
          code: entry.code,
        }));
      }
    }
    const code = await bridge.addons.read(name);
    if (code !== null) return [{ id: baseId, file: name, code }];
    if (meta?.isPackage) return [];
  }
  const starter = starterCustomScript(name);
  return starter ? [starter] : [];
}

/** The sources of `names`, read from the folder first and falling back to shipped starter custom games. */
async function sourcesOf(bridge: DesktopBridge | null, names: readonly string[], idOf: (file: string) => string, validId: RegExp): Promise<ScriptSource[]> {
  const out: ScriptSource[] = [];
  for (const name of names) {
    const srcs = await readAddonSources(bridge, name, idOf, validId);
    if (srcs.length > 0) {
      for (const src of srcs) {
        if (!out.some((s) => s.id === src.id)) out.push(src);
      }
      continue;
    }
    const isScriptlessPkg = metas.some((m) => m.file === name && m.isPackage);
    if (!isScriptlessPkg) {
      GAME_LOG.warn(`script ${name} could not be read from the addons folder: it is left out`, "Script");
    }
  }
  return out;
}

function pageHostOptions() {
  return {
    report: (r: { readonly script: string; readonly level: "info" | "warn" | "error"; readonly text: string }) =>
      r.level === "info" ? GAME_LOG.note("Script", `${r.script}: ${r.text}`) : GAME_LOG[r.level](`script ${r.script}: ${r.text}`, "Script"),
    saved: (stores ??= pageStores()),
    clock: () => performance.now(),
  };
}

/** Host the mode's bundled game and selected folder/starter scripts on the page's own authoritative server. */
export function hostAddons(
  server: MatchServer,
  names: readonly string[],
  bridge: DesktopBridge | null = desktopBridge(),
  options: { readonly applyPackageData?: boolean } = {},
): void {
  activeServer = server;
  if (options.applyPackageData !== false) {
    for (const name of names) {
      const pkg = localPackages.get(name);
      if (pkg?.data) registerPackageCleanup(server, applyPackageDataToSim(server.sim, pkg.data));
    }
  }
  const builtins = customGameScripts(server.sim.state.mode.id);
  const hasRequested = names.length > 0 && (Boolean(bridge?.addons) || names.some((n) => starterCustomScript(n) !== null || resolveFirstPartyScript(n) !== null));
  if (builtins.length === 0 && !hasRequested) return;
  const key = [server.sim.state.mode.id, ...names].join("\n");
  const turn = ++nextTurn;
  pending = { server, turn };
  const current = (): boolean => pending?.turn === turn && !server.ended;
  void (async () => {
    const { ScriptHost, SCRIPT_ID, scriptIdOf } = await import("../script/host/host");
    if (!current()) return;
    const extra = await sourcesOf(bridge, names, scriptIdOf, SCRIPT_ID);
    if (!current()) return;
    const allSources = [...builtins, ...extra.filter((s) => !builtins.some((b) => b.id === s.id))];
    if (allSources.length === 0) return;
    page?.host.close();
    const host = new ScriptHost(allSources, pageHostOptions());
    page = { names: key, host, server };
    await host.attachTo(server);
  })().catch((err: unknown) => {
    if (!server.ended) GAME_LOG.error(`the match's scripts could not be hosted: ${err instanceof Error ? err.message : String(err)}`, "Script");
  }).finally(() => { if (pending?.turn === turn) pending = null; });
}

/**
 * Reload an addon script or folder package live into the running single-player loopback match without restarting Scrim.
 * Accepts either the script's id (`"my-mod"`, `"gun-game"`) or its bare addon name (`"gun-game.ts"`, `"my-mod"`).
 */
export async function reloadAddon(name: string, bridge: DesktopBridge | null = desktopBridge()): Promise<string> {
  const server = page?.server ?? activeServer;
  if (!server || server.ended) throw new Error("No local match is running.");
  const trimmed = name.trim();
  if (trimmed === "") throw new Error("Provide a script or package name to reload.");

  const { ScriptHost, SCRIPT_ID, scriptIdOf } = await import("../script/host/host");
  const existing = page?.server === server
    ? page.host.sources.find((s) => s.id === trimmed || s.file === trimmed || s.file.split("/")[0] === trimmed || s.file.replace(/\.m?[jt]s$/i, "") === trimmed)
    : undefined;
  const target = existing?.file.includes("/") ? existing.file.split("/")[0]! : (existing?.file ?? trimmed);
  if (!isAddonName(target) && !starterCustomScript(target)) {
    throw new Error(`"${trimmed}" is not a valid addon name.`);
  }
  const sources = await readAddonSources(bridge, target, scriptIdOf, SCRIPT_ID);
  const source = sources[0];
  if (!source) throw new Error(`"${target}" could not be read from the addons folder.`);

  if (page && page.server === server) {
    const ok = await page.host.reload(source, existing?.id);
    return ok ? `${source.id} (${source.file}) is reloaded.` : `${source.id} did not reload into this match (check the console log).`;
  }
  const host = new ScriptHost(sources, pageHostOptions());
  page = { names: source.file, host, server };
  await host.attachTo(server);
  return `${source.id} (${source.file}) is loaded.`;
}
