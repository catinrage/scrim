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
  readonly vehicle?: { readonly look: string; readonly gun: MountLook; readonly pintle: { readonly x: number; readonly y: number; readonly z: number } };
  /** An airframe: its DRONE_LOOKS id, drawn this much larger than the look's own scale (it reads from the commander's height). */
  readonly drone?: { readonly look: string; readonly scale: number };
}

const DEFS: readonly UnitLook[] = [
  // A technical: the pickup with the nests' M2 on a pintle over its bed.
  { id: "pickup-gunner", vehicle: { look: "pickup", gun: { ...MG_NEST_LOOK.mounts[0]!, brass: [] }, pintle: { x: -0.75, y: 0, z: 1.95 } } },
  // A recon drone: Scrim's quadcopter, its rotors spinning, its nav lights lit.
  { id: "recon-drone", drone: { look: "quad", scale: 1.6 } },
];

export const UNIT_LOOKS = new Registry<UnitLook>("unit look").add(...DEFS);
