/**
 * The item looks' registries (docs/design/foundation.md §3.10; P7a): ICONS,
 * ITEM_LOOKS and (Phase 5) PROJECTILE_LOOKS, filled here in one fixed order whatever imports this first,
 * deep-frozen (sim/registry.ts), and the lookups every system uses — by an
 * item's id, as events and the inventory name it. An item without a look (a
 * test's bare item) is shown as nothing of its own: no flash, no sound, no
 * icon, empty hands.
 *
 * APPEND ONLY: a new look at the end of its family's list, a new family at
 * the end of ITEM_LOOKS. Tests may add looks under ids starting with "test-".
 */
import { ITEMS } from "../../sim/content";
import { deepFreeze, Registry } from "../../sim/registry";
import type { WeaponGeometry } from "../rig/holds";
import { ARSENAL_ICONS, ARSENAL_LOOKS, LAUNCHERS_PROJECTILE_LOOKS } from "./arsenal";
import { FIRE_STYLES, type FireStyle } from "./fire-styles";
import { ICON_DEFS, WORLD_ICON } from "./icons";
import { LEGACY_LOOKS } from "./item-looks-legacy";
import { modelAtlasVersion, MODELS } from "./models";
import { PORTAL_ICONS, PORTAL_LOOKS } from "./portal/looks";
import { BLAST_EXTRAS as BLAST_EXTRA_DEFS, BURN_LOOKS as BURN_LOOK_DEFS, DEPLOYABLE_ICONS, DEPLOYABLE_LOOKS, MINE_LOOKS as MINE_LOOK_DEFS, type BlastExtra, type BurnLook, type MineLook } from "./deployables/looks";
import { EMPLACEMENT_ICONS, EMPLACEMENT_ITEM_LOOKS, EMPLACEMENT_PROJECTILE_LOOKS } from "./emplacements/looks";
import { EQUIPMENT_ICONS, EQUIPMENT_LOOKS } from "./equipment/looks";
import { STATUS_ICONS } from "./status-looks";
import { MELEE_ICONS, MELEE_LOOKS } from "./melee/looks";
import { LASER_ICONS, LASER_LOOKS } from "./laser/looks";
import { DRONE_ICONS, DRONE_ITEM_LOOKS } from "./drone/looks";
import { TASER_ICONS, TASER_LOOKS, TASER_PROJECTILE_LOOKS } from "./taser/looks";
import { VEHICLE_ICONS } from "./vehicles/looks";
import { FIRE_GAS_ICONS, FIRE_GAS_LOOKS } from "./fire-gas/looks";
import { CRYO_ICONS, CRYO_LOOKS } from "./cryo/looks";
import { HEIST_ICONS, HEIST_LOOKS } from "./heist/looks";
import { NOISE_ICONS, NOISE_LOOKS } from "./noise/looks";
import { ARCANA_ICONS, ARCANA_ITEM_LOOKS, ARCANA_PROJECTILE_LOOKS } from "./arcana";
import { BUILDING_ICONS, BUILDING_ITEM_LOOKS, BUILDING_PROJECTILE_LOOKS } from "./buildings";
import { STRIKE_BLAST_EXTRAS, STRIKE_ICONS, STRIKE_LOOKS } from "./strike/looks";
import { CTF_ICONS } from "./ctf/looks";
import { BINOCULARS_ICON, BINOCULARS_LOOK } from "./equipment/binoculars";
import { DUTY_FLASHLIGHT_LOOK, FLASHLIGHT_ICON, FLASHLIGHT_LOOK, POWER_TORCH_ICON, POWER_TORCH_LOOK } from "./equipment/flashlight";
import { BATON_ICON, BATON_LOOK } from "./melee/baton";
import { SAP_ICON, SAP_LOOK } from "./heist/sap";
import { HAMMER_ICON, HAMMER_LOOK } from "./melee/hammer";
import { GARAND_ICON, GARAND_LOOK } from "./arsenal/garand";
import { NIGHTFALL_ICONS, NIGHTFALL_ITEM_LOOKS } from "./nightfall/claws";
import { ARMOUR_BLAST_EXTRAS, ARMOUR_ICONS, ARMOUR_LOOKS } from "./armour/looks";
import { NIGHTFALL_STATUS_ICONS } from "./nightfall/sides";
import type { IconDef, IconId, ItemLook, ModelId, ProjectileLook } from "./types";

export const ICONS = new Registry<IconDef>("icon").add(...ICON_DEFS).add(...ARSENAL_ICONS);
export const ITEM_LOOKS = new Registry<ItemLook>("item look").add(...LEGACY_LOOKS).add(...ARSENAL_LOOKS);
// appended (the portal gun: client/looks/portal/)
ICONS.add(...PORTAL_ICONS);
ITEM_LOOKS.add(...PORTAL_LOOKS);
// appended (Phase 5: the launchers)
/** What flies, by its projectile definition's id: a rocket, a 40 mm round (grenades are their items' looks). */
export const PROJECTILE_LOOKS = new Registry<ProjectileLook>("projectile look").add(...LAUNCHERS_PROJECTILE_LOOKS);

/** The look of what flies as projectile definition `def` (undefined: none — a grenade is its item's look, a test round none). */
export const projectileLookOf = (def: string | null | undefined): ProjectileLook | undefined => (def ? PROJECTILE_LOOKS.find(def) : undefined);
// appended (the emplacements: client/looks/emplacements/)
ICONS.add(...EMPLACEMENT_ICONS);
ITEM_LOOKS.add(...EMPLACEMENT_ITEM_LOOKS);
PROJECTILE_LOOKS.add(...EMPLACEMENT_PROJECTILE_LOOKS);
// appended (Phase 6: equipment, client/looks/equipment/; the statuses' icons, client/looks/status-looks.ts)
ICONS.add(...EQUIPMENT_ICONS).add(...STATUS_ICONS);
ITEM_LOOKS.add(...EQUIPMENT_LOOKS);
// appended (Phase 4 melee: client/looks/melee/)
ICONS.add(...MELEE_ICONS);
ITEM_LOOKS.add(...MELEE_LOOKS);
// appended (Phase 5: the deployables, client/looks/deployables/)
ICONS.add(...DEPLOYABLE_ICONS);
ITEM_LOOKS.add(...DEPLOYABLE_LOOKS);
/** How each mine looks where it lies (client/renderers/mine.ts), by its definition. */
export const MINE_LOOKS = new Registry<MineLook>("mine look").add(...MINE_LOOK_DEFS);
/** How something burning looks (a flare in the air: client/systems/flares.ts), by its area. */
export const BURN_LOOKS = new Registry<BurnLook>("burn look").add(...BURN_LOOK_DEFS);
/** What a deployable's blast adds to the stock one (client/systems/deployables-blasts.ts), by its item. */
export const BLAST_EXTRAS = new Registry<BlastExtra>("blast extra").add(...BLAST_EXTRA_DEFS);
// appended (Phase 4: the laser rifle, client/looks/laser/)
ICONS.add(...LASER_ICONS);
ITEM_LOOKS.add(...LASER_LOOKS);
// appended (Phase 7: the drone, client/looks/drone/)
ICONS.add(...DRONE_ICONS);
ITEM_LOOKS.add(...DRONE_ITEM_LOOKS);
// appended (Phase 8: the vehicles' icons, by their VEHICLES ids: client/looks/vehicles/looks.ts)
ICONS.add(...VEHICLE_ICONS);
// appended (Phases 4–5: fire and gas, client/looks/fire-gas/)
ICONS.add(...FIRE_GAS_ICONS);
ITEM_LOOKS.add(...FIRE_GAS_LOOKS);
// appended (Phase 4: the taser, client/looks/taser/): the taser, its probes in flight
ICONS.add(...TASER_ICONS);
ITEM_LOOKS.add(...TASER_LOOKS);
PROJECTILE_LOOKS.add(...TASER_PROJECTILE_LOOKS);
// appended (Phase 5: the freeze grenade, client/looks/cryo/)
ICONS.add(...CRYO_ICONS);
ITEM_LOOKS.add(...CRYO_LOOKS);
// appended (Heist: the thief's and the guard's tools, client/looks/heist/)
ICONS.add(...HEIST_ICONS);
ITEM_LOOKS.add(...HEIST_LOOKS);
// appended (Heist's world pieces: the noise maker, client/looks/noise/)
ICONS.add(...NOISE_ICONS);
ITEM_LOOKS.add(...NOISE_LOOKS);
// appended (Arcana: client/looks/arcana/, batch by batch)
ICONS.add(...ARCANA_ICONS);
ITEM_LOOKS.add(...ARCANA_ITEM_LOOKS);
PROJECTILE_LOOKS.add(...ARCANA_PROJECTILE_LOOKS);
// appended (Buildings: client/looks/buildings/, batch by batch): the kit's look, and the icons of what it builds
ICONS.add(...BUILDING_ICONS);
ITEM_LOOKS.add(...BUILDING_ITEM_LOOKS);
PROJECTILE_LOOKS.add(...BUILDING_PROJECTILE_LOOKS);
// appended (Strike's bomb: client/looks/strike/): the defenders' defuse kit and the icons of it and of the bomb
ICONS.add(...STRIKE_ICONS);
ITEM_LOOKS.add(...STRIKE_LOOKS);
// appended (Capture the Flag: the carrier's status chip, client/looks/ctf/looks.ts)
ICONS.add(...CTF_ICONS);
// (and what its blast adds to the stock one: a column of smoke and dust, as a satchel's and an AT mine's)
BLAST_EXTRAS.add(...STRIKE_BLAST_EXTRAS);
// appended (the owner's asks: the M1 Garand, client/looks/arsenal/garand.ts; then the binoculars, client/looks/equipment/binoculars.ts)
ICONS.add(GARAND_ICON, BINOCULARS_ICON);
ITEM_LOOKS.add(GARAND_LOOK, BINOCULARS_LOOK);
// appended (Nightfall: the Hollow's claws and their statuses, client/looks/nightfall/)
ICONS.add(...NIGHTFALL_ICONS).add(...NIGHTFALL_STATUS_ICONS);
ITEM_LOOKS.add(...NIGHTFALL_ITEM_LOOKS);
// appended (the flashlight as an item: the lamp on the shoulder strap, client/looks/equipment/flashlight.ts)
ICONS.add(FLASHLIGHT_ICON);
ITEM_LOOKS.add(FLASHLIGHT_LOOK);
// appended (Heist's guards: the duty flashlight)
ITEM_LOOKS.add(DUTY_FLASHLIGHT_LOOK);
// appended (body armour: client/looks/armour/ — each piece's look, how a body wears it, a blast vest's blast)
ICONS.add(...ARMOUR_ICONS);
ITEM_LOOKS.add(...ARMOUR_LOOKS);
BLAST_EXTRAS.add(...ARMOUR_BLAST_EXTRAS);
// appended (the owner's ask: the high-power torch, client/looks/equipment/flashlight.ts)
ICONS.add(POWER_TORCH_ICON);
ITEM_LOOKS.add(POWER_TORCH_LOOK);
// appended (the owner's ask: the baton, client/looks/melee/baton.ts)
ICONS.add(BATON_ICON);
ITEM_LOOKS.add(BATON_LOOK);
ICONS.add(HAMMER_ICON);
ITEM_LOOKS.add(HAMMER_LOOK);
// appended (Heist's takedowns: the thief's sap, client/looks/heist/sap.ts)
ICONS.add(SAP_ICON);
ITEM_LOOKS.add(SAP_LOOK);

/** Looks made for an item in a mode (its look with what the mode changes), by `item#mode`: derived, made once. */
const IN_MODE = new Map<string, ItemLook>();
/** Synthetic looks built when an item's `look` points directly to a custom 3D model id in `MODELS`. */
const CUSTOM_MODEL_LOOKS = new Map<string, ItemLook>();
let customLooksVersion = -1;

/** Clear cached per-mode derived looks for an item (used when a package item is unloaded on match end). */
export function clearItemLookCache(itemId: string): void {
  const prefix = `${itemId}#`;
  for (const key of [...IN_MODE.keys()]) {
    if (key.startsWith(prefix)) IN_MODE.delete(key);
  }
  CUSTOM_MODEL_LOOKS.delete(itemId);
}

/**
 * The look of item `item` (undefined: none, or no item) — in mode `mode` (`ItemDef.modes`' index, as a shot or an
 * item instance says) its look with what that mode changes (`ItemLook.modes`), made once.
 */
export function lookOf(item: string | null | undefined, mode?: number): ItemLook | undefined {
  const v = modelAtlasVersion();
  if (customLooksVersion !== v) {
    CUSTOM_MODEL_LOOKS.clear();
    customLooksVersion = v;
  }
  let look: ItemLook | undefined;
  if (item) {
    look = ITEM_LOOKS.find(item);
    if (!look) {
      const def = ITEMS.find(item);
      const lookRef = def?.look ?? "";
      look = ITEM_LOOKS.find(lookRef);
      if (!look && lookRef && MODELS.has(lookRef)) {
        let synthetic = CUSTOM_MODEL_LOOKS.get(item);
        if (!synthetic) {
          const fallbackId = def?.fire?.kind === "melee" ? "knife" : FALLBACK_ITEM;
          const base = ITEM_LOOKS.find(fallbackId);
          if (base) {
            synthetic = deepFreeze({ ...base, id: item, model: lookRef });
            CUSTOM_MODEL_LOOKS.set(item, synthetic);
          }
        }
        look = synthetic;
      }
    }
  }
  if (!look?.modes || mode === undefined) return look;
  const key = `${look.id}#${mode}`;
  let made = IN_MODE.get(key);
  if (!made) {
    const id = ITEMS.find(look.id)?.modes?.[mode]?.id;
    const m = id === undefined ? undefined : look.modes.find((x) => x.mode === id);
    made = m
      ? deepFreeze({
          ...look,
          model: m.model ?? look.model,
          fire: m.fire ?? look.fire,
          gun: m.gun ?? look.gun,
          sound: m.shot ? { ...look.sound, shot: m.shot } : look.sound,
          icon: m.icon ?? look.icon,
          ...(m.beam ? { beam: m.beam } : {}),
        })
      : look;
    IN_MODE.set(key, made);
  }
  return made;
}

/** The style of an item's Fire (undefined: it has no look). */
export const fireStyleOf = (item: string | null | undefined): FireStyle | undefined => {
  const look = lookOf(item);
  return look ? FIRE_STYLES[look.fire] : undefined;
};

/** Do its rounds fly as pellets (a shotgun's)? */
export const firesPellets = (item: string | null | undefined): boolean => fireStyleOf(item)?.pellets ?? false;

/** Its blows come as a stream, every pulse (a chainsaw's): shown and heard as one, not blow by blow. */
export const strikesOnAndOn = (item: string | null | undefined): boolean => fireStyleOf(item)?.continuous ?? false;

/** What its blows sound like on bodies and walls (none: a blast's own boom, the world, an item with no look). */
export const strikeOf = (item: string | null | undefined): FireStyle["strike"] => fireStyleOf(item)?.strike ?? "none";

/** The icon of what dealt a blow or is in hand: its look's, or the world's for anything without one ("world" itself). */
export function iconOf(source: string): IconId {
  const icon = lookOf(source)?.icon;
  if (icon !== undefined && ICONS.find(icon)) return icon;
  // Not an item: a definition with an icon of its own id (a vehicle that ran someone over, or went up), else the world.
  return ICONS.find(source) ? source : WORLD_ICON;
}

/** A model's anchors (MODELS, the model atlas's: P7b): the rig's grips and the effects' muzzle, port and magazine well (undefined: an unknown model, or one without them). */
export const anchorsOf = (model: ModelId): WeaponGeometry | undefined => MODELS.find(model)?.anchors;

/** The anchors of the model item `item` is drawn with — in mode `mode`, if given (undefined: no look, or its model has none). */
export function itemAnchors(item: string | null | undefined, mode?: number): WeaponGeometry | undefined {
  const look = lookOf(item, mode);
  return look ? anchorsOf(look.model) : undefined;
}

/**
 * The item whose anchors stand in for a soldier's hands when nothing with a
 * look is in them (where its flashlight shines from, a muzzle asked of empty
 * hands): the Carbine's, as ever.
 */
export const FALLBACK_ITEM = "carbine";

/** What a smoke cloud's canister is drawn as when nothing said what was thrown (a cloud a test or a scenario put down): the smoke grenade. */
export const CLOUD_CANISTER = "smoke";

export { FIRE_STYLES, type FireStyle } from "./fire-styles";
export { casingDelay, casingLandDelay, cycleScale, cycleSoundDelay, CYCLE_REFERENCE } from "./cycle";
export { FLASH_ASSIST_ICON, WORLD_ICON } from "./icons";
export type * from "./types";
export type * from "./manner-types";
export type { BlastExtra, BurnLook, MineLook } from "./deployables/looks";
