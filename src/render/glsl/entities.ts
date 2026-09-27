/**
 * Entity shader registry. APPEND-ONLY: a new entity look is a new file
 * exporting its fragment shader (built on ENTITY_PRELUDE) plus ONE line here.
 * The renderer builds a program for every entry; FrameBuilder draws by id.
 */
import { ENTITY_VS } from "./entity-common";
import { DISC_FS } from "./entity-disc";

export const ENTITY_SHADERS = {
  disc: DISC_FS,
} as const;

export type EntityShaderId = keyof typeof ENTITY_SHADERS;

export { ENTITY_VS };
