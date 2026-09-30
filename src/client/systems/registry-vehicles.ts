/**
 * The vehicles track's client systems (own list: edit freely): the camera in a vehicle (vehicle-view.ts), their dust,
 * tracks, exhaust, smoke, fire, sparks and explosions (vehicle-fx.ts).
 */
import type { SystemFactory } from "../system";
import { vehicleFxSystem } from "./vehicle-fx";
import { vehicleViewSystem } from "./vehicle-view";

export const VEHICLE_SYSTEMS: readonly SystemFactory[] = [vehicleViewSystem, vehicleFxSystem];
