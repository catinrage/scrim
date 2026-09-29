/**
 * soldier track systems (own file: edit freely): the rigged soldiers, bodies
 * of the fallen and flashlights (systems/soldiers.ts, client/rig/). Training
 * dummies and weapons on the floor are world entities, drawn by their
 * renderers (client/renderers/, the looks list's `entities` system).
 */
import type { SystemFactory } from "../system";
import { soldierSystem } from "./soldiers";

export const SOLDIER_SYSTEMS: readonly SystemFactory[] = [soldierSystem];
