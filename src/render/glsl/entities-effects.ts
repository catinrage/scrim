/**
 * effects track entity shaders (own file):
 *  - grenade: HE, flashbang and smoke grenades in flight, rolling and at rest,
 *    and their soft shadows (entity-grenade.ts).
 *  - pool: a blood pool while it still spreads, drawn as the decal map will
 *    hold it once baked (entity-pool.ts).
 *  - ice (appended: the freeze grenade): a frozen body's shell of ice over it
 *    and the crust round its feet, a chilled one's frost sheen (entity-ice.ts).
 *  - fire (appended: the fire-look track): fire as a volume — a burning pool,
 *    a body on fire, a burning hull, a blast's fireball — its view ray marched
 *    through the flames (entity-fire.ts; client/fire-volume.ts places it).
 */
import { FIRE_FS } from "./entity-fire";
import { GRENADE_FS } from "./entity-grenade";
import { POOL_FS } from "./entity-pool";
import { ICE_FS } from "./entity-ice";

export const EFFECTS_ENTITY_SHADERS = {
  grenade: GRENADE_FS,
  pool: POOL_FS,
  ice: ICE_FS,
  fire: FIRE_FS,
} as const;
