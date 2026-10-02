/**
 * looks entity shaders (foundation F7: the presentation packages P7a–d; own file):
 *  - model: any model of the atlas where it is — a weapon lying or tumbling on the floor, a scenario's display;
 *           later projectiles, racks, emplacements, drones and vehicles (entity-model.ts, P7b). Which of the three
 *           draws a model is client/looks/model-custom.ts `modelShader`.
 */
import { BODY_LIGHT_FS } from "./body-light";
import { MODEL_CUSTOM_FS } from "./entity-model";

export const LOOKS_ENTITY_SHADERS = {
  /** Drawn in passes: its surface (entity-model.ts MODEL_SURFACE_FS, glsl/entities.ts ENTITY_PRE_PASSES), then this. */
  model: BODY_LIGHT_FS,
  /** A model with a custom part (the legacy looks; built only when one is drawn). */
  "model-custom": MODEL_CUSTOM_FS,
  /**
   * A model of more than a page of the atlas (PAGE_PARTS parts): drawn as `model` is — in passes, its surface
   * MODEL_PAGED_SURFACE_FS — by the loop that follows it through its pages; built only when one is drawn.
   */
  "model-paged": BODY_LIGHT_FS,
} as const;
