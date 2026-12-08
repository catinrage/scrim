/**
 * Pure leaf registry for bot brains (`sim/brains.ts` registers all built-in brains here).
 * Kept dependency-free of any concrete brain implementation so `bots.ts`, `bot-senses.ts`, and
 * mode bot brains never form a runtime import cycle (M4.1/M4.5).
 */
import type { BotBrain } from "./bot-brain";
import type { Command } from "./command";
import type { SimContext } from "./context";
import type { Soldier } from "./state";
import { actorOf } from "./teams/actors";
import { brainFor } from "./teams/mode-registry";

/** A bot brain definition. */
export interface BrainDef {
  readonly id: string;
  think(ctx: SimContext, s: Soldier, b: BotBrain): Command;
  heard(ctx: SimContext, s: Soldier, b: BotBrain): void;
}

const REGISTRY: Record<string, BrainDef> = Object.create(null) as Record<string, BrainDef>;
let loader: (() => void) | null = null;
let loaded = false;

/** Register a bot brain definition by id. */
export function registerBrain(brain: BrainDef): void {
  REGISTRY[brain.id] = brain;
}

/** Register the lazy built-in brains loader (called by `sim/brains.ts`). */
export function setBrainsLoader(fn: () => void): void {
  loader = fn;
  loaded = false;
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  loader?.();
}

/** Every registered brain by id. */
export function brains(): Readonly<Record<string, BrainDef>> {
  ensureLoaded();
  return REGISTRY;
}

/** The brain bot `s` thinks with: its mode's for it, else its actor's (throws for a name no brain has). */
export function brainOf(ctx: SimContext, s: Soldier): BrainDef {
  const id = brainFor(ctx, s) ?? actorOf(s).brain;
  const brain = brains()[id];
  if (!brain) throw new Error(`Unknown brain "${id}" (known: ${Object.keys(brains()).join(", ")})`);
  return brain;
}
