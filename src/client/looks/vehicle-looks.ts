/**
 * VEHICLE_LOOKS (docs/tracks/vehicles.md): each vehicle's look, by its VEHICLES id — deep-frozen, append-only
 * (sim/registry.ts). The looks themselves are client/looks/vehicles/looks.ts.
 */
import { Registry } from "../../sim/registry";
import { VEHICLE_LOOK_DEFS, type VehicleLook } from "./vehicles/looks";

export const VEHICLE_LOOKS = new Registry<VehicleLook>("vehicle look").add(...VEHICLE_LOOK_DEFS);

export type { VehicleLook } from "./vehicles/looks";
