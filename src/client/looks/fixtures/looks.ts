/**
 * The looks of a building's fixtures (the client's half of sim/doors/ and sim/lamps/): how each door definition
 * (DOORS) and each switch definition (SWITCHES) is drawn and sounds, by its id. A new door or switch is a definition,
 * a look here and its models — no code names one.
 *
 * APPEND ONLY.
 */
import type { ModelId } from "../model-types";

/** How a door is drawn (client/renderers/door.ts) and sounds (audio/cues.ts). */
export interface DoorLook {
  /** Its definition's id (DOORS). */
  readonly id: string;
  /** Its leaf, hinged on its model's z axis, and one side of its frame (client/looks/fixtures/door-models.ts). */
  readonly leaf: ModelId;
  readonly frame: ModelId;
  /** What it shows from straight above while it is shut: the head of its frame over its tile, the leaf's line across it. */
  readonly top: ModelId;
  /** What it sounds like: a timber leaf on a latch, or a steel one on a bolt (audio/synth-fixtures.ts). */
  readonly sound: "wood" | "steel";
}

/** How a switch is drawn (client/renderers/switch.ts) and sounds. */
export interface SwitchLook {
  /** Its definition's id (SWITCHES). */
  readonly id: string;
  /** Its box with its lamps on, and with them off. */
  readonly on: ModelId;
  readonly off: ModelId;
  /** How much larger than life it is drawn. */
  readonly scale: number;
  /** What it sounds like thrown: a light switch's click, a breaker's clack. */
  readonly sound: "click" | "breaker";
}

export const DOOR_LOOK_DEFS: readonly DoorLook[] = [
  { id: "wooden-door", leaf: "door-wood-leaf", frame: "door-wood-frame", top: "door-wood-top", sound: "wood" },
  { id: "steel-door", leaf: "door-steel-leaf", frame: "door-steel-frame", top: "door-steel-top", sound: "steel" },
];

export const SWITCH_LOOK_DEFS: readonly SwitchLook[] = [
  { id: "light-switch", on: "light-switch-on", off: "light-switch-off", scale: 1.3, sound: "click" },
  { id: "fuse-box", on: "fuse-box-on", off: "fuse-box-off", scale: 1.1, sound: "breaker" },
];
