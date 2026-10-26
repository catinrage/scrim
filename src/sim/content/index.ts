/**
 * The content registries (docs/design/foundation.md §3.2): every definition
 * the game knows, filled here in one fixed order whatever imports this first,
 * deep-frozen, and hashed in that order (`contentHash`: what a server and a
 * client compare before they play). Content is plain data; the behaviour a
 * definition's `kind` names is code (sim/items/behaviours.ts).
 *
 * Tests may add definitions of their own under ids starting with "test-"
 * (TEST_PREFIX): they stay out of the content hash, and a test takes its own
 * out again when it is done (tests/test-defs.ts). None is registered here.
 *
 * APPEND-ONLY: a new registry goes at the end of CONTENT_REGISTRIES, a new
 * definition at the end of its list.
 */
import type { DamageTypeDef, ResistanceProfile, StatusDef, TileMaterial } from "../damage/types";
import type { AmmoDef, CategoryDef, ItemDef } from "../items/types";
import type { ActorDef, TeamDef } from "../teams/types";
import type { ProjectileDef } from "../projectiles/types";
import type { AreaDef } from "../areas/types";
import type { BotDifficultyDef } from "../bot-difficulty";
import type { EmplacementDef } from "../seats/types";
import type { SupplyDef } from "../supply/types";
import type { DroneDef } from "../drone/types";
import type { VehicleDef } from "../vehicles/types";
import type { PingDef } from "../ping-types";
import type { UnitDef } from "../units/types";
import { UNIT_DEFS } from "./units";
import { contentHash as hashOf, Registry } from "../registry";
import { ACTOR_DEFS } from "./actors";
import { AMMO_DEFS } from "./ammo";
import { AREA_DEFS, ROCKET_SMOKE_AREA } from "./areas";
import { CATEGORY_DEFS } from "./categories";
import { DAMAGE_TYPE_DEFS } from "./damage-types";
import { DIFFICULTY_DEFS } from "./difficulties";
import { EMPLACEMENT_AMMO, EMPLACEMENT_DEFS, EMPLACEMENT_ITEMS, EMPLACEMENT_PROJECTILES } from "./emplacements";
import { DUTY_FLASHLIGHT, EQUIPMENT_ITEMS, FLASHLIGHT, POWER_TORCH, SUPPLY_DEFS } from "./items-equipment";
import { DRONE_DEFS, DRONE_ITEMS, DRONE_PROFILE, DRONE_PROJECTILES } from "./drones";
import { FIRE_GAS_AMMO, FIRE_GAS_ITEMS, FIRE_GAS_PROJECTILES } from "./fire-gas";
import { ARSENAL_AMMO, ARSENAL_ITEMS, LAUNCHER_PROJECTILES } from "./arsenal";
import { LEGACY_ITEMS } from "./items-legacy";
import { MATERIAL_DEFS } from "./materials";
import { BATON, MELEE_AMMO, MELEE_ITEMS } from "./melee";
import { CONCUSSED, HAMMER } from "./hammer";
import { KNOCKED_OUT, SAP } from "./sap";
import { LASER_AMMO, LASER_ITEMS } from "./laser";
import { PROFILE_DEFS } from "./profiles";
import { GRENADE_PROJECTILES } from "./projectiles";
import { PORTAL_AMMO, PORTAL_ITEMS, PORTAL_PROJECTILES } from "./portal";
import { DEPLOYABLE_ITEMS, DEPLOYABLE_PROFILES, DEPLOYABLE_PROJECTILES, MINE_DEFS } from "./deployables";
import type { MineDef } from "../deployables/types";
import { RULE_STATUSES, STATUS_DEFS } from "./statuses";
import { TEAM_DEFS } from "./teams";
import { VEHICLE_DEFS, VEHICLE_PROFILES } from "./vehicles";
import { TASER_AMMO, TASER_ITEMS, TASER_PROJECTILES } from "./taser";
import { PING_DEFS } from "./pings";
import { CRYO_ITEMS, CRYO_PROJECTILES } from "./cryo";
import type { SwitchDef } from "../lamps/types";
import { SWITCH_DEFS } from "./switches";
import type { DoorDef } from "../doors/types";
import { DOOR_DEFS } from "./doors";
import { HEIST_ITEMS, LOOT_BURDENS, LOOT_DEFS, SAFE_DEFS } from "./heist";
import type { LootDef, SafeDef } from "../heist/types";
import { NOISE_ITEMS, NOISE_PROJECTILES } from "./noise";
import type { GuardDef } from "../guards/types";
import { GUARD_DEFS } from "./guards";
import { ARCANA_ACTORS, ARCANA_AMMO, ARCANA_AREAS, ARCANA_DAMAGE_TYPES, ARCANA_ITEMS, ARCANA_LESSON_EXTRAS, ARCANA_PROFILES, ARCANA_PROJECTILES, ARCANA_STATUSES } from "./arcana";
import type { BuildingDef } from "../build/types";
import { BUY_DEFS, type BuyDef } from "./strike-catalogue";
import { BOMB_DEFS, STRIKE_ITEMS } from "./strike-bomb";
import type { BombDef } from "../strike/bomb-types";
import { BUILDING_AMMO, BUILDING_DEFS, BUILDING_ITEMS, BUILDING_PROFILES, BUILDING_PROJECTILES, BUILDING_STATUSES } from "./buildings";
import { GARAND_AMMO, GARAND_ITEMS } from "./arsenal/garand";
import { BINOCULAR_ITEMS } from "./binoculars";
import { BEACON_DEFS } from "./beacon";
import type { BeaconDef } from "../beacon/types";
import { NIGHTFALL_CONTENT } from "./nightfall";
import { CTF_STATUSES, FLAG_DEFS } from "./ctf";
import type { FlagDef } from "../ctf/types";
import { DEADWATCH_ACTORS, DEADWATCH_PROFILES } from "./deadwatch";
import { HERO_ACTORS } from "./shardfall-actors";
import { ARMOUR_ITEMS } from "./armour";
import { COURSE_DEFS, LESSON_DEFS, lessonsWith } from "./tutorial";
import type { CourseDef, LessonDef } from "../tutorial/types";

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
/** The teams: raiders, task force, the deathmatch's everyone (the N-team proofs' `test-` third team is not one: content/teams.ts TEST_TEAM_DEFS). */
export const TEAMS = new Registry<TeamDef>("team").add(...TEAM_DEFS);

// appended (foundation P4: the projectile framework, sim/projectiles/)
/** Everything that flies: today's three grenades, the launchers' rockets and 40 mm rounds (later shells …). */
export const PROJECTILES = new Registry<ProjectileDef>("projectile").add(...GRENADE_PROJECTILES).add(...LAUNCHER_PROJECTILES);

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

// appended (foundation P6b: actors, sim/teams/actors.ts)
/** The bodies soldiers fight in: the soldier (later zombies, hostages). */
export const ACTORS = new Registry<ActorDef>("actor").add(...ACTOR_DEFS);

// appended (the emplacements, content/emplacements.ts): the mounted weapons, their rounds, the nests and pits
AMMO.add(...EMPLACEMENT_AMMO);
ITEMS.add(...EMPLACEMENT_ITEMS);
PROJECTILES.add(...EMPLACEMENT_PROJECTILES);
/** What the map's crewed placements stand for: an MG nest, a mortar pit (seats and mounts: sim/seats/). */
export const EMPLACEMENTS = new Registry<EmplacementDef>("emplacement").add(...EMPLACEMENT_DEFS);

// appended (Phase 6: equipment and consumables, content/items-equipment.ts): the bandage, the medkit, the ammo box, the
// gas mask, night vision
ITEMS.add(...EQUIPMENT_ITEMS);
/** What a deployed crate hands out (the ammo box's: sim/supply/). */
export const SUPPLIES = new Registry<SupplyDef>("supply").add(...SUPPLY_DEFS);

// appended (Phase 4 melee, content/melee.ts): the chainsaw's fuel; the machete, the chainsaw, the riot shield
AMMO.add(...MELEE_AMMO);
ITEMS.add(...MELEE_ITEMS);

// appended (Phase 5: the deployables, content/deployables.ts): the mines, the satchel and the flare; what the satchel and
// the flare fly as (the flare's light is the areas': content/areas.ts), and a mine as a body
ITEMS.add(...DEPLOYABLE_ITEMS);
PROJECTILES.add(...DEPLOYABLE_PROJECTILES);
PROFILES.add(...DEPLOYABLE_PROFILES);
/** The mines: AP, AT, the tripwire (sim/deployables/). */
export const MINES = new Registry<MineDef>("mine").add(...MINE_DEFS);
// appended (Phase 4: the laser rifle, content/laser.ts): its energy cell, the rifle
AMMO.add(...LASER_AMMO);
ITEMS.add(...LASER_ITEMS);
// appended (Phase 7: the drone, content/drones.ts): the kit, the grenade its clamp drops, its airframe's profile, the quad
ITEMS.add(...DRONE_ITEMS);
PROJECTILES.add(...DRONE_PROJECTILES);
PROFILES.add(DRONE_PROFILE);
/** The piloted drones: the quadcopter (sim/drone/). */
export const DRONES = new Registry<DroneDef>("drone").add(...DRONE_DEFS);
// appended (Phase 8: the vehicles, content/vehicles.ts): their hulls' armour and the vehicles
PROFILES.add(...VEHICLE_PROFILES);
/** What drives on the map: a pickup, a Humvee (sim/vehicles/). */
export const VEHICLES = new Registry<VehicleDef>("vehicle").add(...VEHICLE_DEFS);

// appended (Phases 4–5: fire and gas, content/fire-gas.ts): the flamethrower's fuel; the Molotov, the gas grenade, the
// flamethrower; the bottle and the canister in flight
AMMO.add(...FIRE_GAS_AMMO);
ITEMS.add(...FIRE_GAS_ITEMS);
PROJECTILES.add(...FIRE_GAS_PROJECTILES);
// appended (Phase 4: the taser, content/taser.ts): its cartridge, the taser, its probes
AMMO.add(...TASER_AMMO);
ITEMS.add(...TASER_ITEMS);
PROJECTILES.add(...TASER_PROJECTILES);
// appended (Phase 5: the freeze grenade, content/cryo.ts): the grenade, its canister in flight (its frost is AREAS')
ITEMS.add(...CRYO_ITEMS);
PROJECTILES.add(...CRYO_PROJECTILES);

// appended (team pings, content/pings.ts)
/** The kinds of ping: the plain ping, the wheel's five, "Enemy spotted" and "Item here" (sim/pings.ts; `Command.ping` names one by its index). */
export const PINGS = new Registry<PingDef>("ping").add(...PING_DEFS);

// appended (Heist's world pieces: lamps as state, content/switches.ts)
/** What turns the map's lamps off and on: the light switch, the fuse box (sim/lamps/). */
export const SWITCHES = new Registry<SwitchDef>("switch").add(...SWITCH_DEFS);
// appended (Heist's world pieces: doors, content/doors.ts)
/** The doors that fill a doorway: the wooden door, the steel door (sim/doors/). */
export const DOORS = new Registry<DoorDef>("door").add(...DOOR_DEFS);

// appended (Heist, content/heist.ts): the thief's lockpick, the guard's keys
ITEMS.add(...HEIST_ITEMS);
/** What a thief carries out: the loot bag (sim/heist/loot.ts). */
export const LOOTS = new Registry<LootDef>("loot").add(...LOOT_DEFS);
/** What holds the loot: the safe (sim/heist/safe.ts). */
export const SAFES = new Registry<SafeDef>("safe").add(...SAFE_DEFS);
// appended (Heist's world pieces: the noise maker, content/noise.ts): the clacker, and what it flies as
ITEMS.add(...NOISE_ITEMS);
PROJECTILES.add(...NOISE_PROJECTILES);
// appended (Arcana, content/arcana/): twenty unusual items for the sandbox, batch by batch — whatever each brings
AMMO.add(...ARCANA_AMMO);
ITEMS.add(...ARCANA_ITEMS);
DAMAGE_TYPES.add(...ARCANA_DAMAGE_TYPES);
PROFILES.add(...ARCANA_PROFILES);
STATUSES.add(...ARCANA_STATUSES);
PROJECTILES.add(...ARCANA_PROJECTILES);
AREAS.add(...ARCANA_AREAS);
ACTORS.add(...ARCANA_ACTORS);

// appended (Heist: the guards' brain, content/guards.ts)
/** How well a guard watches, searches and arrests, by bot difficulty (sim/guards/). */
export const GUARDS = new Registry<GuardDef>("guard").add(...GUARD_DEFS);

// appended (Buildings, content/buildings/): the builder's kit and what else a batch carries, the structures' armour,
// and the buildings themselves
AMMO.add(...BUILDING_AMMO);
ITEMS.add(...BUILDING_ITEMS);
PROJECTILES.add(...BUILDING_PROJECTILES);
PROFILES.add(...BUILDING_PROFILES);
STATUSES.add(...BUILDING_STATUSES);
/** What a builder's kit puts up: the Floodlight Tower, the Supply Depot, the Med Tent … (sim/build/). */
export const BUILDINGS = new Registry<BuildingDef>("building").add(...BUILDING_DEFS);

// appended (Strike: content/strike-catalogue.ts)
/** What Strike sells: the arsenal at its prices, kevlar and helmet, the defuse kit's place (sim/strike/buy.ts). */
export const BUYS = new Registry<BuyDef>("buy").add(...BUY_DEFS);

// appended (Strike's bomb: content/strike-bomb.ts): the defuse kit the catalogue sells, and the bomb itself
ITEMS.add(...STRIKE_ITEMS);
/** The bombs a round of Strike plays with: the plain one (sim/strike/bomb.ts). */
export const BOMBS = new Registry<BombDef>("bomb").add(...BOMB_DEFS);

// appended (the owner's asks: the M1 Garand and its round, content/arsenal/garand.ts; then the binoculars, content/binoculars.ts)
AMMO.add(...GARAND_AMMO);
ITEMS.add(...GARAND_ITEMS);
ITEMS.add(...BINOCULAR_ITEMS);

// appended (Beacon: content/beacon.ts)
/** The beacons a match of Beacon is played over: the field lantern (sim/beacon/). */
export const BEACONS = new Registry<BeaconDef>("beacon").add(...BEACON_DEFS);
// appended (Nightfall, content/nightfall.ts): its two sides, the Hollow's body, flesh and claws, what light and dark do to them
TEAMS.add(...NIGHTFALL_CONTENT.teams);
ACTORS.add(...NIGHTFALL_CONTENT.actors);
PROFILES.add(...NIGHTFALL_CONTENT.profiles);
ITEMS.add(...NIGHTFALL_CONTENT.items);
STATUSES.add(...NIGHTFALL_CONTENT.statuses);

// appended (Capture the Flag, content/ctf.ts): what a flag's carrier wears, and the flags
STATUSES.add(...CTF_STATUSES);
/** The flags a match of Capture the Flag is played with: the plain one (sim/ctf/flag.ts). */
export const FLAGS = new Registry<FlagDef>("flag").add(...FLAG_DEFS);

// appended (match rules, sim/damage/regen.ts): the mark of health coming back
STATUSES.add(...RULE_STATUSES);

// appended (a rocket's smoke, sim/projectiles/trail.ts): the smoke a rocket leaves along its path and a tube behind it
AREAS.add(ROCKET_SMOKE_AREA);

// appended (the flashlight as an item, content/items-equipment.ts): the lamp on the shoulder strap that F switches
ITEMS.add(FLASHLIGHT);
// appended (Heist's guards: a stronger lamp, their beams read by the thieves): the duty flashlight
ITEMS.add(DUTY_FLASHLIGHT);
// appended (body armour, content/armour.ts): the eleven pieces worn in the body armour's slot
ITEMS.add(...ARMOUR_ITEMS);
// appended (the owner's ask: a more powerful light, content/items-equipment.ts): the high-power torch on the shoulder
ITEMS.add(POWER_TORCH);
// appended (the owner's ask: a police baton, content/melee.ts): fast blunt blows, a heavy one that dazes
ITEMS.add(BATON);

ACTORS.add(...DEADWATCH_ACTORS);
PROFILES.add(...DEADWATCH_PROFILES);
// appended (the owner's hammer: physical damage or a one-second contact stun)
ITEMS.add(HAMMER);
STATUSES.add(CONCUSSED);
// appended (Heist's takedowns, content/sap.ts): the thief's sap, and out cold
ITEMS.add(SAP);
STATUSES.add(KNOCKED_OUT);
// appended (Heist: loot all over the depot, content/heist.ts): what the lighter and the heavier loot weigh
STATUSES.add(...LOOT_BURDENS);
// appended (Shardfall, examples/shardfall/: the heroes' bodies)
ACTORS.add(...HERO_ACTORS);

// appended (the Tutorial, content/tutorial.ts: sim/tutorial/)
/** The Tutorial's courses: the map each is laid out on, what its enemies carry. */
export const COURSES = new Registry<CourseDef>("course").add(...COURSE_DEFS);
/** The Tutorial's lessons, in the order their course plays them (with what Arcana lays out in its armoury). */
export const LESSONS = new Registry<LessonDef>("lesson").add(...lessonsWith(LESSON_DEFS, ARCANA_LESSON_EXTRAS));

// appended (the base-war mode's units, content/units.ts: sim/units/)
/** The units a base-war spawner sends: riflemen, rocket troops, snipers, medics … (sim/units/). */
export const UNITS = new Registry<UnitDef>("unit").add(...UNIT_DEFS);

/** Every content registry, in the order they are filled and hashed. */
export const CONTENT_REGISTRIES = [CATEGORIES, AMMO, ITEMS, DAMAGE_TYPES, PROFILES, STATUSES, MATERIALS, TEAMS, PROJECTILES, AREAS, BOT_DIFFICULTIES, ACTORS, EMPLACEMENTS, SUPPLIES, MINES, DRONES, VEHICLES, PINGS, SWITCHES, DOORS, LOOTS, SAFES, GUARDS, BUILDINGS, BUYS, BOMBS, BEACONS, FLAGS, COURSES, LESSONS, UNITS] as const;

/** The hash of every definition (test-only ones left out). */
export const contentHash = (): number => hashOf(CONTENT_REGISTRIES);
