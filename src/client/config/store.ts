/**
 * The player's own settings, kept (shell.md SH.4: "one store reads and writes
 * them"): what the player has set of every remembered setting of the
 * registry, by its id, over the definitions' defaults — in the page's
 * storage, so it outlives the page.
 *
 * Only what a definition says is remembered is kept: a match's sandbox rules
 * start afresh every time. Of the settings that are a match's own and
 * remembered — the fog of war, the weather — what is kept is the value a
 * local match is created with (`fields`), never a match's state.
 *
 * Storage can be missing or throw (private windows, blocked site data), so
 * every access is wrapped and a failure just means "not remembered". What it
 * holds is never trusted: a value is kept only as its definition allows it
 * (`settingValue`), and an id no definition has is carried along untouched —
 * another build's setting is not this one's to drop.
 *
 * What the page saved before the registry (`scrim:settings:v1`, by the
 * settings' field names; and Echo Strike's key before that) is read once and
 * moved (`migrateV1`).
 */
import type { SandboxSettings } from "../settings";
import { SETTINGS, fieldSetting, settingValue, type SettingDef, type SettingValue } from "./index";

/** Where the settings are kept, by id. */
export const SETTINGS_KEY = "scrim:settings:v2";
/** Where they were kept before the registry, by the settings' field names. */
export const V1_KEY = "scrim:settings:v1";
/** … and before the project was renamed from Echo Strike. */
export const LEGACY_KEY = "echo-strike:settings:v1";

/** The subset of storage used (localStorage, or a fake in tests). */
export interface SettingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/** localStorage if the page may use it, else null. */
export function browserStorage(): SettingStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * What the page saved before the registry — an object by the settings' field names — as values by setting id: each
 * field's remembered definition, its value as the definition allows it (a number brought within its range, anything
 * else that is not a value dropped).
 */
export function migrateV1(raw: unknown): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {};
  if (!isRecord(raw)) return out;
  for (const [field, value] of Object.entries(raw)) {
    const def = fieldSetting(field);
    if (!def?.remembered) continue;
    const v = settingValue(def, value);
    if (v !== undefined) out[def.id] = v;
  }
  return out;
}

/**
 * What the store would keep of `raw` — an object by the settings' field names (a game's settings, what an old page
 * saved) —, by field: the remembered settings alone, each as its definition allows it.
 */
export function keptFields(raw: unknown): Partial<SandboxSettings> {
  const out: Record<string, SettingValue> = {};
  for (const [id, value] of Object.entries(migrateV1(raw))) out[SETTINGS.get(id).field!] = value;
  return out as Partial<SandboxSettings>;
}

export type StoreListener = (def: SettingDef, value: SettingValue, before: SettingValue) => void;

export class SettingsStore {
  /** What the player has set, by id (a setting never set is its default). */
  private readonly values = new Map<string, SettingValue>();
  /** What storage held under ids no definition has: written back as it was. */
  private unknown: Record<string, unknown> = {};
  private readonly listeners = new Set<StoreListener>();

  /** `storage`: where it is kept (null: nowhere — the shot harness's page, a test: the defaults, nothing remembered). */
  constructor(private readonly storage: SettingStorage | null = null) {
    this.load();
  }

  /** The value of setting `id` (its default when the player never set it). Throws for an id that is no setting. */
  get(id: string): SettingValue {
    return this.values.get(id) ?? SETTINGS.get(id).default;
  }

  /** Has the player set it to something other than its default? */
  changed(id: string): boolean {
    const v = this.values.get(id);
    return v !== undefined && v !== SETTINGS.get(id).default;
  }

  /**
   * Set `id` to `raw`, as its definition allows it, and keep it. Returns the value it holds now, or undefined when
   * `raw` is not one (or `id` no setting): nothing changed then. A setting that is not remembered is not the store's
   * to hold — a match's sandbox rule lives in its match (client/config/host.ts): it answers the value as it would
   * be kept, and keeps nothing.
   */
  set(id: string, raw: unknown): SettingValue | undefined {
    const def = SETTINGS.find(id);
    if (!def) return undefined;
    const value = settingValue(def, raw);
    if (value === undefined || !def.remembered) return value;
    const before = this.get(id);
    if (value === before) return value;
    if (value === def.default) this.values.delete(id);
    else this.values.set(id, value);
    this.save();
    for (const fn of [...this.listeners]) fn(def, value, before);
    return value;
  }

  /** Back to its default. */
  reset(id: string): SettingValue | undefined {
    const def = SETTINGS.find(id);
    return def ? this.set(id, def.default) : undefined;
  }

  /** Hear every change (`set`, `reset`); returns the way to stop. */
  on(fn: StoreListener): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  /**
   * What the store holds of the world's settings (client/settings.ts), by field: what a game starts from, under its
   * mode's own and the page's address. `playerOnly`: the player's own alone — a backdrop has its stage's rules,
   * hour and weather, not the player's.
   */
  fields(playerOnly = false): Partial<SandboxSettings> {
    const out: Record<string, SettingValue> = {};
    for (const [id, value] of this.values) {
      const def = SETTINGS.find(id);
      if (def?.apply !== "field" || !def.field || (playerOnly && def.scope !== "player")) continue;
      out[def.field] = value;
    }
    return out as Partial<SandboxSettings>;
  }

  private load(): void {
    const storage = this.storage;
    if (!storage) return;
    let raw: unknown;
    try {
      const text = storage.getItem(SETTINGS_KEY);
      if (text !== null) raw = JSON.parse(text);
      else {
        const moved = this.moveOld(storage);
        if (moved) for (const [id, v] of Object.entries(moved)) this.values.set(id, v);
        return;
      }
    } catch {
      return;
    }
    if (!isRecord(raw)) return;
    for (const [id, value] of Object.entries(raw)) {
      const def = SETTINGS.find(id);
      if (!def) {
        this.unknown[id] = value;
        continue;
      }
      const v = def.remembered ? settingValue(def, value) : undefined;
      if (v !== undefined && v !== def.default) this.values.set(id, v);
    }
  }

  /** What was saved before the registry, moved to SETTINGS_KEY (once): its values by id, or null when there is none. */
  private moveOld(storage: SettingStorage): Record<string, SettingValue> | null {
    for (const key of [V1_KEY, LEGACY_KEY]) {
      const text = storage.getItem(key);
      if (text === null) continue;
      let moved: Record<string, SettingValue>;
      try {
        moved = migrateV1(JSON.parse(text));
      } catch {
        // Not JSON: nothing of it can be kept, and it must not be read again.
        moved = {};
      }
      try {
        storage.setItem(SETTINGS_KEY, JSON.stringify(moved));
        storage.removeItem?.(V1_KEY);
        storage.removeItem?.(LEGACY_KEY);
      } catch {
        // Storage refused the move: the old settings still apply this time.
      }
      return moved;
    }
    return null;
  }

  /** Write what is remembered; false when storage refused (or there is none). */
  private save(): boolean {
    if (!this.storage) return false;
    const out: Record<string, unknown> = { ...this.unknown };
    for (const [id, value] of this.values) if (SETTINGS.find(id)?.remembered) out[id] = value;
    try {
      this.storage.setItem(SETTINGS_KEY, JSON.stringify(out));
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * What this page remembers of the world's settings, for a game made without a host of its own (a headless game, a
 * test): nothing on the shot harness's `?manual` pages (they get the defaults) or where storage is missing.
 */
export function savedFields(storage: SettingStorage | null = browserStorage()): Partial<SandboxSettings> {
  if (typeof location !== "undefined" && new URLSearchParams(location.search).has("manual")) return {};
  return new SettingsStore(storage).fields();
}
