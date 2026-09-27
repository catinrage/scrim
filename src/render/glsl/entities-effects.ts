/**
 * effects track entity shaders (own file):
 *  - grenade: HE, flashbang and smoke grenades in flight, rolling and at rest,
 *    and their soft shadows (entity-grenade.ts).
 */
import { GRENADE_FS } from "./entity-grenade";

export const EFFECTS_ENTITY_SHADERS = {
  grenade: GRENADE_FS,
} as const;
