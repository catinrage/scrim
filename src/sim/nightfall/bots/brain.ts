/**
 * Nightfall's bots (BRAINS "nightfall": sim/brains.ts): the soldier brain (sim/bots.ts) with each side's plan laid over
 * it (sim/bot-plan.ts). They see, fight, search and patrol as every soldier does — through the commands a player sends,
 * seeing what perception allows, their dice the bots' stream —; on top:
 *
 * - **a survivor** (sim/nightfall/bots/survivor.ts): keeps with its side at a holdout — lit, a wall at its back —,
 *   watching outward with its flashlight on; strikes its flare when the Hollow swarm it; one goes to put the light back
 *   when its holdout goes dark; it does not go looking into the dark after a sound;
 * - **a Hollow** (sim/nightfall/bots/hollow.ts): hunts what it sees and hears and what its side has spotted, closes in
 *   from the dark off its prey's side, steps out of a beam and away from a flare, rushes one who reloads or stands
 *   alone, and now and then cuts the power where its prey holds out in a lamp's light.
 */
import type { BotBrain } from "../../bot-brain";
import type { BotPlan } from "../../bot-plan";
import { investigate } from "../../bot-senses";
import type { SimContext } from "../../context";
import type { Soldier } from "../../state";
import { isHollow } from "../state";
import { HOLLOW_PLAN } from "./hollow";
import { SURVIVOR_PLAN } from "./survivor";

/** The plan bot `s` thinks with: its side's. */
export const nightPlan = (s: Readonly<Soldier>): BotPlan => (isHollow(s) ? HOLLOW_PLAN : SURVIVOR_PLAN);

/**
 * A sound it has just heard: a Hollow goes to look, as any soldier does (unless it fights); a survivor only when it is
 * nobody's to hold a place — its plan keeps it with its side (sim/nightfall/bots/survivor.ts).
 */
export function nightHeard(_ctx: SimContext, s: Soldier, b: BotBrain): void {
  if (b.mode !== "engage" && isHollow(s)) investigate(b);
}
