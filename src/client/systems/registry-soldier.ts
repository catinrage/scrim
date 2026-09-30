/**
 * soldier track systems (own file: edit freely): the rigged soldiers, bodies
 * of the fallen and flashlights (systems/soldiers.ts, client/rig/). Training
 * dummies and weapons on the floor are world entities, drawn by their
 * renderers (client/renderers/, the looks list's `entities` system).
 */
import type { SystemFactory } from "../system";
import { shieldsSystem } from "./shields";
import { soldierSystem } from "./soldiers";
import { spawnGuardFxSystem } from "./spawn-guard-fx";

/** The soldiers, then their riot shields (Phase 4: drawn at the rigs' off hands, after their bearers), then the halo of their spawn protection. */
export const SOLDIER_SYSTEMS: readonly SystemFactory[] = [soldierSystem, shieldsSystem, spawnGuardFxSystem];
