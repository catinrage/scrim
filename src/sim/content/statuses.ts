/**
 * Status effects (docs/design/foundation.md §3.4, F2): lasting effects as
 * data, ticked in the status phase (sim/damage/status.ts). APPEND-ONLY: a new
 * status goes at the end.
 */
import type { StatusDef } from "../damage/types";

export const STATUS_DEFS: readonly StatusDef[] = [
  // A flashbang's whiteout: a pop doses it (sim/blast.ts); it holds hold × amount s, then fades at `decay` a second.
  // The bots' sight, aim and turn read its amount (sim/bot-blind.ts: not mods, the rules are not linear).
  { id: "blinded", stack: "max", maxAmount: 1, hold: 1.8, decay: 0.45, keepOnDeath: true, cleansedBy: [], blockedBy: [] },
];
