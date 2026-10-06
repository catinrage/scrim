/**
 * A plan a mode's brain lays over the soldier brain (sim/bots.ts `soldierThink`): Strike's objective (sim/strike/
 * bot-brain.ts). The soldier brain still sees, fights, searches and patrols; the plan says what comes before its
 * fight — something under way that is better finished (the last moment of a defuse) — and what it does out of one
 * instead of patrolling (an errand: carry the bomb to a site, hold a spot, retake). A firm errand comes before a
 * search too (the bomb is carried on, not left to look into a noise); one that is not gives way to it.
 */
import type { Vec2 } from "../core/math";
import type { BotBrain } from "./bot-brain";
import type { BotDifficultyDef } from "./bot-difficulty";
import type { Intent } from "./bots";
import type { SimContext } from "./context";
import type { Soldier } from "./state";

export interface Errand {
  readonly intent: Intent;
  /** It comes before a search (see the header). */
  readonly firm: boolean;
}

export interface BotPlan {
  /** Every tick, before the fight (`target`: the enemy in its sight, or null): what it must finish now, or null. */
  first(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier | null, d: BotDifficultyDef): Intent | null;
  /** Out of a fight: its errand, or null — it patrols or searches as ever. */
  errand(ctx: SimContext, s: Soldier, b: BotBrain, d: BotDifficultyDef): Errand | null;
  // appended (Beacon: a ring pushed into under fire, sim/beacon/bot-brain.ts)
  /**
   * In a fight with `target`: where its feet go instead of where the fight would put them (a unit vector; a push into
   * a ring the enemy holds — it fires as it walks), or null: the fight's own. Absent: always the fight's.
   */
  push?(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier, d: BotDifficultyDef): Vec2 | null;
}

/** An errand that comes before a search, and one that gives way to it. */
export const firm = (intent: Intent): Errand => ({ intent, firm: true });
export const loose = (intent: Intent): Errand => ({ intent, firm: false });
