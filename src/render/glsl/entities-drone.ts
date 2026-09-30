/**
 * The drone track's entity shaders (own file): the drone's sun shadow and its lights' glow (entity-drone.ts). Its
 * airframe, its grenades, its pilot's controller and a station's table are models of the atlas (the `model` shader).
 */
import { DRONE_FS } from "./entity-drone";

export const DRONE_ENTITY_SHADERS = {
  drone: DRONE_FS,
} as const;
