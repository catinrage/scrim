/**
 * The vehicles track's entity renderers (own list: edit freely): vehicles (renderers/vehicle.ts) and the wrecks they
 * leave (renderers/wreck.ts).
 */
import type { RendererFactory } from "./types";
import { vehicleRenderer } from "./vehicle";
import { wreckRenderer } from "./wreck";

export const VEHICLE_RENDERERS: readonly RendererFactory[] = [vehicleRenderer, wreckRenderer];
