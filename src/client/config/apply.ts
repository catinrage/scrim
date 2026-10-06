/**
 * How a setting applies, live (shell.md SH.4: "one function applies a
 * change"): `applySetting` carries a definition's value to where the
 * definition's kind says it goes (client/config/registry.ts `ApplyKind`) —
 * the world that runs, the page, the input devices, the desktop app's window.
 *
 * A setting of the world is written into the world's settings and the world
 * is told (`applySettings`): the game then asks the sim for what is a rule of
 * the match by an action (client/match-settings.ts) — nothing here writes the
 * sim — and brings its camera, its quality and its controls in line. A
 * backdrop (the match behind the main menu) takes the player's own settings
 * and none of a match's: its hour and its weather are its stage's.
 */
import { compileBindings, type BindingTable, type Bindings } from "../../core/bindings";
import type { SandboxSettings } from "../settings";
import type { ApplyKind, SettingDef, SettingValue } from "./registry";

/** The world a setting applies to: a match, or the menu's backdrop (client/game.ts `Game`). */
export interface SettingsWorld {
  readonly settings: SandboxSettings;
  applySettings(): void;
  /** Nobody plays it (the main menu's): a match's own settings are not its. */
  readonly backdrop?: boolean;
  /** The player does not run it (a server's match elsewhere): its rules are its server's, and the page changes none. */
  readonly guest?: boolean;
  /** Its match rules (sim/match-rules/), as it plays them and as they are asked for (client/match-rule-port.ts); absent: none to ask. */
  readonly matchRules?: MatchRulePort;
}

/** A world's match rules: one as it is now (undefined: no such rule in its match), and the way to ask for another (false: not taken). */
export interface MatchRulePort {
  get(id: string): SettingValue | undefined;
  set(id: string, value: SettingValue): boolean;
}

/** The page's root, as far as a setting touches it (the document's element). */
export interface PageRoot {
  readonly style: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown };
  readonly dataset: Record<string, string | undefined>;
}

/** The desktop app's window (client/desktop-bridge.ts): its mode as last heard (null: not heard yet), and the way to ask for another. */
export interface WindowPort {
  readonly mode: string | null;
  setMode(mode: string): void;
}

export interface ApplyTargets {
  readonly world: SettingsWorld | null;
  readonly input: { setBindings(table: BindingTable): void } | null;
  readonly root: PageRoot | null;
  readonly window: WindowPort | null;
  /** Every action's bindings as they stand (the one being applied among them). */
  bindings(): Bindings;
}

type Applier = (def: SettingDef, value: SettingValue, t: ApplyTargets) => boolean;

/** Does the world take this setting? A backdrop takes the player's own only. */
export const worldTakes = (world: SettingsWorld | null, def: SettingDef): world is SettingsWorld => world !== null && !(world.backdrop === true && def.scope === "match");

const APPLIERS: Readonly<Record<ApplyKind, Applier>> = {
  field(def, value, t) {
    if (!def.field || !worldTakes(t.world, def)) return false;
    (t.world.settings as unknown as Record<string, SettingValue>)[def.field] = value;
    t.world.applySettings();
    return true;
  },
  page(def, value, t) {
    const root = t.root;
    if (!root) return false;
    if (def.css) {
      if (value === def.default) root.style.removeProperty(def.css);
      else root.style.setProperty(def.css, String(value));
    }
    if (def.flag) {
      if (value === false || value === "") delete root.dataset[def.flag];
      else root.dataset[def.flag] = value === true ? "on" : String(value);
    }
    return true;
  },
  bind(_def, _value, t) {
    if (!t.input) return false;
    t.input.setBindings(compileBindings(t.bindings()));
    return true;
  },
  window(_def, value, t) {
    if (!t.window) return false;
    t.window.setMode(String(value));
    return true;
  },
  // A match rule: through its field of the world's settings where it is one (the game's own requests ask for it), else
  // asked of the match itself.
  rule(def, value, t) {
    if (def.field) return APPLIERS.field(def, value, t);
    if (!def.rule || !worldTakes(t.world, def)) return false;
    return t.world.matchRules?.set(def.rule, value) ?? false;
  },
};

/** Carry `value` of `def` out, now. False when what it applies to is not there (no world yet, no window to ask). */
export function applySetting(def: SettingDef, value: SettingValue, targets: ApplyTargets): boolean {
  return APPLIERS[def.apply](def, value, targets);
}
