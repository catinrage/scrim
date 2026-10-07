/**
 * The settings, live (shell.md SH.4): what everything that shows or changes
 * a setting talks to — the settings page, the sandbox panel, the console as
 * its variables. It joins the registry (what a setting is), the store (what
 * the player keeps) and the world that runs (what a match holds):
 *
 * - `get(id)` is the setting as it is now: a match's own from the match (its
 *   hour is the sim's, whatever the player's default), the player's own from
 *   the store, the window's mode from the desktop app;
 * - `set(id, value)` takes only what the definition allows, keeps it when the
 *   definition is remembered, and applies it at once (apply.ts) — a rule of
 *   the match through the game's own request, as an action;
 * - a preset sets its parts, and reads `custom` once they match none.
 *
 * One host for the page (src/main.ts makes it); the session hands it each
 * world as it is built (`attach`).
 */
import { BINDABLE, type Bindings } from "../../core/bindings";
import type { SandboxSettings } from "../settings";
import { applySetting, worldTakes, type ApplyTargets, type PageRoot, type SettingsWorld, type WindowPort } from "./apply";
import { bindId, CUSTOM, SETTINGS, settingValue, type SettingDef, type SettingValue } from "./index";
import { browserStorage, SettingsStore, type SettingStorage } from "./store";

export type SettingsListener = (def: SettingDef, value: SettingValue, before: SettingValue) => void;

/** Every action's bindings as `store` holds them (before a host is made too: the first loading screen's tips). */
export const storedBindings = (store: Pick<SettingsStore, "get">): Bindings => Object.fromEntries(BINDABLE.map((a) => [a, String(store.get(bindId(a)))])) as Bindings;

export interface HostTargets {
  readonly input?: ApplyTargets["input"];
  readonly root?: PageRoot | null;
  readonly window?: WindowPort | null;
}

export class SettingsHost {
  private world: SettingsWorld | null = null;
  private readonly listeners = new Set<SettingsListener>();
  private readonly targets: ApplyTargets;

  constructor(
    readonly store: SettingsStore,
    targets: HostTargets = {},
  ) {
    const host = this;
    this.targets = {
      get world() {
        return host.world;
      },
      input: targets.input ?? null,
      root: targets.root ?? null,
      window: targets.window ?? null,
      bindings: () => this.bindings(),
    };
  }

  /** The world that runs from now on (the session's: each match, each backdrop); null: none. */
  attach(world: SettingsWorld | null): void {
    this.world = world;
  }

  /** At the page's start: what the store holds of the page itself and of the devices' bindings, applied. */
  start(): void {
    for (const def of SETTINGS.all) if (def.apply === "page") applySetting(def, this.store.get(def.id), this.targets);
    const bind = SETTINGS.all.find((d) => d.apply === "bind");
    if (bind) applySetting(bind, this.store.get(bind.id), this.targets);
  }

  /** Every definition, in the registry's order. */
  list(): readonly SettingDef[] {
    return SETTINGS.all;
  }

  /** Setting `id` as it is now. Throws for an id that is no setting. */
  get(id: string): SettingValue {
    const def = SETTINGS.get(id);
    if ((def.apply === "field" || def.apply === "rule") && def.field && worldTakes(this.world, def)) return (this.world.settings as unknown as Record<string, SettingValue>)[def.field] ?? def.default;
    // A match rule that is no setting: as the match plays it (its default where none runs, or its mode has no such rule).
    if (def.apply === "rule") return (def.rule !== undefined && worldTakes(this.world, def) ? this.world.matchRules?.get(def.rule) : undefined) ?? def.default;
    if (def.apply === "window") return this.targets.window?.mode ?? def.default;
    return this.store.get(id);
  }

  /** Is it what its definition says by default? */
  isDefault(id: string): boolean {
    return this.get(id) === SETTINGS.get(id).default;
  }

  /**
   * Set `id` to `raw`: validated, kept when its definition is remembered, applied now. Returns what it is now, or
   * undefined when `raw` is not a value of it (or `id` no setting): nothing changed then.
   */
  set(id: string, raw: unknown): SettingValue | undefined {
    const def = SETTINGS.find(id);
    const value = def ? this.put(def, raw) : undefined;
    if (def && value !== undefined) this.followPresets(def, value);
    return value;
  }

  /** Back to its default (a window's mode is left as it is: it is the app's to keep). */
  reset(id: string): void {
    const def = SETTINGS.find(id);
    if (def && def.apply !== "window") this.set(id, def.default);
  }

  /** Each of `ids` back to its default. */
  resetAll(ids: readonly string[]): void {
    for (const id of ids) this.reset(id);
  }

  /** Hear every change made through the host; returns the way to stop. */
  on(fn: SettingsListener): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  /** What the player keeps of the world's settings, by field: what a game starts from (store.ts `fields`). */
  fields(playerOnly = false): Partial<SandboxSettings> {
    return this.store.fields(playerOnly);
  }

  /** Every action's bindings as the store holds them. */
  bindings(): Bindings {
    return storedBindings(this.store);
  }

  /**
   * The window's mode changed outside the page (F11, the app's own), or was first heard (`before` null: until then the
   * setting read its default): those who show it hear of it.
   */
  windowChanged(mode: string, before: string | null): void {
    const def = SETTINGS.all.find((d) => d.apply === "window");
    if (!def) return;
    const was = before ?? String(def.default);
    if (mode !== was) for (const fn of [...this.listeners]) fn(def, mode, was);
  }

  private put(def: SettingDef, raw: unknown): SettingValue | undefined {
    const value = settingValue(def, raw);
    if (value === undefined) return undefined;
    // A rule of a match the player does not run (a server's elsewhere) is not the page's to change: nothing is set, nothing kept.
    if (def.scope === "match" && this.world?.guest) return undefined;
    const before = this.get(def.id);
    if (def.remembered) this.store.set(def.id, value);
    applySetting(def, value, this.targets);
    if (value !== before) for (const fn of [...this.listeners]) fn(def, value, before);
    return value;
  }

  /**
   * A preset picked sets its parts; a part changed, and the preset that names it reads what its parts are now. A pick
   * that brings other settings with it (`sets`) sets them once, one way.
   */
  private followPresets(def: SettingDef, value: SettingValue): void {
    const parts = def.presets?.[String(value)];
    if (parts) for (const [id, v] of Object.entries(parts)) this.putById(id, v);
    const also = def.sets?.[String(value)];
    if (also) for (const [id, v] of Object.entries(also)) this.putById(id, v);
    for (const preset of SETTINGS.all) {
      if (!preset.presets || preset.id === def.id) continue;
      if (!Object.values(preset.presets).some((p) => def.id in p)) continue;
      const now = Object.entries(preset.presets).find(([, p]) => Object.entries(p).every(([id, v]) => this.get(id) === v))?.[0] ?? CUSTOM;
      if (now !== this.get(preset.id)) this.putById(preset.id, now);
    }
  }

  private putById(id: string, raw: unknown): void {
    const def = SETTINGS.find(id);
    if (def) this.put(def, raw);
  }
}

/** Does the page's address ask for the shot harness's page (`?manual`: the defaults, nothing remembered)? */
const manualPage = (): boolean => typeof location !== "undefined" && new URLSearchParams(location.search).has("manual");

/**
 * A host for a world that was given none (a game on its own: a test, a headless game): over the page's storage —
 * none on the shot harness's page —, with that world attached.
 */
export function standaloneHost(world: SettingsWorld, storage: SettingStorage | null = manualPage() ? null : browserStorage()): SettingsHost {
  const host = new SettingsHost(new SettingsStore(storage));
  host.attach(world);
  return host;
}
