/**
 * The model registries (P7b): MATERIALS and MODELS, filled here in one fixed
 * order whatever imports this first, deep-frozen (sim/registry.ts). A model's
 * row in the atlas is its index + 1 (row 0 is "no model"). What each item is
 * drawn with is model-items.ts. How to add a material or a model, and how
 * many the atlas holds: README.md here.
 *
 * APPEND ONLY: a new model at the end of its family's list, a new family at
 * the end of MODELS. (A scenario's own models — the showcase,
 * tools/scenarios/looks-showcase.ts — are not here: the page they are shown
 * on is handed them, client/systems/looks.ts `add`.)
 */
import { registerModelAtlasProvider } from "../../render/model-source";
import { Registry } from "../../sim/registry";
import { ARSENAL_MODELS } from "./arsenal/models";
import { GRENADE_MODELS } from "./model-grenades";
import { GUN_MODELS } from "./model-guns";
import { LEGACY_MODELS } from "./model-legacy";
import { MATERIAL_DEFS } from "./model-materials";
import { PORTAL_MODELS } from "./portal/model";
import { DEPLOYABLE_MATERIALS, DEPLOYABLE_MODELS } from "./deployables/models";
import { EMPLACEMENT_MODELS } from "./emplacements/models";
import { EQUIPMENT_MODELS } from "./equipment/models";
import { BLADE_MODELS } from "./melee/models";
import { SHIELD_MODELS } from "./melee/shield-model";
import { LASER_COLOUR_MODELS, LASER_MODELS } from "./laser/model";
import { LASER_COLOUR_MATERIALS } from "./laser/colours";
import { DRONE_MODELS } from "./drone/models";
import { ESCORT_MATERIALS } from "./drone/escort-materials";
import { VEHICLE_TRIM } from "./vehicles/models-trim";
import { VEHICLE_MODELS } from "./vehicles/models";
import { FIRE_GAS_MODELS } from "./fire-gas/models";
import { TASER_MODELS } from "./taser/model";
import { CRYO_MODELS } from "./cryo/models";
import { HEIST_MODELS } from "./heist/models";
import { DOOR_MODELS } from "./fixtures/door-models";
import { BULKHEAD_MODELS } from "./fixtures/bulkhead-model";
import { SWITCH_MODELS } from "./fixtures/switch-models";
import { NOISE_MODELS } from "./noise/models";
import { ARCANA_MATERIALS, ARCANA_MODELS } from "./arcana";
import { BUILDING_MATERIALS, BUILDING_MODELS } from "./buildings";
import { HEIST_KIT_MODELS } from "./heist/kit-models";
import { STRIKE_MODELS } from "./strike/models";
import { CTF_MATERIALS, CTF_MODELS } from "./ctf/models";
import { BINOCULAR_MODELS } from "./equipment/binoculars";
import { DUTY_FLASHLIGHT_MODELS, FLASHLIGHT_MODELS, POWER_TORCH_MODELS } from "./equipment/flashlight";
import { BATON_MATERIALS, BATON_MODELS } from "./melee/baton";
import { HAMMER_MODEL } from "./melee/hammer";
import { SAP_MODELS } from "./heist/sap";
import { LOOT_MODELS } from "./heist/loot-models";
import { GARAND_MODELS } from "./arsenal/garand-model";
import { BEACON_MATERIALS, BEACON_MODELS } from "./beacon/models";
import { NIGHTFALL_MATERIALS, NIGHTFALL_MODELS } from "./nightfall/claws";
import { ARMOUR_MATERIALS, ARMOUR_MODELS } from "./armour/models";
import type { MaterialDef, ModelDef, ModelId } from "./model-types";

export const MATERIALS = new Registry<MaterialDef>("material").add(...MATERIAL_DEFS);

export const MODELS = new Registry<ModelDef>("model").add(...LEGACY_MODELS).add(...GUN_MODELS).add(...GRENADE_MODELS).add(...ARSENAL_MODELS);
// appended (the portal gun: client/looks/portal/model.ts)
MODELS.add(...PORTAL_MODELS);
// appended (the emplacements: client/looks/emplacements/)
MODELS.add(...EMPLACEMENT_MODELS);
// appended (Phase 6: equipment, client/looks/equipment/models.ts)
MODELS.add(...EQUIPMENT_MODELS);
// appended (Phase 4 melee: client/looks/melee/)
MODELS.add(...BLADE_MODELS).add(...SHIELD_MODELS);
// appended (Phase 5: the deployables' materials and models, client/looks/deployables/models.ts)
MATERIALS.add(...DEPLOYABLE_MATERIALS);
MODELS.add(...DEPLOYABLE_MODELS);
// appended (Phase 4: the laser rifle, client/looks/laser/model.ts)
MODELS.add(...LASER_MODELS);
// appended (Phase 7: the drone, client/looks/drone/models.ts)
MODELS.add(...DRONE_MODELS);
// appended (Phase 8: the vehicles, client/looks/vehicles/)
MODELS.add(...VEHICLE_MODELS);
// appended (Phases 4–5: fire and gas, client/looks/fire-gas/models.ts)
MODELS.add(...FIRE_GAS_MODELS);
// appended (Phase 4: the taser, client/looks/taser/model.ts)
MODELS.add(...TASER_MODELS);
// appended (Phase 5: the freeze grenade, client/looks/cryo/models.ts)
MODELS.add(...CRYO_MODELS);
// appended (Heist: the tools, the safe and the loot, client/looks/heist/models.ts)
MODELS.add(...HEIST_MODELS);
// appended (Heist's world pieces: doors and switches, client/looks/fixtures/)
MODELS.add(...DOOR_MODELS).add(...SWITCH_MODELS);
// appended (Heist's world pieces: the noise maker, client/looks/noise/models.ts)
MODELS.add(...NOISE_MODELS);
// appended (Arcana: client/looks/arcana/, batch by batch — and, since the atlas holds more than 64, the materials a
// batch brings)
MATERIALS.add(...ARCANA_MATERIALS);
MODELS.add(...ARCANA_MODELS);
// appended (Buildings: client/looks/buildings/, batch by batch — and the materials a batch brings)
MATERIALS.add(...BUILDING_MATERIALS);
MODELS.add(...BUILDING_MODELS);
// appended (the Depot's bulkhead lights, client/looks/fixtures/bulkhead-model.ts)
MODELS.add(...BULKHEAD_MODELS);
// appended (Heist: what the characters carry besides their items — the guard's torch, client/looks/heist/kit-models.ts)
MODELS.add(...HEIST_KIT_MODELS);
// appended (Strike's bomb and defuse kit, client/looks/strike/models.ts)
MODELS.add(...STRIKE_MODELS);
// appended (the owner's asks: the M1 Garand, client/looks/arsenal/garand-model.ts; then the binoculars, client/looks/equipment/binoculars.ts)
MODELS.add(...GARAND_MODELS).add(...BINOCULAR_MODELS);
// appended (Beacon's lantern on its tripod, and its materials: client/looks/beacon/models.ts)
MATERIALS.add(...BEACON_MATERIALS);
MODELS.add(...BEACON_MODELS);
// appended (Nightfall: the Hollow's claws, client/looks/nightfall/claws.ts)
MATERIALS.add(...NIGHTFALL_MATERIALS);
MODELS.add(...NIGHTFALL_MODELS);
// appended (Capture the Flag's flag — its stands, its pole and its staff — and the stands' paints, client/looks/ctf/models.ts)
MATERIALS.add(...CTF_MATERIALS);
MODELS.add(...CTF_MODELS);
// appended (the flashlight as an item: the lamp on the shoulder strap, client/looks/equipment/flashlight.ts)
MODELS.add(...FLASHLIGHT_MODELS);
// appended (Heist's guards: the duty flashlight, client/looks/equipment/flashlight.ts)
MODELS.add(...DUTY_FLASHLIGHT_MODELS);
// appended (the armours: what is worn on the body, client/looks/armour/ — and their materials)
MATERIALS.add(...ARMOUR_MATERIALS);
MODELS.add(...ARMOUR_MODELS);
// appended (the owner's ask: the high-power torch on the shoulder strap, client/looks/equipment/flashlight.ts)
MODELS.add(...POWER_TORCH_MODELS);
// appended (the owner's ask: the baton and its black chrome, client/looks/melee/baton.ts)
MATERIALS.add(...BATON_MATERIALS);
MODELS.add(...BATON_MODELS);
// appended (the owner's ask: the laser rifle in its beam's colour, a model a colour — client/looks/laser/colours.ts)
MATERIALS.add(...LASER_COLOUR_MATERIALS);
MODELS.add(...LASER_COLOUR_MODELS);
// Autonomous drone airframes (the models keep their existing rows in the drone family).
MATERIALS.add(...ESCORT_MATERIALS);
MODELS.add(HAMMER_MODEL);
// appended (Heist's takedowns: the thief's sap, client/looks/heist/sap.ts)
MODELS.add(...SAP_MODELS);
// appended (Heist: the loot about the depot, client/looks/heist/loot-models.ts)
MODELS.add(...LOOT_MODELS);
MODELS.add(...VEHICLE_TRIM);

let customModels: readonly ModelDef[] = [];
let customMaterials: readonly MaterialDef[] = [];
let customModelIndex = new Map<string, number>();
let customAtlasVersion = 0;

/**
 * Swap the active match-scoped custom model layer (called by `client/looks/custom-models.ts`).
 * Built-in `MODELS.all` and `MATERIALS.all` are never mutated; custom rows follow `MODELS.size`.
 */
export function setCustomModelLayer(models: readonly ModelDef[], materials: readonly MaterialDef[]): number {
  customModels = models;
  customMaterials = materials;
  customModelIndex = new Map(models.map((m, i) => [m.id, i] as const));
  return ++customAtlasVersion;
}

/** Monotonic generation counter bumped whenever match-scoped custom models are registered or cleared. */
export const modelAtlasVersion = (): number => customAtlasVersion;

/** All active models in atlas order (built-in models followed by any active match-scoped custom models). */
export const activeModels = (): readonly ModelDef[] => (customModels.length === 0 ? MODELS.all : [...MODELS.all, ...customModels]);

/** All active materials in atlas order (built-in materials followed by any active match-scoped custom materials). */
export const activeMaterials = (): readonly MaterialDef[] => (customMaterials.length === 0 ? MATERIALS.all : [...MATERIALS.all, ...customMaterials]);

/** The atlas row of model `id` (row 0 is "none"). Built-in models stay at 1..MODELS.size; custom models follow. */
export function modelRow(id: ModelId): number {
  const customIdx = customModelIndex.get(id);
  if (customIdx !== undefined) return MODELS.size + customIdx + 1;
  return MODELS.index(id) + 1;
}

/** The model drawn at atlas row `row`, or undefined for row 0 and rows past the end. */
export function modelAt(row: number): ModelDef | undefined {
  if (row <= 0) return undefined;
  if (row <= MODELS.size) return MODELS.all[row - 1];
  return customModels[row - 1 - MODELS.size];
}

export type { MaterialDef, ModelDef, ModelId, PartDef } from "./model-types";

registerModelAtlasProvider({
  models: activeModels,
  materials: activeMaterials,
  version: modelAtlasVersion,
});
