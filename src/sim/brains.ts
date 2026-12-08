/**
 * Built-in bot brains wiring (`sim/brain-registry.ts` holds the pure leaf registry).
 * Importing this module registers all built-in bot brains lazily and re-exports the registry API.
 */
import { BEACON_BRAIN_ID, BEACON_PLAN, beaconHeard } from "./beacon/bot-brain";
import { SOLDIER_BRAIN, soldierThink } from "./bots";
import { BR_BRAIN } from "./br/bots";
import { CTF_BRAIN_ID, CTF_PLAN, ctfHeard } from "./ctf/bot-brain";
import { GUARD_BRAIN_ID, guardHeard, guardThink } from "./guards/brain";
import { nightHeard, nightPlan } from "./nightfall/bots/brain";
import { NIGHTFALL_BRAIN_ID } from "./nightfall/bots/types";
import { STRIKE_BRAIN_ID, STRIKE_PLAN, strikeHeard } from "./strike/bot-brain";
import { HUNTER_BRAIN_ID, hunterThink } from "./summons/brain";
import { registerBrain, setBrainsLoader, type BrainDef } from "./brain-registry";

export { brainOf, brains, registerBrain, setBrainsLoader, type BrainDef } from "./brain-registry";

export const GUARD_BRAIN: BrainDef = { id: GUARD_BRAIN_ID, think: guardThink, heard: guardHeard };
export const STRIKE_BRAIN: BrainDef = { id: STRIKE_BRAIN_ID, think: (ctx, s, b) => soldierThink(ctx, s, b, STRIKE_PLAN), heard: strikeHeard };
export const BEACON_BRAIN: BrainDef = { id: BEACON_BRAIN_ID, think: (ctx, s, b) => soldierThink(ctx, s, b, BEACON_PLAN), heard: beaconHeard };
export const CTF_BRAIN: BrainDef = { id: CTF_BRAIN_ID, think: (ctx, s, b) => soldierThink(ctx, s, b, CTF_PLAN), heard: ctfHeard };
export const HUNTER_BRAIN: BrainDef = { id: HUNTER_BRAIN_ID, think: hunterThink, heard() {} };
export const NIGHTFALL_BRAIN: BrainDef = { id: NIGHTFALL_BRAIN_ID, think: (ctx, s, b) => soldierThink(ctx, s, b, nightPlan(s)), heard: nightHeard };

setBrainsLoader(() => {
  for (const b of [SOLDIER_BRAIN, GUARD_BRAIN, HUNTER_BRAIN, STRIKE_BRAIN, BEACON_BRAIN, NIGHTFALL_BRAIN, CTF_BRAIN, BR_BRAIN]) {
    registerBrain(b);
  }
});
