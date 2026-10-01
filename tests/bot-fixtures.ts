/**
 * Helpers for tests of what bots know (not a test file itself): a sound or a lost sight put into a bot's memory by
 * hand (sim/bot-memory.ts), and where its memory leads it.
 */
import { hear, leadOf, see, type HeardFact, type HeardKind, type SeenFact } from "../src/sim/bot-memory";
import { investigate } from "../src/sim/bot-senses";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";

/** The bot hears a sound at (x, y) now — exactly there: a test's sound has no blur — and, not fighting, goes to look. */
export function heardAt(sim: Sim, bot: Soldier, x: number, y: number, kind: HeardKind = "noise"): void {
  const b = bot.bot!;
  hear(b.memory, x, y, sim.state.time, kind, 0);
  if (b.mode !== "engage") investigate(b);
}

/** The bot has just lost sight of enemy `id` at (x, y): it searches for it there, as after a fight. */
export function lostAt(sim: Sim, bot: Soldier, id: number, x: number, y: number): void {
  const b = bot.bot!;
  see(b.memory, id, x, y, sim.state.time);
  b.targetId = id;
  b.mode = "search";
  b.lostTimer = 0;
}

/** Where the bot's memory leads it (what it searches): the place it last saw an enemy, or a sound since; null: nowhere. */
export const leadAt = (bot: Soldier): Readonly<SeenFact> | Readonly<HeardFact> | null => leadOf(bot.bot!.memory);
