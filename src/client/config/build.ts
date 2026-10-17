/**
 * Short hands for writing a setting's definition (client/config/registry.ts):
 * one call a row, typed by what it is. A definition of a field of the world's
 * settings takes its default from `DEFAULT_SETTINGS`, so the two never differ.
 */
import type { BindableAction } from "../../core/bindings";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../settings";
import { plain, type FormatKind, type SettingChoice, type SettingDef, type SettingScope, type SettingTab, type SettingValue } from "./registry";

/** What every definition says of itself. */
export interface Row {
  readonly id: string;
  readonly tab: SettingTab;
  /** The heading it stands under ("": none). */
  readonly group?: string;
  readonly label: string;
  readonly help: string;
  /** Default: the player's own. */
  readonly scope?: SettingScope;
  /** Default: remembered when it is the player's own, not when it is the match's. */
  readonly remembered?: boolean;
  readonly desktop?: boolean;
  /** An audio level: the bus it is (registry.ts `preview`). */
  readonly preview?: SettingDef["preview"];
  /** A picture of its value beside it (registry.ts `figure`). */
  readonly figure?: string;
}

type FieldOf<T> = { [K in keyof SandboxSettings]: SandboxSettings[K] extends T ? K : never }[keyof SandboxSettings];

function base(row: Row, more: Partial<SettingDef> & Pick<SettingDef, "type" | "apply" | "default">): SettingDef {
  const scope = row.scope ?? "player";
  return plain({
    id: row.id,
    tab: row.tab,
    group: row.group ?? "",
    label: row.label,
    help: row.help,
    scope,
    remembered: row.remembered ?? scope === "player",
    desktop: row.desktop,
    preview: row.preview,
    figure: row.figure,
    ...more,
  }) as SettingDef;
}

/** A switch that is a field of the world's settings. */
export const toggle = (field: FieldOf<boolean>, row: Row): SettingDef => base(row, { type: "toggle", apply: "field", field, default: DEFAULT_SETTINGS[field] });

/** A number that is a field of the world's settings, between `min` and `max` on `step`. */
export const range = (field: FieldOf<number>, row: Row & { readonly min: number; readonly max: number; readonly step: number; readonly format: FormatKind }): SettingDef =>
  base(row, { type: "range", apply: "field", field, default: DEFAULT_SETTINGS[field], min: row.min, max: row.max, step: row.step, format: row.format });

/** One of a few values that is a field of the world's settings; `presets`: picking one sets other settings too. */
export const choice = (field: FieldOf<string | number>, row: Row & { readonly choices: readonly SettingChoice[]; readonly presets?: SettingDef["presets"]; readonly sets?: SettingDef["sets"] }): SettingDef =>
  base(row, { type: "choice", apply: "field", field, default: DEFAULT_SETTINGS[field], choices: row.choices, presets: row.presets, sets: row.sets });

/** A line of text that is a field of the world's settings, of `max` characters at most. */
export const text = (field: FieldOf<string>, row: Row & { readonly max: number }): SettingDef => base(row, { type: "text", apply: "field", field, default: DEFAULT_SETTINGS[field], maxLength: row.max });

/** A number the page itself takes: a custom property on its root. */
export const pageRange = (css: string, row: Row & { readonly value: number; readonly min: number; readonly max: number; readonly step: number; readonly format: FormatKind }): SettingDef =>
  base(row, { type: "range", apply: "page", css, default: row.value, min: row.min, max: row.max, step: row.step, format: row.format });

/** A switch the page itself takes: a flag on its root. */
export const pageToggle = (flag: string, row: Row & { readonly value: boolean }): SettingDef => base(row, { type: "toggle", apply: "page", flag, default: row.value });

/** The keys of an input action. */
export const binding = (action: BindableAction, keys: string, row: Row): SettingDef => base(row, { type: "key", apply: "bind", action, default: keys });

/** The desktop app's window. */
export const windowChoice = (row: Row & { readonly value: SettingValue; readonly choices: readonly SettingChoice[] }): SettingDef =>
  base({ ...row, desktop: true, remembered: false }, { type: "choice", apply: "window", default: row.value, choices: row.choices });

/** Choices from a list of names: each its own label, capitalised. */
export const named = (values: readonly string[], labels: Readonly<Record<string, string>> = {}): SettingChoice[] =>
  values.map((v) => ({ value: v, label: labels[v] ?? v.charAt(0).toUpperCase() + v.slice(1) }));

/** Keys that run console lines (command-binds.ts): applied as the bindings are — a key given a line is no action's. */
export const commandBinds = (row: Row): SettingDef => base(row, { type: "binds", apply: "bind", default: "" });
