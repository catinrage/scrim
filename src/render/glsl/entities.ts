/**
 * Entity shader registry. Each track owns its own list file (a new entity
 * look = a new entity-*.ts exporting a fragment shader built on
 * ENTITY_PRELUDE, plus one line in that track's list); this file only merges
 * them and should not need to change. The renderer builds a program for every
 * entry; systems draw by id. Ids must be unique across tracks
 * (tests/registries.test.ts).
 */
import { ENTITY_VS } from "./entity-common";
import { EFFECTS_ENTITY_SHADERS } from "./entities-effects";
import { LOOKS_ENTITY_SHADERS } from "./entities-looks";
import { PORTAL_ENTITY_SHADERS } from "./entities-portal";
import { SOLDIER_ENTITY_SHADERS } from "./entities-soldier";
import { WORLD_ENTITY_SHADERS } from "./entities-world";
import { DRONE_ENTITY_SHADERS } from "./entities-drone";

export const ENTITY_SHADERS = {
  ...WORLD_ENTITY_SHADERS,
  ...SOLDIER_ENTITY_SHADERS,
  ...EFFECTS_ENTITY_SHADERS,
  ...LOOKS_ENTITY_SHADERS,
  ...PORTAL_ENTITY_SHADERS,
  ...DRONE_ENTITY_SHADERS,
} as const;

export type EntityShaderId = keyof typeof ENTITY_SHADERS;

/**
 * Entity looks built only when first drawn, never pre-warmed in the background (render/renderer-programs.ts): the
 * programs with the model atlas's custom parts, which no shipped item is drawn with (client/looks/model-custom.ts).
 */
export const ON_DEMAND_ENTITY_SHADERS: ReadonlySet<string> = new Set<EntityShaderId>(["soldier-custom", "model-custom"]);

export { ENTITY_VS };
