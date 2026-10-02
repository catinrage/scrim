/**
 * The store of the player's settings (src/client/config/store.ts): what is
 * set outlives the page, by setting id; what an older page saved — by the
 * settings' field names — is read once and moved; storage is never trusted,
 * and never a reason to stop.
 */
import { describe, expect, test } from "bun:test";
import { bindId, SETTINGS } from "../src/client/config";
import { browserStorage, keptFields, LEGACY_KEY, migrateV1, savedFields, SETTINGS_KEY, SettingsStore, V1_KEY, type SettingStorage } from "../src/client/config/store";
import { DEFAULT_SETTINGS } from "../src/client/settings";

class Memory implements SettingStorage {
  readonly data = new Map<string, string>();
  writes = 0;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.writes++;
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  /** What is kept under the settings' key. */
  get kept(): Record<string, unknown> {
    return JSON.parse(this.data.get(SETTINGS_KEY) ?? "{}") as Record<string, unknown>;
  }
}

const throwing: SettingStorage = {
  getItem() {
    throw new Error("SecurityError");
  },
  setItem() {
    throw new Error("QuotaExceededError");
  },
};

describe("the store of the player's settings", () => {
  test("a setting never set is its default; one set is kept by its id and read back by the next page", () => {
    const storage = new Memory();
    const store = new SettingsStore(storage);
    expect([store.get("audio.master"), store.get("video.quality"), store.get("rules.fog"), store.get(bindId("fire"))]).toEqual([DEFAULT_SETTINGS.volumeMaster, "high", true, "Mouse1 Pad7"]);
    expect(store.changed("audio.master")).toBe(false);
    expect([store.set("audio.master", 0.3), store.set("game.shake", false), store.set("game.view", 19), store.set("video.quality", "medium"), store.set(bindId("reload"), "KeyL")]).toEqual([0.3, false, 19, "medium", "KeyL"]);
    expect(storage.kept).toEqual({ "audio.master": 0.3, "game.shake": false, "game.view": 19, "video.quality": "medium", "bind.reload": "KeyL" });
    const next = new SettingsStore(storage);
    expect([next.get("audio.master"), next.get("game.shake"), next.get(bindId("reload")), next.changed("audio.master")]).toEqual([0.3, false, "KeyL", true]);
    expect(next.fields()).toEqual({ volumeMaster: 0.3, screenShake: false, viewHeight: 19, graphicsQuality: "medium" });
  });

  test("back at its default a setting leaves storage; `reset` puts it there", () => {
    const storage = new Memory();
    const store = new SettingsStore(storage);
    store.set("audio.master", 0.3);
    store.set("audio.effects", 0.5);
    expect(store.reset("audio.master")).toBe(DEFAULT_SETTINGS.volumeMaster);
    expect(storage.kept).toEqual({ "audio.effects": 0.5 });
    store.set("audio.effects", DEFAULT_SETTINGS.volumeSfx);
    expect(storage.kept).toEqual({});
    // Setting what it already is writes nothing.
    const writes = storage.writes;
    store.set("audio.effects", DEFAULT_SETTINGS.volumeSfx);
    expect(storage.writes).toBe(writes);
  });

  test("a match's sandbox rules are not the store's to hold: every session starts fair", () => {
    const storage = new Memory();
    const store = new SettingsStore(storage);
    // It answers the value as it would be kept, and keeps nothing.
    expect([store.set("rules.god", true), store.set("sandbox.slow_motion", 0.25), store.set("bots.think", false), store.set("env.hour", 3), store.set("debug.hitboxes", true)]).toEqual([true, 0.25, false, 3, true]);
    expect([store.get("rules.god"), store.get("sandbox.slow_motion"), store.get("env.hour")]).toEqual([false, 1, DEFAULT_SETTINGS.timeOfDay]);
    expect([storage.writes, store.fields()]).toEqual([0, {}]);
    // Even when storage holds one (a hand-edited file), it is not read back.
    storage.setItem(SETTINGS_KEY, JSON.stringify({ "rules.god": true, "rules.fog": false }));
    expect(new SettingsStore(storage).fields()).toEqual({ fogOfWar: false });
  });

  test("what the match keeps of the remembered rules is what a local match is created with; a backdrop takes the player's own alone", () => {
    const store = new SettingsStore(new Memory());
    store.set("rules.fog", false);
    store.set("env.weather", "rain");
    store.set("audio.master", 0.5);
    store.set("access.ui_scale", 1.1);
    store.set(bindId("fire"), "KeyJ");
    expect(store.fields()).toEqual({ fogOfWar: false, weather: "rain", volumeMaster: 0.5 });
    expect(store.fields(true)).toEqual({ volumeMaster: 0.5 });
  });

  test("garbage in storage is ignored or brought within range, never trusted; an id no definition has is carried along", () => {
    const storage = new Memory();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ "audio.master": 7, "audio.effects": -1, "game.view": "big", "rules.fog": "yes", "game.hit_flash": false, "video.quality": "ultra", "game.camera_height": null, "future.setting": { a: 1 } }));
    const store = new SettingsStore(storage);
    expect(store.fields()).toEqual({ volumeMaster: 1, volumeSfx: 0, hitFlash: false });
    store.set("audio.ambience", 0.2);
    // What another build keeps under an id this one does not know is written back as it was.
    expect(storage.kept).toEqual({ "audio.master": 1, "audio.effects": 0, "game.hit_flash": false, "audio.ambience": 0.2, "future.setting": { a: 1 } });
    for (const bad of ["{not json", "[1,2]", "7", "null"]) {
      const s = new Memory();
      s.setItem(SETTINGS_KEY, bad);
      expect(new SettingsStore(s).fields()).toEqual({});
    }
    // An id that is no setting is refused, as a value that is none of the setting's.
    expect([store.set("no.such", 1), store.set("audio.master", "loud"), store.reset("no.such")]).toEqual([undefined, undefined, undefined]);
    expect(() => store.get("no.such")).toThrow('Unknown setting "no.such"');
  });

  test("storage that throws or is missing means 'not remembered', not a crash", () => {
    const store = new SettingsStore(throwing);
    expect(store.fields()).toEqual({});
    expect(store.set("audio.master", 0.4)).toBe(0.4);
    expect(store.get("audio.master")).toBe(0.4);
    const none = new SettingsStore(null);
    expect([none.set("audio.master", 0.4), none.get("audio.master")]).toEqual([0.4, 0.4]);
    expect(savedFields(null)).toEqual({});
    // No localStorage under bun test: the browser's storage is simply absent.
    expect(() => browserStorage()).not.toThrow();
  });

  test("a change is heard, once, with what it was", () => {
    const store = new SettingsStore(null);
    const heard: string[] = [];
    const off = store.on((def, value, before) => heard.push(`${def.id}: ${before} → ${value}`));
    store.set("audio.master", 0.5);
    store.set("audio.master", 0.5);
    store.reset("audio.master");
    off();
    store.set("audio.master", 0.1);
    expect(heard).toEqual(["audio.master: 0.8 → 0.5", "audio.master: 0.5 → 0.8"]);
  });
});

describe("what an older page saved is read once and moved", () => {
  /** As ui/prefs.ts wrote them: by the settings' field names, everything it remembered. */
  const OLD = {
    volumeMaster: 0.3,
    volumeSfx: 0.9,
    volumeAmbience: 0.2,
    viewHeight: 19,
    cameraHeight: 22.2,
    weatherIntensity: 0.6,
    windStrength: 13,
    windFrom: 45,
    moonlight: 0.35,
    screenShake: false,
    damageNumbers: false,
    hitFlash: false,
    fogOfWar: false,
    soundPings: false,
    noReloads: true,
    graphicsQuality: "medium",
    weather: "blizzard",
    skinRaiders: "guerrilla",
    skinTaskForce: "recon",
    crouch: "toggle",
  } as const;

  test("every field the old page remembered has a remembered setting, and its value comes over by its id", () => {
    const moved = migrateV1(OLD);
    expect(moved).toEqual({
      "audio.master": 0.3,
      "audio.effects": 0.9,
      "audio.ambience": 0.2,
      "game.view": 19,
      "game.camera_height": 22.2,
      "env.weather_intensity": 0.6,
      "env.wind": 13,
      "env.wind_from": 45,
      "env.moonlight": 0.35,
      "game.shake": false,
      "game.damage_numbers": false,
      "game.hit_flash": false,
      "rules.fog": false,
      "rules.sound_pings": false,
      "rules.no_reloads": true,
      "video.quality": "medium",
      "env.weather": "blizzard",
      "game.kit_raiders": "guerrilla",
      "game.kit_taskforce": "recon",
      "controls.crouch": "toggle",
    });
    expect(Object.keys(moved)).toHaveLength(Object.keys(OLD).length);
    for (const id of Object.keys(moved)) expect(SETTINGS.get(id).remembered).toBe(true);
    // The same values, by field, are what a game starts from.
    expect(keptFields(OLD)).toEqual(OLD);
  });

  test("what it never remembered, and what is no value, stays behind; numbers come within their range", () => {
    expect(migrateV1({ godMode: true, slowMotion: 0.25, botsAi: false, timeOfDay: 0, showHitboxes: true, infiniteAmmo: false, armour: true })).toEqual({});
    expect(migrateV1({ volumeMaster: 7, volumeSfx: -1, viewHeight: "big", fogOfWar: "yes", hitFlash: false, graphicsQuality: "ultra", cameraHeight: Number.NaN, crouch: "crawl", notAField: 1 })).toEqual({ "audio.master": 1, "audio.effects": 0, "game.hit_flash": false });
    for (const raw of [null, "x", 7, [1, 2]]) expect(migrateV1(raw)).toEqual({});
  });

  test("the first page to open moves them under the new key and takes the old one away; then the new key is the word", () => {
    const storage = new Memory();
    storage.setItem(V1_KEY, JSON.stringify(OLD));
    const store = new SettingsStore(storage);
    expect(store.fields()).toEqual(OLD);
    expect(storage.getItem(V1_KEY)).toBeNull();
    expect(storage.kept).toEqual(migrateV1(OLD));
    // The preset the old page named sets its parts as a game starts (client/quality.ts `settleQuality`): nothing to move.
    expect(store.get("video.scale")).toBe(DEFAULT_SETTINGS.renderScale);
    // An old key that turns up again (another build wrote it) changes nothing.
    storage.setItem(V1_KEY, JSON.stringify({ volumeMaster: 0.9 }));
    expect(new SettingsStore(storage).get("audio.master")).toBe(0.3);
  });

  test("settings saved before the rename (Echo Strike's key) come over too, once", () => {
    const storage = new Memory();
    storage.setItem(LEGACY_KEY, JSON.stringify({ volumeMaster: 0.4, fogOfWar: false }));
    expect(new SettingsStore(storage).fields()).toEqual({ volumeMaster: 0.4, fogOfWar: false });
    expect([storage.getItem(LEGACY_KEY), storage.kept]).toEqual([null, { "audio.master": 0.4, "rules.fog": false }]);
    // Scrim's own older key wins over Echo Strike's.
    const both = new Memory();
    both.setItem(LEGACY_KEY, JSON.stringify({ volumeMaster: 0.4 }));
    both.setItem(V1_KEY, JSON.stringify({ volumeMaster: 0.6 }));
    expect(new SettingsStore(both).get("audio.master")).toBe(0.6);
    expect([both.getItem(LEGACY_KEY), both.getItem(V1_KEY)]).toEqual([null, null]);
  });

  test("a store without removeItem still moves them; one that refuses the move still applies them this time; a broken old file is dropped", () => {
    const data = new Map<string, string>([[V1_KEY, JSON.stringify({ hitFlash: false })]]);
    const plain: SettingStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
    expect(new SettingsStore(plain).fields()).toEqual({ hitFlash: false });
    expect(data.get(SETTINGS_KEY)).toBe(JSON.stringify({ "game.hit_flash": false }));
    const readOnly: SettingStorage = {
      getItem: (k) => (k === V1_KEY ? JSON.stringify({ hitFlash: false }) : null),
      setItem() {
        throw new Error("QuotaExceededError");
      },
    };
    expect(new SettingsStore(readOnly).fields()).toEqual({ hitFlash: false });
    const broken = new Memory();
    broken.setItem(V1_KEY, "{not json");
    expect(new SettingsStore(broken).fields()).toEqual({});
    expect([broken.getItem(V1_KEY), broken.kept]).toEqual([null, {}]);
  });

  test("the shot harness's ?manual page reads nothing", () => {
    const storage = new Memory();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ "rules.fog": false }));
    const g = globalThis as { location?: unknown };
    const had = Object.hasOwn(g, "location");
    const before = g.location;
    g.location = { search: "?manual&map=dust-yard" };
    try {
      expect(savedFields(storage)).toEqual({});
      g.location = { search: "?map=dust-yard" };
      expect(savedFields(storage)).toEqual({ fogOfWar: false });
    } finally {
      if (had) g.location = before;
      else delete g.location;
    }
  });
});
