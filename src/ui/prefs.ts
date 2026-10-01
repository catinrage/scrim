/**
 * Settings that outlive the page (the settings menu's): volumes, screen
 * shake, damage numbers, the hit flash, the camera, fog of war, sound pings,
 * the graphics quality, the weather (preset, intensity, wind), the moonlight, no reloads, the kit the
 * player wears on each team (client/looks/team-looks.ts) and how the crouch key works. Sandbox rules (god mode,
 * bots, slow motion…) start fresh every time.
 *
 * Some of these are not the client's to decide once a match runs — the fog of war, the sound pings and no reloads
 * are rules of the match, the weather and the moonlight its environment (the sim's: sim/state.ts, sim/environment.ts).
 * What is remembered of them is the value a local match is created with (`savedPrefs`), and what the panel asks for
 * from then on (an action: client/match-settings.ts); a server's match has its own.
 *
 * Storage can be missing or throw (private windows, blocked site data), so
 * every access is wrapped and a failure just means "not remembered".
 */
import { GRAPHICS_QUALITIES } from "../client/quality";
import { kitChoices } from "../client/looks/team-looks";
import { CROUCH_MODES, type SandboxSettings } from "../client/settings";
import { MAX_WIND, WEATHER_KINDS } from "../client/weather";

export const PREFS_KEY = "scrim:settings:v1";
/** Where the settings were kept before the project was renamed from Echo Strike: read once, moved to PREFS_KEY. */
export const LEGACY_PREFS_KEY = "echo-strike:settings:v1";

type NumberKey = "volumeMaster" | "volumeSfx" | "volumeAmbience" | "viewHeight" | "cameraHeight" | "weatherIntensity" | "windStrength" | "windFrom" | "moonlight";
type BoolKey = "screenShake" | "damageNumbers" | "hitFlash" | "fogOfWar" | "soundPings" | "noReloads";

/** Numeric preferences and the range each is clamped to. */
export const NUMBER_PREFS: Readonly<Record<NumberKey, readonly [number, number]>> = {
  volumeMaster: [0, 1],
  volumeSfx: [0, 1],
  volumeAmbience: [0, 1],
  viewHeight: [9, 26],
  cameraHeight: [12, 34],
  weatherIntensity: [0, 1],
  windStrength: [0, MAX_WIND],
  windFrom: [0, 360],
  moonlight: [0, 1],
};
export const BOOL_PREFS: readonly BoolKey[] = ["screenShake", "damageNumbers", "hitFlash", "fogOfWar", "soundPings", "noReloads"];

/** Preferences that take one of a few values, and those values. */
type ChoiceKey = "graphicsQuality" | "weather" | "skinRaiders" | "skinTaskForce" | "crouch";
export const CHOICE_PREFS: Readonly<Record<ChoiceKey, readonly string[]>> = {
  graphicsQuality: GRAPHICS_QUALITIES,
  weather: WEATHER_KINDS,
  skinRaiders: kitChoices("skinRaiders"),
  skinTaskForce: kitChoices("skinTaskForce"),
  crouch: CROUCH_MODES,
};

export type Prefs = Partial<Pick<SandboxSettings, NumberKey | BoolKey | ChoiceKey>>;

/** The subset of storage we use (localStorage, or a fake in tests). */
export interface PrefStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/** localStorage if the page may use it, else null. */
export function browserStore(): PrefStore | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Keep only known keys with valid values (numbers clamped). */
export function sanitizePrefs(raw: unknown): Prefs {
  const out: Prefs = {};
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  for (const [key, [lo, hi]] of Object.entries(NUMBER_PREFS) as [NumberKey, readonly [number, number]][]) {
    const v = r[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = Math.min(hi, Math.max(lo, v));
  }
  for (const key of BOOL_PREFS) {
    const v = r[key];
    if (typeof v === "boolean") out[key] = v;
  }
  for (const [key, values] of Object.entries(CHOICE_PREFS) as [ChoiceKey, readonly string[]][]) {
    const v = r[key];
    if (typeof v === "string" && values.includes(v)) (out as Record<string, unknown>)[key] = v;
  }
  return out;
}

/** The preferences in `settings`. */
export function pickPrefs(settings: SandboxSettings): Prefs {
  const out: Prefs = {};
  for (const key of Object.keys(NUMBER_PREFS) as NumberKey[]) out[key] = settings[key];
  for (const key of BOOL_PREFS) out[key] = settings[key];
  for (const key of Object.keys(CHOICE_PREFS) as ChoiceKey[]) (out as Record<string, unknown>)[key] = settings[key];
  return out;
}

/** Read stored preferences into `settings` (in place). Returns what was applied. */
export function loadPrefs(store: PrefStore | null, settings: SandboxSettings): Prefs {
  if (!store) return {};
  let prefs: Prefs = {};
  try {
    const text = store.getItem(PREFS_KEY) ?? moveLegacyPrefs(store);
    prefs = text ? sanitizePrefs(JSON.parse(text)) : {};
  } catch {
    return {};
  }
  Object.assign(settings, prefs);
  return prefs;
}

/**
 * What this page remembers, to start a match's settings from (client/match-settings.ts `startingSettings`): nothing
 * for the shot harness's `?manual` pages (they get the defaults) or where storage is missing. The game reads it
 * before it makes its match, so the rules among the preferences (fog of war, sound pings, no reloads) and the
 * weather are what the local match is created with — they are the match's from then on, not this page's.
 */
export function savedPrefs(store: PrefStore | null = browserStore()): Prefs {
  if (typeof location !== "undefined" && new URLSearchParams(location.search).has("manual")) return {};
  return loadPrefs(store, {} as SandboxSettings);
}

/** Settings stored under the pre-rename key, moved to PREFS_KEY (once): their text, or null when there are none. */
function moveLegacyPrefs(store: PrefStore): string | null {
  const text = store.getItem(LEGACY_PREFS_KEY);
  if (text === null) return null;
  try {
    store.setItem(PREFS_KEY, text);
    store.removeItem?.(LEGACY_PREFS_KEY);
  } catch {
    // Storage refused the move: the old settings still apply this time.
  }
  return text;
}

/** Store the preferences in `settings`; false when storage refused. */
export function savePrefs(store: PrefStore | null, settings: SandboxSettings): boolean {
  if (!store) return false;
  try {
    store.setItem(PREFS_KEY, JSON.stringify(pickPrefs(settings)));
    return true;
  } catch {
    return false;
  }
}
