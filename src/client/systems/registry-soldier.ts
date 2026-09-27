/**
 * soldier track systems (own file: edit freely): the rigged soldiers, the
 * training dummies, dropped weapons, bodies of the fallen and flashlights
 * (systems/soldiers.ts, client/rig/).
 */
import type { SystemFactory } from "../system";
import { soldierSystem } from "./soldiers";

export const SOLDIER_SYSTEMS: readonly SystemFactory[] = [soldierSystem];
