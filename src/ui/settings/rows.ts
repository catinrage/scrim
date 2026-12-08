/**
 * What the settings page lists (shell.md SH.4), read off the registry of
 * settings (client/config) and never kept here: a tab's rows — each setting
 * of the tab in the registry's order, then the tab's reset — and how a row
 * prints: its label, its value as words, whether it can be stepped back or
 * on, how far along its slider it is, whether it is still its default.
 *
 * Pure: the registry and the values are handed in.
 */
import { CUSTOM, formatSetting, SETTING_TABS, settingById, settingsOf, settingValue, type PageTab, type SettingDef, type SettingValue } from "../../client/config";
import { conflictsOf, slotsOf, tokenLabel, type BindableAction, type Bindings } from "../../core/bindings";
import { readBinds } from "../../client/config/command-binds";
import type { FieldKind, FieldView } from "../kit/field";
import type { KeySlotView } from "../kit/keys";
import { figureOf, type ValueOf } from "./figures";

/** A row of a tab: a setting on a line, a line to type on, an action's keys, a desktop utility action, or the tab's reset. */
export type SettingsRow =
  | { readonly kind: "field"; readonly def: SettingDef }
  | { readonly kind: "text"; readonly def: SettingDef }
  | { readonly kind: "keys"; readonly def: SettingDef }
  /** The keys that run console lines (client/config/command-binds.ts): a list, each with its way to take it away. */
  | { readonly kind: "binds"; readonly def: SettingDef }
  /** A one-shot local utility action (e.g., exporting a local bug report zip in the desktop app). */
  | { readonly kind: "action"; readonly id: string; readonly group: string; readonly label: string; readonly help: string }
  | { readonly kind: "reset"; readonly label: string };

/** What the page knows of where it runs. */
export interface PageEnv {
  /** Inside the desktop app, its bridge there: the window's rows show. */
  readonly desktop: boolean;
  /** Desktop bridge supports exporting a local zero-telemetry bug report zip. */
  readonly bugReport?: boolean;
  /** Settings page offers a manual "Check for updates" button (Main Menu Settings). */
  readonly checkUpdates?: boolean;
}

/** The rows of `tab`: its settings (the desktop app's own only there), any local desktop actions, then its reset. */
export function rowsOf(tab: PageTab, env: PageEnv): SettingsRow[] {
  const rows: SettingsRow[] = settingsOf(tab)
    .filter((d) => env.desktop || d.desktop !== true)
    .map((def) => ({ kind: def.type === "key" ? "keys" : def.type === "text" ? "text" : def.type === "binds" ? "binds" : "field", def }));
  if (tab === "game" && env.checkUpdates === true) {
    rows.push({
      kind: "action",
      id: "check-updates",
      group: "Diagnostics",
      label: "Check for updates",
      help: "Check GitHub Releases right now for a newer version of Scrim.",
    });
  }
  if (tab === "game" && env.bugReport === true) {
    rows.push({
      kind: "action",
      id: "export-bug-report",
      group: "Diagnostics",
      label: "Export bug report",
      help: "Save a local diagnostic zip (zero telemetry), then create a GitHub issue at github.com/catinrage/scrim/issues and attach the file.",
    });
  }
  const title = SETTING_TABS.find((t) => t.id === tab)?.title ?? tab;
  rows.push({ kind: "reset", label: tab === "controls" ? "Reset all controls" : `Reset ${title.toLowerCase()}` });
  return rows;
}

/** The ids a tab's reset puts back (the window's mode is the app's own, and is left). */
export const resetIds = (rows: readonly SettingsRow[]): string[] => rows.flatMap((r) => (r.kind !== "reset" && r.kind !== "action" && r.def.apply !== "window" ? [r.def.id] : []));

/** The kit's field a setting is shown with. */
export const fieldKind = (def: SettingDef): FieldKind => (def.type === "toggle" ? "switch" : def.type === "range" ? "range" : "step");

/** The values a player steps a choice through: all of them but `custom`, which is what its parts are, not something to pick. */
export const pickable = (def: SettingDef): readonly (string | number)[] => (def.choices ?? []).map((c) => c.value).filter((v) => v !== CUSTOM);

/** How far a key press or a d-pad tap moves a range: a twentieth of it, on its step. */
export function nudgeOf(def: SettingDef): number {
  const span = (def.max ?? 1) - (def.min ?? 0);
  const step = def.step ?? span / 20;
  return Math.max(step, Math.round(span / 20 / step) * step);
}

/** `def`'s value stepped back or on from `value`; the same value when there is nowhere to go. */
export function stepped(def: SettingDef, value: SettingValue, dir: 1 | -1): SettingValue {
  if (def.type === "toggle") return dir > 0;
  if (def.type === "range") return settingValue(def, Number(value) + dir * nudgeOf(def)) ?? value;
  if (def.type !== "choice") return value;
  const values = pickable(def);
  const at = values.indexOf(value as string | number);
  // From `custom` (after the last): back to the last preset; on, nowhere.
  if (at < 0) return dir < 0 && values.length > 0 ? values[values.length - 1]! : value;
  return values[Math.min(values.length - 1, Math.max(0, at + dir))]!;
}

/** `def`'s value this far along its slider (0..1), on its step. */
export function draggedTo(def: SettingDef, fraction: number): SettingValue | undefined {
  const min = def.min ?? 0;
  return settingValue(def, min + Math.min(1, Math.max(0, fraction)) * ((def.max ?? 1) - min));
}

/** A field as the kit prints it; `get`: the other settings' values, for a picture that shows more than its own (figures.ts). */
export function fieldView(def: SettingDef, value: SettingValue, get: ValueOf = (id) => (id === def.id ? value : (settingById(id)?.default ?? ""))): FieldView {
  const changed = value !== def.default;
  const tag = def.scope === "match" ? "Match rule" : "";
  const print = formatSetting(def, value);
  if (def.type === "toggle") return { label: def.label, value: print, on: value === true, changed, tag };
  if (def.type === "range") {
    const min = def.min ?? 0;
    const span = (def.max ?? 1) - min;
    return { label: def.label, value: print, fraction: span > 0 ? (Number(value) - min) / span : 0, changed, tag };
  }
  return { label: def.label, value: print, less: stepped(def, value, -1) !== value, more: stepped(def, value, 1) !== value, changed, tag, figure: figureOf(def, value, get) };
}

const SLOT_NAMES = ["Key 1", "Key 2", "Gamepad"] as const;

/**
 * An action's three slots as the kit prints them: the cap of each, the one in focus (`slot`; −1: none), the one that
 * waits for a key (`capturing`), and any whose key another action holds too.
 */
export function slotViews(def: SettingDef, bindings: Bindings, slot: number, capturing: boolean): KeySlotView[] {
  const action = def.action as BindableAction;
  return slotsOf(bindings[action] ?? "").map((token, i) => ({
    label: token === "" ? "" : tokenLabel(token),
    state: i !== slot ? "rest" : capturing ? "capture" : "focus",
    clash: conflictsOf(bindings, action, token).length > 0,
    name: SLOT_NAMES[i]!,
  }));
}

/** A key's console line as the page lists it: its cap, its line, and whether it is the one in focus. */
export interface BindView {
  readonly key: string;
  readonly line: string;
  readonly focus: boolean;
}

/** The console binds `value` holds, as the page lists them; `slot`: the one in focus (−1: none). */
export const bindViews = (value: SettingValue, slot: number): BindView[] => readBinds(String(value)).map((b, i) => ({ key: tokenLabel(b.token), line: b.line, focus: i === slot }));

/** How many console binds `value` holds. */
export const bindCount = (value: SettingValue): number => readBinds(String(value)).length;
