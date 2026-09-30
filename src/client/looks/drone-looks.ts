/**
 * DRONE_LOOKS (docs/tracks/drone.md): how each drone definition (DRONES) is drawn, flies to the eye and sounds, by its
 * id — deep-frozen, append-only (sim/registry.ts). The looks themselves are client/looks/drone/looks.ts.
 */
import { Registry } from "../../sim/registry";
import { DRONE_LOOK_DEFS, type DroneLook } from "./drone/looks";

export const DRONE_LOOKS = new Registry<DroneLook>("drone look").add(...DRONE_LOOK_DEFS);

export type { DroneLook } from "./drone/looks";
