/**
 * The HUD's view model (pure, tested): what the bottom corners, the hints and
 * the respawn prompt show for the local soldier, computed from sim state
 * (health and life as shown: `shownVitals`). The DOM views only print it.
 * What is in hand, its magazine and its reload come from the item's
 * definition (ITEMS) and the soldier's inventory (sim/items/inventory.ts).
 */
import { lookOf, type IconId } from "../client/looks";
import type { ArmourOf, VitalsView } from "../client/shown-vitals";
import { FULL_MOON } from "../client/sky";
import { CATEGORIES, ITEMS } from "../sim/content";
import { categoryAt, HANDS, handCategory, held, heldDef, inCategory, owns, wieldedDef, type Holding } from "../sim/items/inventory";
import type { ItemDef } from "../sim/items/types";
import { MAG_STAGES, reloadOf, stageDuration } from "../sim/items/reload";
import type { SpreadDef } from "../sim/items/types";
import { heldItem } from "../sim/loadout";
import { letGoFor } from "../sim/pickup";
import { DEFAULT_DIFFICULTY, difficultyById } from "../sim/bot-difficulty";
import { MIN_DEAD_TIME } from "../sim/respawn";
import { REGEN } from "../sim/damage/regen";
import type { SimRules } from "../sim/state";
import { MAX_ARMOUR, MAX_HP, type TeamId } from "../sim/types";
import type { KnownItem, KnownSoldier, OwnSoldier } from "../sim/known";
import { barOf, type BarTile } from "./tile-bar";

// (A team's name is its definition's, sim/content/teams.ts; its colours its look's, client/looks/team-looks.ts.)

/** A belt chip's label: its look's short one ("HE"), else the item's name. */
export const shortName = (item: string): string => lookOf(item)?.short ?? ITEMS.get(item).name;

/** The icon of what is in hand, in the mode it is in (its look's; null: nothing, or an item without a look). */
export function heldIcon(s: Holding<KnownItem>): IconId | null {
  const it = held(s);
  return it ? (lookOf(it.def, it.mode)?.icon ?? null) : null;
}

/** Keys 1–4 (today's slots: the primary, the sidearm, the knife, the grenades) are always on the strip, dimmed when empty; 5–7 only while they hold something. */
export const ALWAYS_ON_STRIP = 4;

/** A magazine at or below this share of its size is "low". */
export const LOW_AMMO = 0.25;

export type AmmoState = "ok" | "low" | "empty" | "dry" | "none";

/** A key on the strip: a category (its index is `Command.slot`). */
export interface StripKey {
  index: number;
  key: string;
  /** It holds something to switch to. */
  owned: boolean;
}

/** A kind on a belt (a category that cycles: the grenades'): its chip. */
export interface BeltChip {
  /** The item's id. */
  kind: string;
  label: string;
  /** Its icon (its look's; null: an item without a look). */
  glyph: IconId | null;
  /** Carried (Infinity with infinite ammo). */
  count: number;
  selected: boolean;
}

/** A belt the soldier carries: its category and its kinds, in order. */
export interface Belt {
  index: number;
  chips: BeltChip[];
}

export interface HudModel {
  alive: boolean;
  hp: number;
  armour: number;
  /** 0..1 bar fills. */
  hpFill: number;
  armourFill: number;
  /** The icon of what is in hand, null: nothing (or an item without a look). */
  weapon: IconId | null;
  weaponName: string;
  /** The category in hand (its index; -1: nothing). */
  slot: number;
  /** A gun with a magazine (false: knife, grenade). */
  hasAmmo: boolean;
  /** A cell that refills itself: charges, with no reserve magazine. */
  regenerating?: boolean;
  mag: number;
  magSize: number;
  /** Spare rounds; Infinity with infinite ammo. */
  reserve: number;
  ammo: AmmoState;
  /** Reload progress 0..1, or -1 when not reloading. */
  reload: number;
  /** The key strip, in category order (keys 1–4 always, the rest while they hold something). */
  strip: StripKey[];
  /** The belts carried (today the grenades'), in category order. */
  belts: Belt[];
  /** A throw is in hand (a grenade). */
  throws: boolean;
  /** The key that moves the belt in hand to its next kind (null: nothing from a belt in hand). */
  nextKey: string | null;
  /** Sniper scope level (the crosshair hides while scoped). */
  scoped: boolean;
  /** How far down it is (the crouch round, sim/stance.ts): 0 standing .. 1 crouched. */
  crouch: number;
  // appended (foundation P3c: the item mechanics)
  /** The heat of what is in hand, 0..1 (sim/items/heat.ts: the heat bar), or -1: it does not heat. */
  heat: number;
  /** It has overheated: it fires nothing until it has cooled (the bar burns red). */
  overheated: boolean;
  // appended (Phase 3: guns with modes)
  /** The mode of what is in hand, when it has more than one (a fire selector's "Burst", a suppressor's "Suppressor off"); "" when not. */
  mode: string;
  // appended (the Arsenal polish: the spin gauge)
  /** How far what is in hand has spun up, 0..1 (sim/items/spin.ts: a minigun's barrels, a saw's revs), or -1: it does not spin. */
  spin: number;
  // appended (match rules: health that comes back, sim/damage/regen.ts)
  /** Its health is climbing back by itself (the rules' regeneration: the `recovering` mark): the bar shows it, quietly. */
  mending: boolean;
  // appended (the tile bar: ui/tile-bar.ts)
  /** A tile for each thing carried under the strip's keys, in the strip's order. */
  bar: BarTile[];
}

/**
 * E's hint by a weapon `item` (the HUD's): "[E] Pick up Longshot", or — its category full, so E swaps them —
 * "[E] Replace AK-47 with Longshot" (sim/pickup.ts `letGoFor`: what taking it lets go of).
 */
export function pickupText(s: OwnSoldier, item: string): string {
  const name = ITEMS.get(item).name;
  const out = letGoFor(s, item);
  return out ? `[E] Replace ${ITEMS.get(out.def).name} with ${name}` : `[E] Pick up ${name}`;
}

/** What the HUD calls mode `index` of `def` (the chip, the callout): its label, else its id capitalised ("burst" → "Burst"). */
export function modeName(def: ItemDef, index: number): string {
  const mode = def.modes?.[index];
  if (!mode) return "";
  return mode.label ?? mode.id.charAt(0).toUpperCase() + mode.id.slice(1);
}

/** The mode of what is in hand as the HUD's chip names it ("Burst", "Suppressor off"); "" for an item with one mode or none. */
export function modeLabel(s: Holding<KnownItem>): string {
  const it = held(s);
  const def = it ? ITEMS.get(it.def) : undefined;
  if (!it || !def?.modes || def.modes.length < 2) return "";
  return modeName(def, it.mode);
}

/** Progress 0..1 of the reload in progress (-1 when idle). */
export function reloadProgress(s: OwnSoldier): number {
  if (s.reloadStage === "idle") return -1;
  const def = wieldedDef(s);
  const reload = reloadOf(def);
  if (reload.kind === "shell") {
    const item = heldItem(s);
    return item && def.ammo ? Math.min(1, item.mag / def.ammo.magazine) : 0;
  }
  if (reload.kind !== "mag" || reload.time <= 0) return 0;
  const total = reload.time;
  let before = 0;
  for (const [stage, share] of reload.stages ?? MAG_STAGES) {
    if (stage === s.reloadStage) break;
    before += share * total;
  }
  const inStage = stageDuration(reload, s.reloadStage) - s.reloadTimer;
  return Math.max(0, Math.min(1, (before + inStage) / total));
}

export function ammoState(mag: number, magSize: number, reserve: number, hasAmmo: boolean): AmmoState {
  if (!hasAmmo) return "none";
  if (mag <= 0) return reserve > 0 ? "empty" : "dry";
  // A full magazine is never low (a launcher's single round: the RPG's).
  return mag < magSize && mag <= Math.max(1, Math.floor(magSize * LOW_AMMO)) ? "low" : "ok";
}

/** The strip: every category a key selects, keys 1–4 always and the rest while they hold something. */
function stripOf(s: OwnSoldier, rules: SimRules): StripKey[] {
  const out: StripKey[] = [];
  for (const c of CATEGORIES.all) {
    if (c.worn) continue;
    const owned = owns(s, c.index, rules);
    if (owned || c.index < ALWAYS_ON_STRIP) out.push({ index: c.index, key: c.key, owned });
  }
  return out;
}

/** The key of the belt in hand (null: nothing from a belt in hand, or it has no key). */
function beltKey(s: OwnSoldier): string | null {
  const c = categoryAt(handCategory(s));
  if (c?.stacked === false && inCategory(s, c.index).length < 2) return null;
  return c?.cycles && c.key ? c.key : null;
}

/** The belts carried: each category that cycles through kinds and holds any, its kinds as chips. */
function beltsOf(s: OwnSoldier, rules: SimRules): Belt[] {
  const out: Belt[] = [];
  for (const c of CATEGORIES.all) {
    if (!c.cycles) continue;
    const items = inCategory(s, c.index);
    if (c.stacked === false && items.length < 2) continue;
    const chips = items.map((it) => ({
      kind: it.def,
      label: shortName(it.def),
      glyph: lookOf(it.def)?.icon ?? null,
      count: rules.infiniteAmmo && c.stacked !== false ? Infinity : it.count,
      selected: it.uid === s.hand,
    }));
    if (chips.length > 0) out.push({ index: c.index, chips });
  }
  return out;
}

export function hudModel(s: OwnSoldier, rules: SimRules): HudModel {
  const def = heldDef(s);
  // What the hands fire — what is in hand, or the pistol held with a riot shield: its magazine, reload, heat, spin.
  const gun = wieldedDef(s);
  const item = heldItem(s);
  // A gun with a magazine — reloaded, or one that refills by itself (sim/items/regen.ts).
  const hasAmmo = !!item && gun.ammo !== undefined;
  const mag = hasAmmo ? item.mag : 0;
  const magSize = gun.ammo?.magazine ?? 0;
  const reserve = hasAmmo ? (rules.infiniteAmmo ? Infinity : item.reserve) : 0;
  const strip = stripOf(s, rules);
  return {
    alive: s.alive,
    hp: Math.max(0, Math.round(s.hp)),
    armour: Math.max(0, Math.round(s.armour)),
    hpFill: clamp01(s.hp / MAX_HP),
    armourFill: clamp01(s.armour / MAX_ARMOUR),
    weapon: heldIcon(s),
    // The mode it is in has a chip of its own after the name (`mode`). A shield names the pistol it is held with.
    weaponName: gun !== def && gun !== HANDS ? `${def.name} + ${gun.name}` : def.name,
    slot: handCategory(s),
    hasAmmo,
    regenerating: gun.ammo?.regen !== undefined && gun.ammo.reload.kind === "none",
    mag,
    magSize,
    reserve,
    // A cell that charges itself and never reloads (the portal gun's): no reload to ask for.
    ammo: gun.ammo?.regen !== undefined && gun.ammo.reload.kind === "none" ? "ok" : ammoState(mag, magSize, reserve, hasAmmo),
    reload: reloadProgress(s),
    strip,
    belts: beltsOf(s, rules),
    throws: def.fire?.kind === "throw",
    nextKey: beltKey(s),
    scoped: s.scope > 0,
    crouch: s.alive ? s.crouch : 0,
    heat: item && gun.heat ? item.heat : -1,
    overheated: !!item && item.locked,
    mode: modeLabel(s),
    spin: item && gun.spin ? item.spin : -1,
    mending: s.alive && s.status.some((inst) => inst.id === REGEN.status),
    bar: barOf(s, rules, strip.map((k) => k.index)),
  };
}

/**
 * While the player is down the arms block fades out; it keeps what was in hand
 * at the moment of death (the last live model), not the empty hands the flung
 * gun leaves behind. Health, armour and `alive` stay current.
 */
export function heldWhileDown(m: HudModel, lastAlive: HudModel | null): HudModel {
  if (m.alive || !lastAlive) return m;
  const { weapon, weaponName, slot, hasAmmo, regenerating, mag, magSize, reserve, ammo, strip, belts, throws, nextKey, heat, overheated, mode, spin, bar } = lastAlive;
  return { ...m, weapon, weaponName, slot, hasAmmo, regenerating, mag, magSize, reserve, ammo, strip, belts, throws, nextKey, heat, overheated, mode, spin, bar, reload: -1 };
}

/**
 * The model as the screen shows it: health, armour and life counted when each
 * blow's tracer lands (`v`, client/shown-vitals.ts). While the killing round
 * is in flight the player still shows alive, at the health it had.
 */
export function shownVitals(m: HudModel, s: ArmourOf, v: VitalsView): HudModel {
  const hp = v.hp(s);
  const armour = v.armour(s);
  const alive = v.alive(s);
  if (hp === s.hp && armour === s.armour && alive === s.alive) return m;
  return { ...m, alive, hp: Math.max(0, Math.round(hp)), armour: Math.max(0, Math.round(armour)), hpFill: clamp01(hp / MAX_HP), armourFill: clamp01(armour / MAX_ARMOUR) };
}

/** "∞" for infinite counts, else the number. */
export const countText = (n: number): string => (Number.isFinite(n) ? String(n) : "∞");

/** The hint under the crosshair area for the ammo and hand state ("" = none). [Key] tokens become keycaps. */
export function ammoHint(m: HudModel): string {
  if (!m.alive) return "";
  if (m.reload >= 0) return "Reloading";
  if (m.overheated) return "Overheated — cooling";
  if (m.regenerating && m.mag < m.magSize) return "Recharging automatically";
  if (m.throws) return m.nextKey ? `Hold [LMB] to throw at the cursor · [${m.nextKey}] next kind` : "Hold [LMB] to throw at the cursor";
  switch (m.ammo) {
    case "dry":
      return "Out of ammo — [Q] switch weapon";
    case "empty":
      return "[R] Reload";
    case "low":
      return "Low ammo — [R] reload";
    default:
      return "";
  }
}

// ------------------------------------------------------------------ respawn

export interface RespawnModel {
  /** Seconds until the automatic respawn (one decimal). */
  seconds: number;
  /** Space works now (after MIN_DEAD_TIME dead). */
  canSkip: boolean;
  /** 0..1 of the wait done (the prompt's ring). */
  progress: number;
}

/**
 * The respawn prompt of dead soldier `s`, who waits `delay` s in all: its game mode's (sim/teams/modes.ts
 * `respawnDelayOf`: the sandbox's is the rules' respawn delay, a bot's its own).
 */
export function respawnModel(s: OwnSoldier, delay: number, hurry = true): RespawnModel {
  const left = Math.max(0, s.respawnTimer);
  return {
    seconds: Math.ceil(left * 10) / 10,
    // (A mode may have the wait served whole: sim/teams/modes.ts `hurry`.)
    canSkip: hurry && delay - left >= MIN_DEAD_TIME,
    progress: delay > 0 ? clamp01(1 - left / delay) : 1,
  };
}

/** Who and what killed the local soldier, for the respawn prompt. */
export interface Killer {
  name: string;
  /** What killed (an item, "world"): its look's icon shows. */
  source: string;
  /** The killer's team (-1: yourself, a dummy, or gone). */
  team: TeamId | -1;
  /** Its team's colour (its look's), when it has one. */
  color?: string;
}

/** Who a body is: its name, its team, and the team's colour (its look's) when it has one. */
export type WhoIs = (id: number) => { name: string; team: TeamId | -1; color?: string | null } | null;

export function killedBy(victim: KnownSoldier, who: WhoIs): Killer | null {
  const hit = victim.lastHit;
  if (!hit) return null;
  if (hit.attackerId === victim.id) return { name: "yourself", source: hit.source, team: -1 };
  const k = who(hit.attackerId);
  return { name: k?.name ?? "someone", source: hit.source, team: k?.team ?? -1, ...(k?.color ? { color: k.color } : {}) };
}

// -------------------------------------------------------------- crosshair

/** Smallest gap between the crosshair's ticks and its centre (CSS px). */
export const CROSSHAIR_MIN_GAP = 4;
/** Largest (a running Scattergun would otherwise fill the screen). */
export const CROSSHAIR_MAX_GAP = 140;

/**
 * Screen radius (CSS px) of a spread cone of half-angle `cone` at `dist`
 * metres, drawn at chest height: the cone's width there, scaled by the
 * perspective at `z` and the view (tiles tall over `screenH` pixels).
 */
export function spreadPixels(cone: number, dist: number, view: { viewHeight: number; height: number }, screenH: number, z: number): number {
  return Math.max(CROSSHAIR_MIN_GAP, Math.min(CROSSHAIR_MAX_GAP, spreadRadius(cone, dist, view, screenH, z)));
}

/** The lateral spread a cone of half-angle `cone` covers at `dist` metres (dist × tan(cone)), on screen (CSS px). */
function spreadRadius(cone: number, dist: number, view: { viewHeight: number; height: number }, screenH: number, z: number): number {
  const world = Math.tan(Math.max(0, Math.min(1.2, cone))) * Math.max(0.5, dist);
  const k = view.height / Math.max(0.1, view.height - z);
  return (world * k * screenH) / Math.max(1e-3, view.viewHeight);
}

/** Does a gun whose spread is `spread` ring its hip spread now (unscoped, a spread that grows with the aim's distance)? */
export const showsHipRing = (spread: SpreadDef | undefined, scope: number): boolean => scope === 0 && spread?.hip !== undefined;

/** The hip ring shows from this radius (CSS px): a spread that tight needs no ring. */
export const HIP_RING_MIN = 6;
/** Its largest radius, a share of the view's height (a wild hip shot's ring stays on the screen). */
export const HIP_RING_MAX = 0.42;

/**
 * The unscoped sniper's ring (the playtest round: a hip shot is a gamble):
 * a circle at the pointer whose radius is the actual lateral spread there —
 * the aim's distance × tan(the cone) — on screen, so it widens as the
 * pointer moves out. 0 when there is none to show: a gun without a hip
 * spread, scoped, or a spread too tight to matter.
 */
export function hipRingPixels(hip: boolean, cone: number, dist: number, view: { viewHeight: number; height: number }, screenH: number, z: number): number {
  if (!hip) return 0;
  const px = spreadRadius(cone, dist, view, screenH, z);
  return px < HIP_RING_MIN ? 0 : Math.min(px, screenH * HIP_RING_MAX);
}

// ------------------------------------------------------- sandbox status

/** The sandbox settings that change how the game plays, as short labels for the HUD (none at the defaults). */
export function sandboxStatus(s: {
  slowMotion: number;
  godMode: boolean;
  fogOfWar: boolean;
  botsAi: boolean;
  botsFire: boolean;
  infiniteAmmo: boolean;
  friendlyFire?: boolean;
  botDifficulty?: string;
  solidSoldiers?: boolean;
  moonlight?: number;
  noReloads?: boolean;
  buildCaps?: boolean;
}): string[] {
  const out: string[] = [];
  if (s.slowMotion !== 1) out.push(s.slowMotion === 0.5 ? "½× time" : "¼× time");
  if (s.godMode) out.push("God mode");
  if (s.friendlyFire) out.push("Friendly fire");
  if (s.solidSoldiers === false) out.push("Soldiers pass through");
  if (!s.infiniteAmmo) out.push("Counted ammo");
  if (s.noReloads) out.push("No reloads");
  if (s.buildCaps === false) out.push("No building caps");
  if (!s.fogOfWar) out.push("No fog of war");
  if (!s.botsAi) out.push("Bots idle");
  else if (!s.botsFire) out.push("Bots hold fire");
  if (s.botDifficulty !== undefined && s.botDifficulty !== DEFAULT_DIFFICULTY) out.push(`${difficultyById(s.botDifficulty).name} bots`);
  if (s.moonlight !== undefined && s.moonlight < FULL_MOON) out.push(`Moonlight ${Math.round(s.moonlight * 100)} %`);
  return out;
}

/**
 * The labels of `now` that are the sandbox's doing: those `own` — what the mode in play raises by itself (a heist's
 * counted ammunition, its dark moon: `sandboxStatus` of the settings the mode starts from) — does not already say.
 */
export const statusBeyond = (now: readonly string[], own: readonly string[]): string[] => now.filter((label) => !own.includes(label));

/** A label of the moon's (`sandboxStatus`): one a mode that moves the moon itself (`EnvSetup.moves`: Nightfall's night) never shows. */
export const isMoonLabel = (label: string): boolean => label.startsWith("Moonlight ");

// ---------------------------------------------------------- time of day

/** "18:00" for 18 hours; minutes rounded to 5. */
export function clockText(hours: number): string {
  const h = ((hours % 24) + 24) % 24;
  let hh = Math.floor(h);
  let mm = Math.round(((h - hh) * 60) / 5) * 5;
  if (mm === 60) {
    mm = 0;
    hh = (hh + 1) % 24;
  }
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** The mood of an hour, as the sandbox panel names it. */
export function dayPart(hours: number): string {
  const h = ((hours % 24) + 24) % 24;
  if (h < 5 || h >= 20.5) return "Night";
  if (h < 7) return "Dawn";
  if (h < 16) return h >= 10.5 && h <= 13.5 ? "Noon" : "Day";
  if (h < 19.25) return "Golden hour";
  return "Dusk";
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
