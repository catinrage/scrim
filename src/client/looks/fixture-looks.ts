/**
 * DOOR_LOOKS and SWITCH_LOOKS: how each door definition (DOORS) and each switch definition (SWITCHES) is drawn and
 * sounds, by its id — deep-frozen, append-only (sim/registry.ts). The looks themselves are
 * client/looks/fixtures/looks.ts.
 */
import { Registry } from "../../sim/registry";
import { DOOR_LOOK_DEFS, SWITCH_LOOK_DEFS, type DoorLook, type SwitchLook } from "./fixtures/looks";

export const DOOR_LOOKS = new Registry<DoorLook>("door look").add(...DOOR_LOOK_DEFS);
export const SWITCH_LOOKS = new Registry<SwitchLook>("switch look").add(...SWITCH_LOOK_DEFS);

export type { DoorLook, SwitchLook } from "./fixtures/looks";
