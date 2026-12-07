/**
 * Data-Driven Custom Items (`data/items.json`, M13):
 * Allows custom game packages to define custom weapons and items purely as JSON data —
 * cloning a shipped base item's behaviour, model, and look while overriding stats, hex tint,
 * and synthesized sound recipe, with ZERO client code execution.
 *
 * Installed per match via `Registry.installPackage` (never mutates built-in catalogues or
 * `contentHash()`), and cleanly removed on match teardown.
 */
import { clearItemLookCache, ITEM_LOOKS, type ItemLook, type ShotVoice } from "../client/looks";
import { MODELS } from "../client/looks/models";
import { ITEMS } from "../sim/content";
import type { ItemDef } from "../sim/items/types";
import { TEST_PREFIX } from "../sim/registry";
import { cleanManifestText, parseSafeJson } from "./manifest";

export const PACKAGE_ITEMS_BYTES_MOST = 512 * 1024;
export const MAX_CUSTOM_ITEMS = 64;

const CUSTOM_ITEM_ID_RE = /^[a-z][a-z0-9._-]{1,47}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Pure-data sound shaping presets that modulate a cloned item's synthesized shot voice. */
export const CUSTOM_SOUND_RECIPES = ["default", "heavy", "crisp", "suppressed", "cannon", "deep", "snap"] as const;
export type CustomSoundRecipe = (typeof CUSTOM_SOUND_RECIPES)[number];

/** One validated custom weapon/item entry from `data/items.json`. */
export interface CustomItemSpec {
  readonly id: string;
  /** Shipped base item id whose behaviour, model, and look are cloned. */
  readonly base: string;
  /** Human display name (HUD, kill feed, pickup hint). */
  readonly name: string;
  /** Optional custom 3D model id (from `data/models.json`) or shipped model/item look id. */
  readonly look?: string;
  readonly damage?: number;
  /** Rounds / swings per minute (RPM). */
  readonly fireRate?: number;
  /** Magazine capacity (rounds). */
  readonly magSize?: number;
  /** Standing base spread half-angle (radians). */
  readonly spread?: number;
  /** Effective range (m) for hitscan guns or reach (m) for melee. */
  readonly range?: number;
  /** Weight (kg). */
  readonly weight?: number;
  /** Optional `#RRGGBB` visual tint metadata. */
  readonly tint?: string;
  /** Optional sound recipe preset (`heavy`, `suppressed`, …) or another shipped item's id. */
  readonly sound?: string;
}

type Mutable<T> = T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const bounded = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null;

const ALLOWED_KEYS: ReadonlySet<string> = new Set([
  "id",
  "base",
  "name",
  "look",
  "damage",
  "fireRate",
  "magSize",
  "spread",
  "range",
  "weight",
  "tint",
  "sound",
]);

function isBuiltinItem(id: string): boolean {
  return ITEMS.all.some((d) => d.id === id && !d.id.startsWith(TEST_PREFIX));
}

function isCustomSoundRecipe(value: string): value is CustomSoundRecipe {
  return (CUSTOM_SOUND_RECIPES as readonly string[]).includes(value);
}

/**
 * Parse and strictly validate `data/items.json` (accepts `[...]` or `{ items: [...] }`).
 * Throws a clear message on invalid schema, prototype keys, unknown base items, or built-in id collisions.
 */
export function parseItemsData(rawJson: string): readonly CustomItemSpec[] {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > PACKAGE_ITEMS_BYTES_MOST) {
    throw new Error("Invalid package items: empty or exceeds size limit");
  }
  const parsed = parseSafeJson(rawJson);
  const rawList = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed.items) ? parsed.items : null;
  if (!rawList || rawList.length > MAX_CUSTOM_ITEMS) {
    throw new Error(`Invalid package items: expected an array of up to ${MAX_CUSTOM_ITEMS} custom items`);
  }

  const seenIds = new Set<string>();
  const out: CustomItemSpec[] = [];

  for (let idx = 0; idx < rawList.length; idx++) {
    const entry = rawList[idx];
    if (!isRecord(entry)) throw new Error(`Invalid package items: items[${idx}] must be an object`);
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_KEYS.has(key)) throw new Error(`Invalid package items: items[${idx}] has unknown property "${key}"`);
    }

    if (typeof entry.id !== "string" || !CUSTOM_ITEM_ID_RE.test(entry.id)) {
      throw new Error(`Invalid package items: items[${idx}].id must match ${CUSTOM_ITEM_ID_RE.source}`);
    }
    if (entry.id.startsWith(TEST_PREFIX) || entry.id.startsWith("mod-")) {
      throw new Error(`Invalid package items: items[${idx}].id "${entry.id}" uses a reserved prefix`);
    }
    if (isBuiltinItem(entry.id)) {
      throw new Error(`Invalid package items: items[${idx}].id "${entry.id}" collides with a built-in item`);
    }
    if (seenIds.has(entry.id)) {
      throw new Error(`Invalid package items: duplicate item id "${entry.id}"`);
    }
    seenIds.add(entry.id);

    if (typeof entry.base !== "string" || !isBuiltinItem(entry.base)) {
      throw new Error(`Invalid package items: items[${idx}].base "${String(entry.base)}" is not a shipped base item`);
    }

    if (typeof entry.name !== "string") {
      throw new Error(`Invalid package items: items[${idx}].name must be a string`);
    }
    const name = cleanManifestText(entry.name, 48);
    if (!name) throw new Error(`Invalid package items: items[${idx}].name must not be empty`);

    let look: string | undefined;
    if (entry.look !== undefined) {
      if (typeof entry.look !== "string" || !CUSTOM_ITEM_ID_RE.test(entry.look)) {
        throw new Error(`Invalid package items: items[${idx}].look must match ${CUSTOM_ITEM_ID_RE.source}`);
      }
      if (entry.look.startsWith(TEST_PREFIX) || entry.look.startsWith("mod-")) {
        throw new Error(`Invalid package items: items[${idx}].look "${entry.look}" uses a reserved prefix`);
      }
      look = entry.look;
    }

    let damage: number | undefined;
    if (entry.damage !== undefined) {
      const n = bounded(entry.damage, 0, 5000);
      if (n === null) throw new Error(`Invalid package items: items[${idx}].damage must be 0..5000`);
      damage = n;
    }

    let fireRate: number | undefined;
    if (entry.fireRate !== undefined) {
      const n = bounded(entry.fireRate, 1, 3000);
      if (n === null) throw new Error(`Invalid package items: items[${idx}].fireRate must be 1..3000`);
      fireRate = n;
    }

    let magSize: number | undefined;
    if (entry.magSize !== undefined) {
      const n = bounded(entry.magSize, 1, 1000);
      if (n === null || !Number.isInteger(n)) throw new Error(`Invalid package items: items[${idx}].magSize must be an integer 1..1000`);
      magSize = n;
    }

    let spread: number | undefined;
    if (entry.spread !== undefined) {
      const n = bounded(entry.spread, 0, 0.5);
      if (n === null) throw new Error(`Invalid package items: items[${idx}].spread must be 0..0.5`);
      spread = n;
    }

    let range: number | undefined;
    if (entry.range !== undefined) {
      const n = bounded(entry.range, 0.5, 500);
      if (n === null) throw new Error(`Invalid package items: items[${idx}].range must be 0.5..500`);
      range = n;
    }

    let weight: number | undefined;
    if (entry.weight !== undefined) {
      const n = bounded(entry.weight, 0, 100);
      if (n === null) throw new Error(`Invalid package items: items[${idx}].weight must be 0..100`);
      weight = n;
    }

    let tint: string | undefined;
    if (entry.tint !== undefined) {
      if (typeof entry.tint !== "string" || !HEX_COLOR_RE.test(entry.tint)) {
        throw new Error(`Invalid package items: items[${idx}].tint must be a #RRGGBB hex color`);
      }
      tint = entry.tint.toLowerCase();
    }

    let sound: string | undefined;
    if (entry.sound !== undefined) {
      if (typeof entry.sound !== "string" || (!isCustomSoundRecipe(entry.sound) && !isBuiltinItem(entry.sound))) {
        throw new Error(
          `Invalid package items: items[${idx}].sound must be a sound preset (${CUSTOM_SOUND_RECIPES.join(", ")}) or shipped item id`,
        );
      }
      sound = entry.sound;
    }

    out.push({
      id: entry.id,
      base: entry.base,
      name,
      ...(look !== undefined ? { look } : {}),
      ...(damage !== undefined ? { damage } : {}),
      ...(fireRate !== undefined ? { fireRate } : {}),
      ...(magSize !== undefined ? { magSize } : {}),
      ...(spread !== undefined ? { spread } : {}),
      ...(range !== undefined ? { range } : {}),
      ...(weight !== undefined ? { weight } : {}),
      ...(tint !== undefined ? { tint } : {}),
      ...(sound !== undefined ? { sound } : {}),
    });
  }

  return out;
}

/** Build a plain-data `ItemDef` by cloning `spec.base` and applying data-driven overrides. */
export function buildCustomItemDef(spec: CustomItemSpec): ItemDef {
  const base = ITEMS.get(spec.base);
  const def = JSON.parse(JSON.stringify(base)) as Mutable<ItemDef>;
  def.id = spec.id;
  def.name = spec.name;
  def.look = spec.look ?? spec.base;

  if (spec.weight !== undefined) def.weight = spec.weight;

  if (def.fire) {
    if (spec.damage !== undefined && (def.fire.kind === "hitscan" || def.fire.kind === "melee")) {
      def.fire.damage = spec.damage;
    }
    if (spec.fireRate !== undefined && "trigger" in def.fire && def.fire.trigger) {
      def.fire.trigger.rpm = spec.fireRate;
    }
    if (spec.spread !== undefined && "spread" in def.fire && def.fire.spread) {
      def.fire.spread.base = spec.spread;
      if (def.fire.spread.max < spec.spread) def.fire.spread.max = spec.spread;
    }
    if (spec.range !== undefined) {
      if (def.fire.kind === "hitscan") def.fire.range = spec.range;
      else if (def.fire.kind === "melee") def.fire.reach = spec.range;
    }
  }

  if (def.modes) {
    for (const mode of def.modes) {
      if (spec.damage !== undefined && mode.fire?.damage !== undefined) mode.fire.damage = spec.damage;
      if (spec.fireRate !== undefined && mode.fire?.trigger) mode.fire.trigger.rpm = spec.fireRate;
      if (spec.spread !== undefined && mode.fire?.spread) {
        mode.fire.spread.base = spec.spread;
        if (mode.fire.spread.max < spec.spread) mode.fire.spread.max = spec.spread;
      }
      if (spec.range !== undefined && mode.fire?.range !== undefined) mode.fire.range = spec.range;
    }
  }

  if (spec.magSize !== undefined && def.ammo) {
    def.ammo.magazine = spec.magSize;
    if (def.ammo.reserve < spec.magSize) def.ammo.reserve = spec.magSize * 2;
  }

  return def as unknown as ItemDef;
}

const SOUND_PROFILES: Readonly<
  Record<
    Exclude<CustomSoundRecipe, "default">,
    { readonly pitch: number; readonly gain: number; readonly tail: number; readonly crack: number; readonly thump: number }
  >
> = {
  heavy: { pitch: 0.78, gain: 1.18, tail: 1.25, crack: 0.9, thump: 1.35 },
  crisp: { pitch: 1.22, gain: 1.0, tail: 0.8, crack: 1.25, thump: 0.85 },
  suppressed: { pitch: 1.35, gain: 0.42, tail: 0.35, crack: 0.35, thump: 0.45 },
  cannon: { pitch: 0.62, gain: 1.35, tail: 1.55, crack: 1.15, thump: 1.6 },
  deep: { pitch: 0.7, gain: 1.1, tail: 1.3, crack: 0.75, thump: 1.45 },
  snap: { pitch: 1.4, gain: 0.9, tail: 0.55, crack: 1.35, thump: 0.7 },
};

function shapeShotVoice(shot: Mutable<ShotVoice>, recipe: Exclude<CustomSoundRecipe, "default">): void {
  const p = SOUND_PROFILES[recipe];
  shot.crack.freq = Math.round(shot.crack.freq * p.pitch);
  shot.crack.gain = Math.round(shot.crack.gain * p.crack * p.gain * 1000) / 1000;
  shot.body.freq = Math.round(shot.body.freq * p.pitch);
  shot.body.to = Math.round(shot.body.to * p.pitch);
  shot.body.gain = Math.round(shot.body.gain * p.gain * 1000) / 1000;
  shot.thump.f0 = Math.round(shot.thump.f0 * p.pitch);
  shot.thump.f1 = Math.round(shot.thump.f1 * p.pitch);
  shot.thump.gain = Math.round(shot.thump.gain * p.thump * 1000) / 1000;
  shot.tail.decay = Math.round(shot.tail.decay * p.tail * 1000) / 1000;
  shot.tail.gain = Math.round(shot.tail.gain * p.gain * 1000) / 1000;
}

/** Build a plain-data `ItemLook` cloned from `spec.base`, applying optional `tint` and `sound` recipe. */
export function buildCustomItemLook(spec: CustomItemSpec): ItemLook | null {
  const baseLook = ITEM_LOOKS.find(spec.base);
  if (!baseLook) return null;
  const look = JSON.parse(JSON.stringify(baseLook)) as Mutable<ItemLook>;
  look.id = spec.id;
  if (spec.look) {
    const donorLook = ITEM_LOOKS.find(spec.look);
    look.model = MODELS.has(spec.look) ? spec.look : (donorLook?.model ?? spec.look);
  }
  if (spec.tint) look.tint = spec.tint;
  if (spec.sound && spec.sound !== "default") {
    if (isCustomSoundRecipe(spec.sound) && spec.sound !== "default") {
      if (look.sound.shot) shapeShotVoice(look.sound.shot, spec.sound);
      if (spec.sound === "suppressed" && look.fire === "gun") look.fire = "suppressed";
    } else {
      const donor = ITEM_LOOKS.find(spec.sound);
      if (donor) look.sound = JSON.parse(JSON.stringify(donor.sound)) as Mutable<ItemLook["sound"]>;
    }
  }
  return look as unknown as ItemLook;
}

/**
 * Install custom package items into `ITEMS` and `ITEM_LOOKS` for the lifetime of a match.
 * Returns an idempotent cleanup function that restores both registries cleanly on match end.
 */
export function installCustomItems(specs: readonly CustomItemSpec[]): () => void {
  if (specs.length === 0) return () => {};
  const cleanups: (() => void)[] = [];
  const installedIds: string[] = [];

  try {
    for (const spec of specs) {
      const itemDef = buildCustomItemDef(spec);
      cleanups.push(ITEMS.installPackage(itemDef));
      installedIds.push(spec.id);
      const itemLook = buildCustomItemLook(spec);
      if (itemLook) cleanups.push(ITEM_LOOKS.installPackage(itemLook));
    }
  } catch (err) {
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]!();
    for (const id of installedIds) clearItemLookCache(id);
    throw err;
  }

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]!();
    for (const id of installedIds) clearItemLookCache(id);
  };
}
