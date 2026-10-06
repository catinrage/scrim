/**
 * Capture the Flag's bots (BRAINS "ctf": sim/brains.ts — the mode names it for its bots, sim/teams/mode-ctf.ts): the
 * soldier brain (sim/bots.ts) with the flags laid over it (sim/bot-plan.ts).
 */
import type { BotBrain } from "../bot-brain";
import type { BotPlan } from "../bot-plan";
import { investigate } from "../bot-senses";
import type { SimContext } from "../context";
import type { Soldier } from "../state";

export { CTF_BRAIN_ID } from "./bot-types";

/** Capture the Flag's plan over the soldier brain (see the header). */
export const CTF_PLAN: BotPlan = {
  first: () => null,
  errand: () => null,
};

/** A sound has gone into its memory (sim/brains.ts `heard`): it goes to look. */
export function ctfHeard(_ctx: SimContext, _s: Soldier, b: BotBrain): void {
  if (b.mode !== "engage") investigate(b);
}
