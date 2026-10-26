/**
 * UNIT_LOOKS: how base war's units that are not soldiers on foot are drawn, by UNITS id (sim/content/units.ts) — a
 * vehicle's body (a VEHICLE_LOOKS id: wheels, body, livery, shadow) with its gun on a pintle in the bed, or an airframe
 * (a DRONE_LOOKS id) flown at its lift. Drawn by the `unit` renderer (client/renderers/unit.ts). A unit on foot has
 * none: the commander's view draws it as one of Scrim's soldiers (client/commander/bodies.ts). APPEND ONLY.
 */
import { Registry } from "../../sim/registry";
import { MG_NEST_LOOK, type MountLook } from "./emplacements/looks";

export interface UnitLook {
  readonly id: string;
  /**
   * A vehicle: its VEHICLE_LOOKS id; its gun (the emplacements' model, at the soldiers' scale) on a pintle at `pintle`
   * in its frame (m: x forward, y left, z up), turning to the unit's aim.
   */
  readonly vehicle?: {
    readonly look: string;
    readonly gun: MountLook;
    readonly pintle: { readonly x: number; readonly y: number; readonly z: number };
    /**
     * Its gunner (client/renderers/unit-gunner.ts): standing `back` m behind the pintle along the gun, on a floor
     * `floor` m up (the bed's), kept inside `x` (its frame, m: rear, front) and `y` m either side of the middle.
     */
    readonly gunner: { readonly back: number; readonly floor: number; readonly x: readonly [number, number]; readonly y: number };
    /** Its wreck once it is down: how long it lies burnt out (s), then how long it takes to sink into the ground (s). */
    readonly wreck: { readonly lie: number; readonly sink: number };
  };
  /** An airframe: its DRONE_LOOKS id, drawn this much larger than the look's own scale (it reads from the commander's height). */
  readonly drone?: { readonly look: string; readonly scale: number };
}

const DEFS: readonly UnitLook[] = [
  // A technical: the pickup with the nests' M2 on a pintle over its bed.
  {
    id: "pickup-gunner",
    vehicle: {
      look: "pickup",
      gun: { ...MG_NEST_LOOK.mounts[0]!, brass: [] },
      // On the roll bar's pintle behind the cab, at a standing gunner's waist over the bed (its liner's top: 0.985 m).
      pintle: { x: -1.1, y: 0, z: 2.08 },
      gunner: { back: 1.0, floor: 0.985, x: [-2.4, -1.3], y: 0.6 },
      wreck: { lie: 10, sink: 2.5 },
    },
  },
  // A recon drone: Scrim's quadcopter, its rotors spinning, its nav lights lit.
  { id: "recon-drone", drone: { look: "quad", scale: 1.6 } },
];

export const UNIT_LOOKS = new Registry<UnitLook>("unit look").add(...DEFS);
