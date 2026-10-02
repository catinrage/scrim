/**
 * What the sentries share (batch 2, sim/content/buildings/sentries.ts and the files beside it): their armour and
 * their wreck. Definitions only.
 */
import type { ResistanceProfile } from "../../damage/types";

export const DEG = Math.PI / 180;

/**
 * What a gun on a tripod takes: thinner than a mast's steel — a rifle round takes a third of itself off it, a
 * blast wrecks it; gas, blood, a current and the cold do nothing.
 */
export const TURRET: ResistanceProfile = {
  id: "turret",
  scale: { bullet: 0.34, pellet: 0.3, explosive: 1.5, fire: 0.3, melee: 0.5, blade: 0.4, laser: 0.6, gas: 0, bleed: 0, shock: 0, cold: 0 },
};

/** A sentry's wreck: it lies a while, and burns briefly (its rounds cook off in the look, not in the sim). */
export const WRECK = { life: 75, burn: 7 } as const;
