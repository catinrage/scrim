/**
 * Static package data schema & applier (`data/attributes.json`, `data/teams.json`).
 *
 * Keeps global content registries and `contentHash()` 100% untouched and deterministic:
 * - Rules and mode options merge cleanly into match recipes / server config.
 * - Weapon and player tuning knobs apply per-match on the authoritative `Sim` via deterministic `sim.hooks`.
 * - Team display overrides (custom names/colors) apply per-match without mutating `TEAMS`.
 */
import { registerCustomModels } from "../client/looks/custom-models";
import { cleanRules } from "../sim/rules-check";
import type { Sim } from "../sim/sim";
import type { SimRules } from "../sim/state";
import type { WeatherKind } from "../sim/weather-mix";
import { installCustomItems, type CustomItemSpec } from "./items";
import { installCustomVfx, type VfxRecipe } from "./vfx";
import { cleanManifestText, parseSafeJson, type ClientPackageManifest, type PackageManifest } from "./manifest";
import type { PackageModelsData } from "./models";

export const PACKAGE_DATA_BYTES_MOST = 512 * 1024;
const MAX_WEAPON_OVERRIDES = 128;
const MAX_TEAM_OVERRIDES = 16;
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MODE_OPTION_KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

/** Per-weapon tuning multipliers declared in `data/attributes.json` (keyed by item id). */
export interface WeaponAttributeOverride {
  readonly damageScale?: number;
  readonly fireRateScale?: number;
  readonly magScale?: number;
  readonly reloadScale?: number;
  readonly spreadScale?: number;
  readonly moveSpeedScale?: number;
}

/** Per-player tuning overrides declared in `data/attributes.json`. */
export interface PlayerAttributeOverride {
  readonly maxHp?: number;
  readonly armour?: number;
  readonly speedScale?: number;
  readonly reloadScale?: number;
}

/** Validated `data/attributes.json` payload. */
export interface PackageAttributesData {
  readonly rules?: Partial<SimRules>;
  readonly modeOptions?: Readonly<Record<string, number>>;
  readonly player?: PlayerAttributeOverride;
  readonly weapons?: Readonly<Record<string, WeaponAttributeOverride>>;
}

/** Custom team display override declared in `data/teams.json`. */
export interface TeamDisplayOverride {
  readonly index?: number;
  readonly id?: string;
  readonly name?: string;
  readonly shortName?: string;
  readonly color?: string;
}

/** All parsed static JSON data carried by a package. */
export interface PackageDataBundle {
  readonly attributes?: PackageAttributesData;
  readonly teams?: readonly TeamDisplayOverride[];
  readonly items?: readonly CustomItemSpec[];
  readonly models?: PackageModelsData;
  readonly vfx?: readonly VfxRecipe[];
}

/** Effective match setup merged from a package manifest and its `data/*` files. */
export interface PackageMatchConfig {
  readonly baseMode: string;
  readonly rules: Partial<SimRules>;
  readonly modeOptions: Readonly<Record<string, number>>;
  readonly hour?: number;
  readonly weather?: WeatherKind;
  readonly bots?: readonly number[];
  readonly maxPlayers?: number;
  readonly data?: PackageDataBundle;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const bounded = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null;

/** Parse and strictly validate `data/attributes.json`. Throws with a clear message on invalid input. */
export function parseAttributesData(rawJson: string): PackageAttributesData {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > PACKAGE_DATA_BYTES_MOST) {
    throw new Error("Invalid package attributes: empty or exceeds size limit");
  }
  const parsed = parseSafeJson(rawJson);
  if (!isRecord(parsed)) throw new Error("Invalid package attributes: root must be a JSON object");

  let rules: Partial<SimRules> | undefined;
  if (parsed.rules !== undefined) {
    if (!isRecord(parsed.rules)) throw new Error("Invalid package attributes: rules must be an object");
    const cleaned = cleanRules(parsed.rules);
    if (Object.keys(cleaned).length > 0) rules = cleaned;
  }

  let modeOptions: Record<string, number> | undefined;
  if (parsed.modeOptions !== undefined) {
    if (!isRecord(parsed.modeOptions)) throw new Error("Invalid package attributes: modeOptions must be an object");
    const entries = Object.entries(parsed.modeOptions);
    if (entries.length > 32) throw new Error("Invalid package attributes: too many modeOptions");
    modeOptions = {};
    for (const [k, v] of entries) {
      if (!MODE_OPTION_KEY_RE.test(k) || typeof v !== "number" || !Number.isFinite(v)) {
        throw new Error(`Invalid package attributes: bad modeOptions.${k}`);
      }
      modeOptions[k] = v;
    }
  }

  let player: PlayerAttributeOverride | undefined;
  if (parsed.player !== undefined) {
    if (!isRecord(parsed.player)) throw new Error("Invalid package attributes: player must be an object");
    const p: Record<string, number> = {};
    if (parsed.player.maxHp !== undefined) {
      const n = bounded(parsed.player.maxHp, 1, 10000);
      if (n === null) throw new Error("Invalid package attributes: player.maxHp must be 1..10000");
      p.maxHp = Math.round(n);
    }
    if (parsed.player.armour !== undefined) {
      const n = bounded(parsed.player.armour, 0, 1000);
      if (n === null) throw new Error("Invalid package attributes: player.armour must be 0..1000");
      p.armour = Math.round(n);
    }
    if (parsed.player.speedScale !== undefined) {
      const n = bounded(parsed.player.speedScale, 0.2, 4);
      if (n === null) throw new Error("Invalid package attributes: player.speedScale must be 0.2..4");
      p.speedScale = n;
    }
    if (parsed.player.reloadScale !== undefined) {
      const n = bounded(parsed.player.reloadScale, 0.1, 10);
      if (n === null) throw new Error("Invalid package attributes: player.reloadScale must be 0.1..10");
      p.reloadScale = n;
    }
    if (Object.keys(p).length > 0) player = p as PlayerAttributeOverride;
  }

  let weapons: Record<string, WeaponAttributeOverride> | undefined;
  if (parsed.weapons !== undefined) {
    if (!isRecord(parsed.weapons)) throw new Error("Invalid package attributes: weapons must be an object");
    const entries = Object.entries(parsed.weapons);
    if (entries.length > MAX_WEAPON_OVERRIDES) throw new Error("Invalid package attributes: too many weapon overrides");
    weapons = {};
    for (const [itemId, rawSpec] of entries) {
      if (!ID_RE.test(itemId)) throw new Error(`Invalid package attributes: bad weapon id "${itemId}"`);
      if (!isRecord(rawSpec)) throw new Error(`Invalid package attributes: weapons.${itemId} must be an object`);
      const spec: Record<string, number> = {};
      for (const [field, val] of Object.entries(rawSpec)) {
        if (field === "damageScale" || field === "fireRateScale" || field === "magScale" || field === "reloadScale" || field === "spreadScale" || field === "moveSpeedScale") {
          const n = bounded(val, 0.05, 20);
          if (n === null) throw new Error(`Invalid package attributes: weapons.${itemId}.${field} must be 0.05..20`);
          spec[field] = n;
        } else {
          throw new Error(`Invalid package attributes: unknown weapon field "${field}"`);
        }
      }
      if (Object.keys(spec).length > 0) weapons[itemId] = spec as WeaponAttributeOverride;
    }
  }

  return {
    ...(rules ? { rules } : {}),
    ...(modeOptions && Object.keys(modeOptions).length > 0 ? { modeOptions } : {}),
    ...(player ? { player } : {}),
    ...(weapons && Object.keys(weapons).length > 0 ? { weapons } : {}),
  };
}

/** Parse and strictly validate `data/teams.json` (array of team display overrides, or `{ teams: [...] }`). */
export function parseTeamsData(rawJson: string): readonly TeamDisplayOverride[] {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > PACKAGE_DATA_BYTES_MOST) {
    throw new Error("Invalid package teams: empty or exceeds size limit");
  }
  const parsed = parseSafeJson(rawJson);
  const rawList = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed.teams) ? parsed.teams : null;
  if (!rawList || rawList.length > MAX_TEAM_OVERRIDES) {
    throw new Error("Invalid package teams: expected an array of up to 16 team overrides");
  }
  return rawList.map((entry, idx) => {
    if (!isRecord(entry)) throw new Error(`Invalid package teams: teams[${idx}] must be an object`);
    let index: number | undefined;
    if (entry.index !== undefined) {
      if (typeof entry.index !== "number" || !Number.isInteger(entry.index) || entry.index < 0 || entry.index >= 8) {
        throw new Error(`Invalid package teams: teams[${idx}].index must be an integer 0..7`);
      }
      index = entry.index;
    }
    let id: string | undefined;
    if (entry.id !== undefined) {
      if (typeof entry.id !== "string" || !ID_RE.test(entry.id)) {
        throw new Error(`Invalid package teams: teams[${idx}].id is invalid`);
      }
      id = entry.id;
    }
    let name: string | undefined;
    if (entry.name !== undefined) {
      if (typeof entry.name !== "string") throw new Error(`Invalid package teams: teams[${idx}].name must be a string`);
      const cleaned = cleanManifestText(entry.name, 32);
      if (cleaned) name = cleaned;
    }
    let shortName: string | undefined;
    if (entry.shortName !== undefined) {
      if (typeof entry.shortName !== "string") throw new Error(`Invalid package teams: teams[${idx}].shortName must be a string`);
      const cleaned = cleanManifestText(entry.shortName, 8);
      if (cleaned) shortName = cleaned;
    }
    let color: string | undefined;
    if (entry.color !== undefined) {
      if (typeof entry.color !== "string" || !HEX_COLOR_RE.test(entry.color)) {
        throw new Error(`Invalid package teams: teams[${idx}].color must be a #RRGGBB hex color`);
      }
      color = entry.color.toLowerCase();
    }
    return {
      ...(index !== undefined ? { index } : {}),
      ...(id ? { id } : {}),
      ...(name ? { name } : {}),
      ...(shortName ? { shortName } : {}),
      ...(color ? { color } : {}),
    };
  });
}

/** Merge manifest defaults and `data/attributes.json` into a clean match config without mutating global registries. */
export function mergePackageMatchConfig(
  manifest: Pick<PackageManifest | ClientPackageManifest, "baseMode" | "rules" | "modeOptions" | "defaultHour" | "defaultWeather" | "bots" | "maxPlayers">,
  data?: PackageDataBundle,
): PackageMatchConfig {
  const mergedRules = cleanRules({ ...(data?.attributes?.rules ?? {}), ...(manifest.rules ?? {}) });
  const mergedModeOptions: Record<string, number> = {
    ...(data?.attributes?.modeOptions ?? {}),
    ...(manifest.modeOptions ?? {}),
  };
  return {
    baseMode: manifest.baseMode ?? "dm",
    rules: mergedRules,
    modeOptions: mergedModeOptions,
    ...(manifest.defaultHour !== undefined ? { hour: manifest.defaultHour } : {}),
    ...(manifest.defaultWeather ? { weather: manifest.defaultWeather } : {}),
    ...(manifest.bots ? { bots: [...manifest.bots] } : {}),
    ...(manifest.maxPlayers !== undefined ? { maxPlayers: manifest.maxPlayers } : {}),
    ...(data ? { data } : {}),
  };
}

/**
 * Apply package static data (`data/attributes.json` weapon & player tuning, `data/items.json` custom items)
 * deterministically to an authoritative `Sim`. Returns a cleanup function that detaches hooks and restores
 * custom package items cleanly on match end. Never mutates built-in content registries or `contentHash()`.
 */
export function applyPackageDataToSim(sim: Sim, data: PackageDataBundle | undefined): () => void {
  if (!data) return () => {};
  const offs: (() => void)[] = [];

  try {
    // Register custom 3D models BEFORE custom items so `data/items.json` `look` references resolve immediately.
    if (data.models) {
      offs.push(registerCustomModels(data.models));
    }
    if (data.items && data.items.length > 0) {
      offs.push(installCustomItems(data.items));
    }
  } catch (err) {
    for (let i = offs.length - 1; i >= 0; i--) offs[i]!();
    throw err;
  }
  if (data.vfx && data.vfx.length > 0) {
    offs.push(installCustomVfx(data.vfx));
  }

  const releaseAll = (): void => {
    for (let i = offs.length - 1; i >= 0; i--) offs[i]!();
  };

  const attrs = data.attributes;
  if (!attrs) return releaseAll;

  const weapons = attrs.weapons;
  if (weapons && Object.keys(weapons).length > 0) {
    offs.push(
      sim.hooks.fire.add((_ctx, p) => {
        const spec = weapons[p.item];
        if (!spec) return undefined;
        const changes: { damage?: number; spreadScale?: number } = {};
        if (spec.damageScale !== undefined && p.damage >= 0) changes.damage = p.damage * spec.damageScale;
        if (spec.spreadScale !== undefined) changes.spreadScale = p.spreadScale * spec.spreadScale;
        return Object.keys(changes).length > 0 ? changes : undefined;
      }),
    );
  }

  const player = attrs.player;
  if (player) {
    const applyVitals = (soldierId: number): void => {
      const s = sim.soldier(soldierId);
      if (!s || !s.alive) return;
      if (player.maxHp !== undefined) s.hp = player.maxHp;
      if (player.armour !== undefined) s.armour = player.armour;
    };
    for (const s of sim.state.soldiers) applyVitals(s.id);
    offs.push(
      sim.hooks.spawn.add((_ctx, p) => {
        // Queue vitals update on the post-spawn tick so spawn completes first.
        applyVitals(p.soldierId);
        return undefined;
      }),
    );
    offs.push(
      sim.hooks.postStep.add((ctx) => {
        for (const s of ctx.state.soldiers) {
          if (!s.alive) continue;
          if (player.maxHp !== undefined && s.hp > player.maxHp) s.hp = player.maxHp;
          if (player.armour !== undefined && s.spawnGuard > 0 && s.armour < player.armour) s.armour = player.armour;
        }
      }),
    );
  }

  return releaseAll;
}
