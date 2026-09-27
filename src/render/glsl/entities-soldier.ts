/**
 * soldier track entity shaders (own file):
 *  - soldier:        the rigged soldier, both team looks, the weapon in hand
 *  - soldier-shadow: a body's sun shadow along the sun and its contact shadow
 *  - weapon:         a weapon lying on the floor (DroppedWeapon)
 *  - dummy:          a training dummy
 */
import { DUMMY_FS } from "./entity-dummy";
import { SOLDIER_FS } from "./entity-soldier";
import { SHADOW_FS } from "./entity-soldier-shadow";
import { WEAPON_FS } from "./entity-weapon";

export const SOLDIER_ENTITY_SHADERS = {
  soldier: SOLDIER_FS,
  "soldier-shadow": SHADOW_FS,
  weapon: WEAPON_FS,
  dummy: DUMMY_FS,
} as const;
