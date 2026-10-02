/**
 * soldier track entity shaders (own file):
 *  - soldier:        the rigged soldier, both team looks, the weapon in hand
 *  - soldier-shadow: a body's sun shadow along the sun and its contact shadow
 *  - dummy:          a training dummy
 *  - light-shadow:   a body's shadow thrown away from a light close by (light and shadow: entity-light-shadow.ts)
 * A weapon on the floor is a `model` (entities-looks.ts, P7b).
 */
import { DUMMY_FS } from "./entity-dummy";
import { LIGHT_SHADOW_FS } from "./entity-light-shadow";
import { SOLDIER_FS } from "./entity-soldier";
import { SHADOW_FS } from "./entity-soldier-shadow";

export const SOLDIER_ENTITY_SHADERS = {
  soldier: SOLDIER_FS,
  /**
   * A soldier holding a model with a custom part (the legacy looks; built only when one is drawn): the same lighting
   * pass after its own passes (glsl/entities.ts ENTITY_PRE_PASSES; whole on the other backends: UNIFIED_ENTITY_SHADERS).
   */
  "soldier-custom": SOLDIER_FS,
  "soldier-shadow": SHADOW_FS,
  dummy: DUMMY_FS,
  // appended (light and shadow)
  "light-shadow": LIGHT_SHADOW_FS,
} as const;
