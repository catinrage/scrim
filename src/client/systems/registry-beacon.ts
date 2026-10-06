/**
 * Beacon's client systems (sim/beacon/; own list: edit freely): the light's instruments and its callouts
 * (systems/beacon/beacon-system.ts).
 */
import type { SystemFactory } from "../system";
import { beaconSystem } from "./beacon/beacon-system";

export const BEACON_SYSTEMS: readonly SystemFactory[] = [beaconSystem];
