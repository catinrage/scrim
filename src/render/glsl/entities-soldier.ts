/**
 * soldier track entity shaders (own file):
 *  - soldier:        the rigged soldier, both team looks, the weapon in hand
 *  - soldier-shadow: a body's sun shadow along the sun and its contact shadow
 *  - dummy:          a training dummy
 * A weapon on the floor is a `model` (entities-looks.ts, P7b).
 */
import { DUMMY_FS } from "./entity-dummy";
import { SOLDIER_CUSTOM_FS, SOLDIER_FS } from "./entity-soldier";
import { SHADOW_FS } from "./entity-soldier-shadow";

export const SOLDIER_ENTITY_SHADERS = {
  soldier: SOLDIER_FS,
  /** A soldier holding a model with a custom part (the legacy looks; built only when one is drawn). */
  "soldier-custom": SOLDIER_CUSTOM_FS,
  "soldier-shadow": SHADOW_FS,
  dummy: DUMMY_FS,
} as const;
