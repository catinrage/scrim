/**
 * Pure leaf registry for item action behaviours (`sim/items/behaviours.ts` registers all built-in behaviours here).
 * Kept dependency-free of any concrete behaviour implementation to prevent runtime import cycles (M4.1/M4.5).
 */
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import type { Busy, ItemInstance } from "./inventory";
import type { BotPress } from "./trigger";
import type { ActionDef, ActionKind, ItemDef } from "./types";
import type { Wielder } from "./wielder";

/** The button an action is on, this tick. */
export interface ButtonState {
  readonly held: boolean;
  readonly pressed: boolean;
  readonly cycling: boolean;
  readonly bit: number;
}

export interface ActionBehaviour<A extends ActionDef = ActionDef> {
  readonly kind: A["kind"];
  readonly onPress: boolean;
  use(ctx: SimContext, w: Wielder, item: ItemInstance | null, def: ItemDef, action: A, button: ButtonState): boolean;
  botPress(action: A): BotPress;
  finish?(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, done?: Readonly<Busy>): void;
}

const REGISTRY: Record<string, ActionBehaviour> = Object.create(null) as Record<string, ActionBehaviour>;
let loader: (() => void) | null = null;
let loaded = false;

/** Register an action behaviour by action kind. */
export function registerBehaviour<A extends ActionDef>(kind: A["kind"], behaviour: ActionBehaviour<A>): void {
  REGISTRY[kind] = behaviour as unknown as ActionBehaviour;
}

/** Register the lazy built-in item action behaviours loader (called by `sim/items/behaviours.ts`). */
export function setBehavioursLoader(fn: () => void): void {
  loader = fn;
  loaded = false;
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  loader?.();
}

/** The behaviour that runs `action`. */
export function behaviourOf<A extends ActionDef>(action: A): ActionBehaviour<A> {
  ensureLoaded();
  const b = REGISTRY[action.kind];
  if (!b) throw new Error(`No behaviour runs a "${action.kind}" action yet`);
  return b as unknown as ActionBehaviour<A>;
}

/** The behaviour that runs actions of kind `kind` (a channel's `what`), if any. */
export function behaviourOfKind(kind: string): ActionBehaviour | undefined {
  ensureLoaded();
  return REGISTRY[kind];
}

/** Whether a kind of action has a behaviour (the content tests check every item's). */
export function hasBehaviour(kind: ActionKind): boolean {
  ensureLoaded();
  return REGISTRY[kind] !== undefined;
}
