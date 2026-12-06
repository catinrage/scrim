/**
 * The brains (docs/plan §5.11 "Brains registry"; BRAINS): how a bot thinks, by name. A code registry, like the modes'
 * and the entity kinds': behaviour looked up by the id data names, never by who the bot is.
 *
 * - **Which brain** a bot has (`brainOf`): the one its mode names for it (`GameModeDef.brain`: a heist's guards are
 *   "guard"), else its actor's (`ActorDef.brain`: "soldier" for every body today).
 * - **What a brain is** (`BrainDef`): `think` — its command for this tick, from the state as the last tick left it,
 *   inside the bots' one look (sim/bots.ts `botCommands`) —, and `heard` — what it does the moment a sound has gone
 *   into its memory (sim/bot-senses.ts `heardBy`; the memory itself, sim/bot-memory.ts, is every brain's).
 *
 * "soldier" is the bots as they always were (sim/bots.ts: patrol, engage, search, blind). "guard" is Heist's
 * (sim/guards/brain.ts: patrol a route, notice, look into things, raise the alarm, arrest). "hunter" is a summon's
 * (sim/summons/brain.ts: straight for the nearest enemy, and strike). "strike" is Strike's (sim/strike/bot-brain.ts:
 * the soldier's, playing the bomb). "beacon" is Beacon's (sim/beacon/bot-brain.ts: the soldier's, playing the light).
 * "ctf" is Capture the Flag's (sim/ctf/bot-brain.ts: the soldier's, playing the flags).
 */
import type { BotBrain } from "./bot-brain";
import { SOLDIER_BRAIN } from "./bots";
import type { Command } from "./command";
import type { SimContext } from "./context";
import { GUARD_BRAIN_ID, guardHeard, guardThink } from "./guards/brain";
import type { Soldier } from "./state";
import { HUNTER_BRAIN_ID, hunterThink } from "./summons/brain";
import { STRIKE_BRAIN_ID, STRIKE_PLAN, strikeHeard } from "./strike/bot-brain";
import { BEACON_BRAIN_ID, BEACON_PLAN, beaconHeard } from "./beacon/bot-brain";
import { CTF_BRAIN_ID, CTF_PLAN, ctfHeard } from "./ctf/bot-brain";
import { soldierThink } from "./bots";
import { nightHeard, nightPlan } from "./nightfall/bots/brain";
import { NIGHTFALL_BRAIN_ID } from "./nightfall/bots/types";
import { BR_BRAIN } from "./br/bots";
import { actorOf } from "./teams/actors";
import { brainFor } from "./teams/modes";

/** A brain (see the header). */
export interface BrainDef {
  /** What data names it by: "soldier", "guard". */
  readonly id: string;
  /** Bot `s`'s command for this tick (its mind: `b`). */
  think(ctx: SimContext, s: Soldier, b: BotBrain): Command;
  /** A sound has just gone into its memory (`lastHeard`): what it does about it at once. */
  heard(ctx: SimContext, s: Soldier, b: BotBrain): void;
}

/** The guard brain (sim/guards/brain.ts). */
export const GUARD_BRAIN: BrainDef = { id: GUARD_BRAIN_ID, think: guardThink, heard: guardHeard };

/** The strike brain (sim/strike/bot-brain.ts): the soldier's, with the bomb laid over it. */
export const STRIKE_BRAIN: BrainDef = { id: STRIKE_BRAIN_ID, think: (ctx, s, b) => soldierThink(ctx, s, b, STRIKE_PLAN), heard: strikeHeard };

/** The beacon brain (sim/beacon/bot-brain.ts): the soldier's, with the light laid over it. */
export const BEACON_BRAIN: BrainDef = { id: BEACON_BRAIN_ID, think: (ctx, s, b) => soldierThink(ctx, s, b, BEACON_PLAN), heard: beaconHeard };
/** The ctf brain (sim/ctf/bot-brain.ts): the soldier's, with the flags laid over it. */
export const CTF_BRAIN: BrainDef = { id: CTF_BRAIN_ID, think: (ctx, s, b) => soldierThink(ctx, s, b, CTF_PLAN), heard: ctfHeard };

/** The hunter brain (sim/summons/brain.ts): a sound means nothing to it. */
export const HUNTER_BRAIN: BrainDef = { id: HUNTER_BRAIN_ID, think: hunterThink, heard() {} };

/** The night's brain (sim/nightfall/bots/brain.ts): the soldier's, with each side's plan laid over it. */
export const NIGHTFALL_BRAIN: BrainDef = { id: NIGHTFALL_BRAIN_ID, think: (ctx, s, b) => soldierThink(ctx, s, b, nightPlan(s)), heard: nightHeard };

/** Every brain by id (filled on first use: the brains' modules lead back here through the bots'). */
let registry: Record<string, BrainDef> | null = null;

export function brains(): Readonly<Record<string, BrainDef>> {
  registry ??= { [SOLDIER_BRAIN.id]: SOLDIER_BRAIN, [GUARD_BRAIN.id]: GUARD_BRAIN, [HUNTER_BRAIN.id]: HUNTER_BRAIN, [STRIKE_BRAIN.id]: STRIKE_BRAIN, [BEACON_BRAIN.id]: BEACON_BRAIN, [NIGHTFALL_BRAIN.id]: NIGHTFALL_BRAIN, [CTF_BRAIN.id]: CTF_BRAIN, [BR_BRAIN.id]: BR_BRAIN };
  return registry;
}

/** The brain bot `s` thinks with: its mode's for it, else its actor's (throws for a name no brain has). */
export function brainOf(ctx: SimContext, s: Soldier): BrainDef {
  const id = brainFor(ctx, s) ?? actorOf(s).brain;
  const brain = brains()[id];
  if (!brain) throw new Error(`Unknown brain "${id}" (known: ${Object.keys(brains()).join(", ")})`);
  return brain;
}
