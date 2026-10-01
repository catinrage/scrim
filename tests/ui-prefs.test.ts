import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { browserStore, LEGACY_PREFS_KEY, loadPrefs, pickPrefs, PREFS_KEY, savePrefs, sanitizePrefs, type PrefStore } from "../src/ui/prefs";

class MemoryStore implements PrefStore {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const throwing: PrefStore = {
  getItem() {
    throw new Error("SecurityError");
  },
  setItem() {
    throw new Error("QuotaExceededError");
  },
};

describe("settings persistence", () => {
  test("the settings menu's choices survive a reload", () => {
    const store = new MemoryStore();
    const before = { ...DEFAULT_SETTINGS, volumeMaster: 0.3, screenShake: false, damageNumbers: false, fogOfWar: false, viewHeight: 19, graphicsQuality: "medium" as const };
    expect(savePrefs(store, before)).toBe(true);
    const after = { ...DEFAULT_SETTINGS };
    const applied = loadPrefs(store, after);
    expect(after).toMatchObject({ volumeMaster: 0.3, screenShake: false, damageNumbers: false, fogOfWar: false, viewHeight: 19, graphicsQuality: "medium" });
    expect(Object.keys(applied).sort()).toEqual(Object.keys(pickPrefs(before)).sort());
  });

  test("sandbox rules are not remembered (every session starts fair)", () => {
    const store = new MemoryStore();
    savePrefs(store, { ...DEFAULT_SETTINGS, godMode: true, slowMotion: 0.25, botsAi: false, timeOfDay: 0, showHitboxes: true });
    const stored = JSON.parse(store.getItem(PREFS_KEY)!);
    for (const key of ["godMode", "slowMotion", "botsAi", "timeOfDay", "showHitboxes", "infiniteAmmo", "armour"]) expect(stored).not.toHaveProperty(key);
    const after = { ...DEFAULT_SETTINGS };
    loadPrefs(store, after);
    expect(after.godMode).toBe(false);
    expect(after.slowMotion).toBe(1);
  });

  test("garbage in storage is ignored or clamped, never trusted", () => {
    expect(sanitizePrefs({ graphicsQuality: "ultra" })).toEqual({});
    expect(sanitizePrefs({ graphicsQuality: "low" })).toEqual({ graphicsQuality: "low" });
    expect(sanitizePrefs(null)).toEqual({});
    expect(sanitizePrefs("x")).toEqual({});
    expect(sanitizePrefs({ volumeMaster: 7, volumeSfx: -1, viewHeight: "big", fogOfWar: "yes", hitFlash: false, godMode: true })).toEqual({
      volumeMaster: 1,
      volumeSfx: 0,
      hitFlash: false,
    });
    expect(sanitizePrefs({ cameraHeight: Number.NaN, viewHeight: Infinity })).toEqual({});
    const store = new MemoryStore();
    store.setItem(PREFS_KEY, "{not json");
    const s = { ...DEFAULT_SETTINGS };
    expect(loadPrefs(store, s)).toEqual({});
    expect(s).toEqual(DEFAULT_SETTINGS);
  });

  test("settings saved before the rename (Echo Strike's key) carry over to Scrim's, once", () => {
    const store = new MemoryStore();
    store.setItem(LEGACY_PREFS_KEY, JSON.stringify({ volumeMaster: 0.4, fogOfWar: false }));
    const s = { ...DEFAULT_SETTINGS };
    expect(loadPrefs(store, s)).toEqual({ volumeMaster: 0.4, fogOfWar: false });
    expect(s).toMatchObject({ volumeMaster: 0.4, fogOfWar: false });
    expect(store.getItem(LEGACY_PREFS_KEY)).toBeNull();
    expect(JSON.parse(store.getItem(PREFS_KEY)!)).toEqual({ volumeMaster: 0.4, fogOfWar: false });
    // Once moved, Scrim's own key wins over anything left under the old one.
    store.setItem(LEGACY_PREFS_KEY, JSON.stringify({ volumeMaster: 0.9 }));
    const again = { ...DEFAULT_SETTINGS };
    loadPrefs(store, again);
    expect(again.volumeMaster).toBe(0.4);
  });

  test("a store without removeItem still moves the old settings over", () => {
    const data = new Map<string, string>([[LEGACY_PREFS_KEY, JSON.stringify({ hitFlash: false })]]);
    const store: PrefStore = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
    const s = { ...DEFAULT_SETTINGS };
    expect(loadPrefs(store, s)).toEqual({ hitFlash: false });
    expect(data.get(PREFS_KEY)).toBe(JSON.stringify({ hitFlash: false }));
  });

  test("storage that throws or is missing means 'not remembered', not a crash", () => {
    const s = { ...DEFAULT_SETTINGS };
    expect(loadPrefs(throwing, s)).toEqual({});
    expect(savePrefs(throwing, s)).toBe(false);
    expect(loadPrefs(null, s)).toEqual({});
    expect(savePrefs(null, s)).toBe(false);
    expect(s).toEqual(DEFAULT_SETTINGS);
    // No localStorage under bun test: the browser store is simply absent.
    expect(() => browserStore()).not.toThrow();
  });
});
