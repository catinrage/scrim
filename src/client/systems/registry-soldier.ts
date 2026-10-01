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
import { wornKitSystem } from "./worn-kit";

/**
 * The soldiers, then their riot shields (Phase 4: drawn at the rigs' off hands, after their bearers), then the halo of
 * their spawn protection, then what they wear at the belt and carry in the off hand (Heist: systems/worn-kit.ts).
 */
export const SOLDIER_SYSTEMS: readonly SystemFactory[] = [soldierSystem, shieldsSystem, spawnGuardFxSystem, wornKitSystem];
