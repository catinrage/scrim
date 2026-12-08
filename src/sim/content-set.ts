/**
 * Isolated per-match content sets & game package manifests (`M4.1` / `M4.3`, D8):
 *
 * A `GamePackage` bundles data definitions (items, ammo, actors, teams, modes, buildings, …)
 * plus optional code registrations (modes, entity kinds, action behaviours, building works, bot brains).
 * `createContentSet(packages)` topologically resolves `requires`, constructs isolated `Registry<T>`
 * instances without touching global singletons, and computes a deterministic `contentHash()`.
 *
 * `defaultContentSet()` exposes the built-in Scrim registries through the exact same `ContentSet`
 * interface so validators, tests, and package-scoped code share one contract.
 */
import type { AreaDef } from "./areas/types";
import type { BeaconDef } from "./beacon/types";
import type { BotDifficultyDef } from "./bot-difficulty";
import { brains as defaultBrains, type BrainDef } from "./brain-registry";
import type { BuildingDef } from "./build/types";
import { hasWork, workOf, type WorkBehaviour } from "./build/work-registry";
import {
  ACTORS,
  AMMO,
  AREAS,
  BEACONS,
  BOMBS,
  BOT_DIFFICULTIES,
  BUILDINGS,
  BUYS,
  CATEGORIES,
  CONTENT_REGISTRIES,
  COURSES,
  DAMAGE_TYPES,
  DOORS,
  DRONES,
  EMPLACEMENTS,
  FLAGS,
  GUARDS,
  ITEMS,
  LESSONS,
  LOOTS,
  MATERIALS,
  MINES,
  PINGS,
  PROFILES,
  PROJECTILES,
  SAFES,
  STATUSES,
  SUPPLIES,
  SWITCHES,
  TEAMS,
  UNITS,
  VEHICLES,
} from "./content";
import type { BuyDef } from "./content/strike-catalogue";
import type { FlagDef } from "./ctf/types";
import type { DamageTypeDef, ResistanceProfile, StatusDef, TileMaterial } from "./damage/types";
import type { MineDef } from "./deployables/types";
import type { DoorDef } from "./doors/types";
import type { DroneDef } from "./drone/types";
import type { GuardDef } from "./guards/types";
import type { LootDef, SafeDef } from "./heist/types";
import { behaviourOfKind, hasBehaviour, type ActionBehaviour } from "./items/behaviour-registry";
import type { ActionKind, AmmoDef, CategoryDef, ItemDef } from "./items/types";
import type { SwitchDef } from "./lamps/types";
import type { PingDef } from "./ping-types";
import type { ProjectileDef } from "./projectiles/types";
import { contentHash as hashOf, Registry } from "./registry";
import type { EmplacementDef } from "./seats/types";
import type { BombDef } from "./strike/bomb-types";
import type { SupplyDef } from "./supply/types";
import { modes as defaultModes, type GameModeDef } from "./teams/mode-registry";
import type { ActorDef, TeamDef } from "./teams/types";
import type { CourseDef, LessonDef } from "./tutorial/types";
import type { UnitDef } from "./units/types";
import type { VehicleDef } from "./vehicles/types";
import type { AnyKindDef, EntityKindId } from "./world/entity";
import { entityKinds as defaultEntityKinds } from "./world/kind-registry";

/** Declarative content definitions contributed by a `GamePackage`. */
export interface PackageContentEntries {
  readonly categories?: readonly CategoryDef[];
  readonly ammo?: readonly AmmoDef[];
  readonly items?: readonly ItemDef[];
  readonly damageTypes?: readonly DamageTypeDef[];
  readonly profiles?: readonly ResistanceProfile[];
  readonly statuses?: readonly StatusDef[];
  readonly materials?: readonly TileMaterial[];
  readonly teams?: readonly TeamDef[];
  readonly projectiles?: readonly ProjectileDef[];
  readonly areas?: readonly AreaDef[];
  readonly botDifficulties?: readonly BotDifficultyDef[];
  readonly actors?: readonly ActorDef[];
  readonly emplacements?: readonly EmplacementDef[];
  readonly supplies?: readonly SupplyDef[];
  readonly mines?: readonly MineDef[];
  readonly drones?: readonly DroneDef[];
  readonly vehicles?: readonly VehicleDef[];
  readonly pings?: readonly PingDef[];
  readonly switches?: readonly SwitchDef[];
  readonly doors?: readonly DoorDef[];
  readonly loots?: readonly LootDef[];
  readonly safes?: readonly SafeDef[];
  readonly guards?: readonly GuardDef[];
  readonly buildings?: readonly BuildingDef[];
  readonly buys?: readonly BuyDef[];
  readonly bombs?: readonly BombDef[];
  readonly beacons?: readonly BeaconDef[];
  readonly flags?: readonly FlagDef[];
  readonly courses?: readonly CourseDef[];
  readonly lessons?: readonly LessonDef[];
  readonly units?: readonly UnitDef[];
}

/** A composable game or kit package (`M4.3`). */
export interface GamePackage {
  readonly id: string;
  readonly name: string;
  readonly requires?: readonly string[];
  readonly content?: PackageContentEntries;
  readonly modes?: readonly GameModeDef[];
  readonly entityKinds?: readonly AnyKindDef[];
  readonly behaviours?: Readonly<Record<string, ActionBehaviour>>;
  readonly works?: Readonly<Record<string, WorkBehaviour>>;
  readonly brains?: readonly BrainDef[];
}

/** A complete, self-contained set of content and code registries for a match or game (`M4.1`). */
export interface ContentSet {
  readonly packages: readonly string[];
  readonly categories: Registry<CategoryDef>;
  readonly ammo: Registry<AmmoDef>;
  readonly items: Registry<ItemDef>;
  readonly damageTypes: Registry<DamageTypeDef>;
  readonly profiles: Registry<ResistanceProfile>;
  readonly statuses: Registry<StatusDef>;
  readonly materials: Registry<TileMaterial>;
  readonly teams: Registry<TeamDef>;
  readonly projectiles: Registry<ProjectileDef>;
  readonly areas: Registry<AreaDef>;
  readonly botDifficulties: Registry<BotDifficultyDef>;
  readonly actors: Registry<ActorDef>;
  readonly emplacements: Registry<EmplacementDef>;
  readonly supplies: Registry<SupplyDef>;
  readonly mines: Registry<MineDef>;
  readonly drones: Registry<DroneDef>;
  readonly vehicles: Registry<VehicleDef>;
  readonly pings: Registry<PingDef>;
  readonly switches: Registry<SwitchDef>;
  readonly doors: Registry<DoorDef>;
  readonly loots: Registry<LootDef>;
  readonly safes: Registry<SafeDef>;
  readonly guards: Registry<GuardDef>;
  readonly buildings: Registry<BuildingDef>;
  readonly buys: Registry<BuyDef>;
  readonly bombs: Registry<BombDef>;
  readonly beacons: Registry<BeaconDef>;
  readonly flags: Registry<FlagDef>;
  readonly courses: Registry<CourseDef>;
  readonly lessons: Registry<LessonDef>;
  readonly units: Registry<UnitDef>;
  readonly registries: readonly Registry<any>[];
  modes(): Readonly<Record<string, GameModeDef>>;
  entityKinds(): Readonly<Record<EntityKindId, AnyKindDef>>;
  hasBehaviour(kind: string): boolean;
  behaviourOf(kind: string): ActionBehaviour | undefined;
  hasWork(kind: string): boolean;
  workOf(kind: string): WorkBehaviour | undefined;
  brains(): Readonly<Record<string, BrainDef>>;
  contentHash(): number;
}

/** Topologically sort `packages` by their `requires` edges (detecting duplicates, missing deps, and cycles). */
export function resolvePackageOrder(packages: readonly GamePackage[]): readonly GamePackage[] {
  const byId = new Map<string, GamePackage>();
  for (const pkg of packages) {
    if (!pkg.id || typeof pkg.id !== "string") throw new Error("GamePackage requires a non-empty string id");
    if (byId.has(pkg.id)) throw new Error(`Duplicate GamePackage "${pkg.id}"`);
    byId.set(pkg.id, pkg);
  }
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: GamePackage[] = [];

  const visit = (id: string, chain: string[]): void => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Circular GamePackage dependency: ${[...chain, id].join(" -> ")}`);
    }
    const pkg = byId.get(id);
    if (!pkg) {
      throw new Error(`Missing required GamePackage "${id}" (required by "${chain[chain.length - 1] ?? "root"}")`);
    }
    visiting.add(id);
    for (const dep of pkg.requires ?? []) visit(dep, [...chain, id]);
    visiting.delete(id);
    visited.add(id);
    ordered.push(pkg);
  };

  for (const pkg of packages) visit(pkg.id, []);
  return ordered;
}

/** Build an isolated `ContentSet` from an ordered/dependent list of `GamePackage`s without mutating globals. */
export function createContentSet(packages: readonly GamePackage[]): ContentSet {
  const ordered = resolvePackageOrder(packages);
  const categories = new Registry<CategoryDef>("category");
  const ammo = new Registry<AmmoDef>("ammo");
  const items = new Registry<ItemDef>("item");
  const damageTypes = new Registry<DamageTypeDef>("damage type");
  const profiles = new Registry<ResistanceProfile>("resistance profile");
  const statuses = new Registry<StatusDef>("status");
  const materials = new Registry<TileMaterial>("tile material");
  const teams = new Registry<TeamDef>("team");
  const projectiles = new Registry<ProjectileDef>("projectile");
  const areas = new Registry<AreaDef>("area");
  const botDifficulties = new Registry<BotDifficultyDef>("bot difficulty");
  const actors = new Registry<ActorDef>("actor");
  const emplacements = new Registry<EmplacementDef>("emplacement");
  const supplies = new Registry<SupplyDef>("supply");
  const mines = new Registry<MineDef>("mine");
  const drones = new Registry<DroneDef>("drone");
  const vehicles = new Registry<VehicleDef>("vehicle");
  const pings = new Registry<PingDef>("ping");
  const switches = new Registry<SwitchDef>("switch");
  const doors = new Registry<DoorDef>("door");
  const loots = new Registry<LootDef>("loot");
  const safes = new Registry<SafeDef>("safe");
  const guards = new Registry<GuardDef>("guard");
  const buildings = new Registry<BuildingDef>("building");
  const buys = new Registry<BuyDef>("buy");
  const bombs = new Registry<BombDef>("bomb");
  const beacons = new Registry<BeaconDef>("beacon");
  const flags = new Registry<FlagDef>("flag");
  const courses = new Registry<CourseDef>("course");
  const lessons = new Registry<LessonDef>("lesson");
  const units = new Registry<UnitDef>("unit");

  const modeMap: Record<string, GameModeDef> = Object.create(null) as Record<string, GameModeDef>;
  const kindMap: Record<EntityKindId, AnyKindDef> = Object.create(null) as Record<EntityKindId, AnyKindDef>;
  const behaviourMap: Record<string, ActionBehaviour> = Object.create(null) as Record<string, ActionBehaviour>;
  const workMap: Record<string, WorkBehaviour> = Object.create(null) as Record<string, WorkBehaviour>;
  const brainMap: Record<string, BrainDef> = Object.create(null) as Record<string, BrainDef>;

  for (const pkg of ordered) {
    const c = pkg.content;
    if (c) {
      if (c.categories?.length) categories.add(...c.categories);
      if (c.ammo?.length) ammo.add(...c.ammo);
      if (c.items?.length) items.add(...c.items);
      if (c.damageTypes?.length) damageTypes.add(...c.damageTypes);
      if (c.profiles?.length) profiles.add(...c.profiles);
      if (c.statuses?.length) statuses.add(...c.statuses);
      if (c.materials?.length) materials.add(...c.materials);
      if (c.teams?.length) teams.add(...c.teams);
      if (c.projectiles?.length) projectiles.add(...c.projectiles);
      if (c.areas?.length) areas.add(...c.areas);
      if (c.botDifficulties?.length) botDifficulties.add(...c.botDifficulties);
      if (c.actors?.length) actors.add(...c.actors);
      if (c.emplacements?.length) emplacements.add(...c.emplacements);
      if (c.supplies?.length) supplies.add(...c.supplies);
      if (c.mines?.length) mines.add(...c.mines);
      if (c.drones?.length) drones.add(...c.drones);
      if (c.vehicles?.length) vehicles.add(...c.vehicles);
      if (c.pings?.length) pings.add(...c.pings);
      if (c.switches?.length) switches.add(...c.switches);
      if (c.doors?.length) doors.add(...c.doors);
      if (c.loots?.length) loots.add(...c.loots);
      if (c.safes?.length) safes.add(...c.safes);
      if (c.guards?.length) guards.add(...c.guards);
      if (c.buildings?.length) buildings.add(...c.buildings);
      if (c.buys?.length) buys.add(...c.buys);
      if (c.bombs?.length) bombs.add(...c.bombs);
      if (c.beacons?.length) beacons.add(...c.beacons);
      if (c.flags?.length) flags.add(...c.flags);
      if (c.courses?.length) courses.add(...c.courses);
      if (c.lessons?.length) lessons.add(...c.lessons);
      if (c.units?.length) units.add(...c.units);
    }
    for (const m of pkg.modes ?? []) {
      if (Object.hasOwn(modeMap, m.id)) throw new Error(`Duplicate mode "${m.id}" in package "${pkg.id}"`);
      modeMap[m.id] = m;
    }
    for (const k of pkg.entityKinds ?? []) {
      if (Object.hasOwn(kindMap, k.id)) throw new Error(`Duplicate entity kind "${k.id}" in package "${pkg.id}"`);
      kindMap[k.id] = k;
    }
    for (const [k, b] of Object.entries(pkg.behaviours ?? {})) {
      if (Object.hasOwn(behaviourMap, k)) throw new Error(`Duplicate action behaviour "${k}" in package "${pkg.id}"`);
      behaviourMap[k] = b;
    }
    for (const [k, w] of Object.entries(pkg.works ?? {})) {
      if (Object.hasOwn(workMap, k)) throw new Error(`Duplicate building work "${k}" in package "${pkg.id}"`);
      workMap[k] = w;
    }
    for (const b of pkg.brains ?? []) {
      if (Object.hasOwn(brainMap, b.id)) throw new Error(`Duplicate brain "${b.id}" in package "${pkg.id}"`);
      brainMap[b.id] = b;
    }
  }

  const registries = [
    categories, ammo, items, damageTypes, profiles, statuses, materials, teams, projectiles, areas,
    botDifficulties, actors, emplacements, supplies, mines, drones, vehicles, pings, switches, doors,
    loots, safes, guards, buildings, buys, bombs, beacons, flags, courses, lessons, units,
  ] as const;

  return {
    packages: ordered.map((p) => p.id),
    categories, ammo, items, damageTypes, profiles, statuses, materials, teams, projectiles, areas,
    botDifficulties, actors, emplacements, supplies, mines, drones, vehicles, pings, switches, doors,
    loots, safes, guards, buildings, buys, bombs, beacons, flags, courses, lessons, units,
    registries,
    modes: () => modeMap,
    entityKinds: () => kindMap,
    hasBehaviour: (kind) => Object.hasOwn(behaviourMap, kind),
    behaviourOf: (kind) => behaviourMap[kind],
    hasWork: (kind) => Object.hasOwn(workMap, kind),
    workOf: (kind) => workMap[kind],
    brains: () => brainMap,
    contentHash: () => hashOf(registries),
  };
}

let cachedDefault: ContentSet | null = null;

/** View of the built-in Scrim registries wrapped as a `ContentSet`. */
export function defaultContentSet(): ContentSet {
  return (cachedDefault ??= {
    packages: ["scrim-builtin"],
    categories: CATEGORIES,
    ammo: AMMO,
    items: ITEMS,
    damageTypes: DAMAGE_TYPES,
    profiles: PROFILES,
    statuses: STATUSES,
    materials: MATERIALS,
    teams: TEAMS,
    projectiles: PROJECTILES,
    areas: AREAS,
    botDifficulties: BOT_DIFFICULTIES,
    actors: ACTORS,
    emplacements: EMPLACEMENTS,
    supplies: SUPPLIES,
    mines: MINES,
    drones: DRONES,
    vehicles: VEHICLES,
    pings: PINGS,
    switches: SWITCHES,
    doors: DOORS,
    loots: LOOTS,
    safes: SAFES,
    guards: GUARDS,
    buildings: BUILDINGS,
    buys: BUYS,
    bombs: BOMBS,
    beacons: BEACONS,
    flags: FLAGS,
    courses: COURSES,
    lessons: LESSONS,
    units: UNITS,
    registries: CONTENT_REGISTRIES,
    modes: defaultModes,
    entityKinds: defaultEntityKinds,
    hasBehaviour: (kind) => hasBehaviour(kind as ActionKind),
    behaviourOf: (kind) => behaviourOfKind(kind),
    hasWork,
    workOf: (kind) => (hasWork(kind) ? workOf({ kind } as any) : undefined),
    brains: defaultBrains,
    contentHash: () => hashOf(CONTENT_REGISTRIES),
  });
}
