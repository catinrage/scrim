/**
 * Capture the Flag's entity shaders (own file): what a model cannot be gets its own look here.
 *  - flag-cloth: a flag's cloth on its pole, on a carrier's back or lying — a dyed sheet that billows, its folds
 *    catching the light (entity-flag.ts). The pole and the stand are models (client/looks/ctf/models.ts).
 */
import { FLAG_CLOTH_FS } from "./entity-flag";

export const CTF_ENTITY_SHADERS = {
  "flag-cloth": FLAG_CLOTH_FS,
} as const;
