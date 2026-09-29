/**
 * The content registries (docs/design/foundation.md §3.2): every definition
 * the game knows, filled here in one fixed order whatever imports this first,
 * deep-frozen, and hashed in that order (`contentHash`: what a server and a
 * client compare before they play). Content is plain data; the behaviour a
 * definition's `kind` names is code (sim/items/behaviours.ts).
 *
 * Tests may add definitions of their own under ids starting with "test-"
 * (TEST_PREFIX): they stay out of the content hash.
 *
 * APPEND-ONLY: a new registry goes at the end of CONTENT_REGISTRIES, a new
 * definition at the end of its list.
 */
import type { DamageTypeDef, ResistanceProfile, StatusDef, TileMaterial } from "../damage/types";
import type { AmmoDef, CategoryDef, ItemDef } from "../items/types";
import type { TeamDef } from "../teams/types";
import type { ProjectileDef } from "../projectiles/types";
import type { AreaDef } from "../areas/types";
import type { BotDifficultyDef } from "../bot-difficulty";
import { contentHash as hashOf, Registry } from "../registry";
import { AMMO_DEFS } from "./ammo";
import { AREA_DEFS } from "./areas";
import { CATEGORY_DEFS } from "./categories";
import { DAMAGE_TYPE_DEFS } from "./damage-types";
import { DIFFICULTY_DEFS } from "./difficulties";
import { ARSENAL_AMMO, ARSENAL_ITEMS } from "./arsenal";
import { LEGACY_ITEMS } from "./items-legacy";
import { MATERIAL_DEFS } from "./materials";
import { PROFILE_DEFS } from "./profiles";
import { GRENADE_PROJECTILES } from "./projectiles";
import { PORTAL_AMMO, PORTAL_ITEMS, PORTAL_PROJECTILES } from "./portal";
import { DEPLOYABLE_AREAS, DEPLOYABLE_ITEMS, DEPLOYABLE_PROFILES, DEPLOYABLE_PROJECTILES, MINE_DEFS } from "./deployables";
import type { MineDef } from "../deployables/types";
import { STATUS_DEFS } from "./statuses";
import { TEAM_DEFS, TEST_TEAM_DEFS } from "./teams";

/** Inventory categories: `Command.slot` is a category's index. */
export const CATEGORIES = new Registry<CategoryDef>("category").add(...CATEGORY_DEFS);
/** Kinds of round. */
export const AMMO = new Registry<AmmoDef>("ammo").add(...AMMO_DEFS).add(...ARSENAL_AMMO);
/** Everything a soldier can carry. */
export const ITEMS = new Registry<ItemDef>("item").add(...LEGACY_ITEMS).add(...ARSENAL_ITEMS);

// appended (foundation P2: the damage model, sim/damage/)
/** Kinds of damage: bullet, pellet, explosive, melee … */
export const DAMAGE_TYPES = new Registry<DamageTypeDef>("damage type").add(...DAMAGE_TYPE_DEFS);
/** How bodies resist blows: soldier, dummy … */
export const PROFILES = new Registry<ResistanceProfile>("resistance profile").add(...PROFILE_DEFS);
/** Lasting effects: blinded, deafened, dazed, burning, bleeding, gassed, spotted … */
export const STATUSES = new Registry<StatusDef>("status").add(...STATUS_DEFS);
/** Wall materials as breakable tiles, by name: what one takes and leaves (all unbreakable today). */
export const MATERIALS = new Registry<TileMaterial>("tile material").add(...MATERIAL_DEFS);

// appended (foundation P6a: teams, sim/teams/)
/** The teams: raiders, task force (and the N-team proofs' `test-` third team, outside the content hash). */
export const TEAMS = new Registry<TeamDef>("team").add(...TEAM_DEFS).add(...TEST_TEAM_DEFS);

// appended (foundation P4: the projectile framework, sim/projectiles/)
/** Everything that flies: today's three grenades (later rockets, 40 mm rounds, shells …). */
export const PROJECTILES = new Registry<ProjectileDef>("projectile").add(...GRENADE_PROJECTILES);

// appended (foundation P5: the area framework, sim/areas/)
/** What lies over the world for a while: smoke (fire, gas, a flare's light, a mode's zone …). */
export const AREAS = new Registry<AreaDef>("area").add(...AREA_DEFS);

// appended (the playtest round: bot difficulty, sim/bot-difficulty.ts)
/** How well bots fight: Easy, Normal (the bots as they were), Hard, Expert. */
export const BOT_DIFFICULTIES = new Registry<BotDifficultyDef>("bot difficulty").add(...DIFFICULTY_DEFS);
// appended (the portal gun, content/portal.ts): its cell, the gun, its two bolts
AMMO.add(...PORTAL_AMMO);
ITEMS.add(...PORTAL_ITEMS);
PROJECTILES.add(...PORTAL_PROJECTILES);
// appended (Phase 5: the deployables, content/deployables.ts): the mines, the satchel and the flare; what the satchel and
// the flare fly as, the flare's light, and a mine as a body
ITEMS.add(...DEPLOYABLE_ITEMS);
PROJECTILES.add(...DEPLOYABLE_PROJECTILES);
AREAS.add(...DEPLOYABLE_AREAS);
PROFILES.add(...DEPLOYABLE_PROFILES);
/** The mines: AP, AT, the tripwire (sim/deployables/). */
export const MINES = new Registry<MineDef>("mine").add(...MINE_DEFS);

/** Every content registry, in the order they are filled and hashed. */
export const CONTENT_REGISTRIES = [CATEGORIES, AMMO, ITEMS, DAMAGE_TYPES, PROFILES, STATUSES, MATERIALS, TEAMS, PROJECTILES, AREAS, BOT_DIFFICULTIES, MINES] as const;

/** The hash of every definition (test-only ones left out). */
export const contentHash = (): number => hashOf(CONTENT_REGISTRIES);
