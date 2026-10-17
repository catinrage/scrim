/**
 * The registry of settings (docs/plan/milestones/shell.md SH.4): every
 * setting the game has is a definition here — its id, its type (a toggle, a
 * choice, a range, a key binding), what it may be, what it is by default,
 * how it is printed, which tab lists it, whether it is the player's own
 * preference or a rule of the match, and how it applies. Nothing is a
 * setting outside it (tests/settings-registry.test.ts holds the game to
 * that): the settings page lists it tab by tab, the sandbox panel takes its
 * rows from it, the console reads it as its variables.
 *
 * A definition is plain data (sim/registry.ts `Registry`: frozen, no
 * functions), so how one applies is a **kind** the code looks up
 * (client/config/apply.ts):
 *
 *   field   a field of the world's settings (client/settings.ts
 *           `SandboxSettings`): the game reads it, and `applySettings`
 *           carries it out — a rule of the match as an action, never a write
 *           to the sim
 *   page    the page itself: a custom property or a flag on its root
 *   bind    the input devices' bindings (core/bindings.ts)
 *   window  the desktop app's window, through its bridge
 *   rule    a match rule (sim/match-rules/: client/config/defs-rules.ts) — the console's `mp.*` —, asked of the match
 *           that runs (its world's `matchRules`), or through its field of the world's settings where it is one
 *
 * Definitions are added in one fixed order by client/config/index.ts; a
 * test adds its own through tests/test-defs.ts.
 */
import type { PreviewBus } from "../../audio/ui-bus";
import { cleanBinding, slotsOf, tokenLabel } from "../../core/bindings";
import { cleanBinds, readBinds } from "./command-binds";
import { formatRule, ruleById } from "../../sim/match-rules";
import { Registry, TEST_PREFIX } from "../../sim/registry";

export type SettingType = "toggle" | "choice" | "range" | "key" | "text" | "binds";
/** The player's own preference, or a rule of the match (it travels as an action; a server's match has its own). */
export type SettingScope = "player" | "match";
export type ApplyKind = "field" | "page" | "bind" | "window" | "rule";
/** What a setting holds: a toggle's boolean, a range's number, a choice's value, a binding's tokens, a line's text, keys' console lines (command-binds.ts). */
export type SettingValue = boolean | number | string;
/** How a range's number is printed. */
export type FormatKind = "percent" | "tiles" | "metres" | "hour" | "degrees" | "speed" | "number";

/** The tabs of the settings page, in order. */
export const SETTING_TABS = [
  { id: "video", title: "Video", blurb: "What the GPU is asked for, and how the window sits." },
  { id: "audio", title: "Audio", blurb: "How loud the world, the air and the interface are." },
  { id: "controls", title: "Controls", blurb: "Every action and the keys that give it." },
  { id: "game", title: "Game", blurb: "The camera, the crosshair, the HUD and your kit." },
  { id: "access", title: "Accessibility", blurb: "Size, motion, flashes and colours." },
] as const;

export type PageTab = (typeof SETTING_TABS)[number]["id"];
/** Where a setting is listed: a tab of the settings page, the sandbox panel's own (`sandbox`, `debug`), or the match rules' (`match`: the console's alone). */
export type SettingTab = PageTab | "sandbox" | "debug" | "match";

export interface SettingChoice {
  readonly value: string | number;
  readonly label: string;
  /** A word for the value where its label is not one ("½×": "half"): what the console and a panel's control call it. */
  readonly name?: string;
}

export interface SettingDef {
  /** Stable, dotted, lower case: "audio.master", "rules.fog", "bind.fire". What storage and the console name it by. */
  readonly id: string;
  readonly type: SettingType;
  readonly tab: SettingTab;
  /** The heading it stands under in its tab ("": none). */
  readonly group: string;
  readonly label: string;
  /** One line: what it does. */
  readonly help: string;
  readonly scope: SettingScope;
  readonly default: SettingValue;
  /** Kept between sessions (the player's storage); a match's sandbox rules are not: every session starts fair. */
  readonly remembered: boolean;
  readonly apply: ApplyKind;
  /** `field`: the field of `SandboxSettings` it is. */
  readonly field?: string;
  /** `page`: a custom property set on the page's root to the value, or a flag (a data attribute) set to it. */
  readonly css?: string;
  readonly flag?: string;
  /** `bind`: the input action it binds. */
  readonly action?: string;
  /** A range: its bounds, its step, how it prints. */
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly format?: FormatKind;
  /** A line of text: the most characters it holds. */
  readonly maxLength?: number;
  /** A choice: what it may be, in order. */
  readonly choices?: readonly SettingChoice[];
  /**
   * A choice that is a preset: picking one of these values also sets the settings it names (by id), and it reads
   * `custom` — which nobody picks — once they no longer match any.
   */
  readonly presets?: Readonly<Record<string, Readonly<Record<string, SettingValue>>>>;
  /**
   * A choice whose pick also sets other settings (by id), one way: the weather brings its own wind — which may then
   * be changed without the weather reading anything else.
   */
  readonly sets?: Readonly<Record<string, Readonly<Record<string, SettingValue>>>>;
  /** Only where the page runs inside the desktop app (its window's mode). */
  readonly desktop?: boolean;
  /** An audio level: the bus whose level it is — a change is heard as a short sound at that level (audio/previews.ts). */
  readonly preview?: PreviewBus;
  /** A small picture of its value, drawn beside it on the settings page: the figure's name (ui/settings/figures.ts). */
  readonly figure?: string;
  // appended (match rules: client/config/defs-rules.ts)
  /** `rule`: the match rule it is (sim/match-rules/ MATCH_RULES id), whose print it takes. */
  readonly rule?: string;
}

export const SETTINGS = new Registry<SettingDef>("setting");

/** The value a preset reads when its parts match none of its presets. */
export const CUSTOM = "custom";

/** The definition of `id`, or undefined. */
export const settingById = (id: string): SettingDef | undefined => SETTINGS.find(id);

/** The game's own definitions (a test's left out), in order. */
export const shippedSettings = (): SettingDef[] => SETTINGS.all.filter((d) => !d.id.startsWith(TEST_PREFIX));

/** A tab's definitions, in order. */
export const settingsOf = (tab: SettingTab): SettingDef[] => SETTINGS.all.filter((d) => d.tab === tab);

/** The definition that is field `field` of the world's settings, or undefined. */
export const fieldSetting = (field: string): SettingDef | undefined => SETTINGS.all.find((d) => d.apply === "field" && d.field === field);

const round = (v: number): number => Math.round(v * 1e6) / 1e6;

/**
 * `raw` as `def` may hold it: a toggle's boolean; a range's number, brought within its bounds and onto its step; one
 * of a choice's values; a binding's tokens, cleaned. Undefined: not a value of this setting (never trusted, never
 * guessed).
 */
export function settingValue(def: SettingDef, raw: unknown): SettingValue | undefined {
  switch (def.type) {
    case "toggle":
      return typeof raw === "boolean" ? raw : undefined;
    case "range": {
      if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
      const min = def.min ?? 0;
      const max = def.max ?? 1;
      const step = def.step ?? 0;
      const v = Math.min(max, Math.max(min, raw));
      return step > 0 ? Math.min(max, round(min + Math.round((v - min) / step) * step)) : v;
    }
    case "choice":
      return def.choices?.some((c) => c.value === raw) ? (raw as string | number) : undefined;
    case "key":
      return typeof raw === "string" ? cleanBinding(raw) : undefined;
    case "text":
      // As typed (a space at its end too: the line is being written), without what no line holds, and no longer than it may be.
      return typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, def.maxLength ?? TEXT_MAX) : undefined;
    case "binds":
      return cleanBinds(raw);
  }
}

/** The most characters a line of text holds where its definition does not say. */
const TEXT_MAX = 64;

const YES = new Set(["1", "on", "true", "yes"]);
const NO = new Set(["0", "off", "false", "no"]);

/** What a line of text names for `def` (the console's `set audio.master 0.5`): its value, or undefined. */
export function parseSetting(def: SettingDef, text: string): SettingValue | undefined {
  const t = text.trim();
  if (def.type === "toggle") return YES.has(t.toLowerCase()) ? true : NO.has(t.toLowerCase()) ? false : undefined;
  if (def.type === "range") return t === "" ? undefined : settingValue(def, Number(t));
  if (def.type === "key") return settingValue(def, t);
  if (def.type === "text" || def.type === "binds") return settingValue(def, t);
  const lower = t.toLowerCase();
  const hit = def.choices?.find((c) => String(c.value).toLowerCase() === lower) ?? def.choices?.find((c) => c.label.toLowerCase() === lower);
  return hit?.value;
}

const two = (n: number): string => String(n).padStart(2, "0");

/** A range's number as print. */
export function formatNumber(kind: FormatKind | undefined, v: number): string {
  switch (kind) {
    case "percent":
      return `${Math.round(v * 100)} %`;
    case "tiles":
      return `${v.toFixed(1)} tiles`;
    case "metres":
      return `${v.toFixed(1)} m`;
    case "hour": {
      const minutes = Math.round((((v % 24) + 24) % 24) * 60) % 1440;
      return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
    }
    case "degrees":
      return `${Math.round(v)}°`;
    case "speed":
      return `${v.toFixed(1)} m/s`;
    default:
      return String(round(v));
  }
}

/** A value of `def` as the settings page prints it: "On", "High", "80 %", "W · ↑ · RT", "Not bound". */
export function formatSetting(def: SettingDef, value: SettingValue): string {
  switch (def.type) {
    case "toggle":
      return value === true ? "On" : "Off";
    case "range": {
      // (A match rule prints as the menu prints it: sim/match-rules/ `formatRule`.)
      const rule = def.rule !== undefined ? ruleById(def.rule) : undefined;
      return rule ? formatRule(rule, Number(value)) : formatNumber(def.format, Number(value));
    }
    case "choice":
      return def.choices?.find((c) => c.value === value)?.label ?? String(value);
    case "key": {
      const caps = slotsOf(String(value)).filter((t) => t !== "");
      return caps.length > 0 ? caps.map(tokenLabel).join(" · ") : "Not bound";
    }
    case "text":
      return String(value);
    case "binds": {
      const binds = readBinds(String(value));
      return binds.length > 0 ? binds.map((b) => `${tokenLabel(b.token)}: ${b.line}`).join(" · ") : "None";
    }
  }
}

/** A definition without the keys that are undefined (a registry holds plain data: nothing undefined). */
export function plain<T extends object>(def: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(def)) if (v !== undefined) out[k] = v;
  return out as T;
}
