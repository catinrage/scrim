/**
 * Action behaviours (docs/design/foundation.md §3.5): the code an action's
 * `kind` names. Content says what an item does (sim/items/types.ts); this
 * code registry says how each kind of action does it, for any wielder — a
 * soldier's own hands today, a mounted gun's later. Adding a behaviour is a
 * module and one line here; adding an item that uses one is data.
 *
 * Today: hitscan (guns), melee (the knife), throw (grenades), zoom (the
 * Longshot's scope), projectile (launchers, P4: no item fires one yet). The
 * other kinds come with their packages (beam, stream, deploy, consume,
 * toggle, detonate P3c and later).
 */
import type { SimContext } from "../context";
import { hitscanBehaviour } from "./hitscan";
import type { ItemInstance } from "./inventory";
import { meleeBehaviour } from "./melee";
import { projectileBehaviour } from "./projectile";
import { throwBehaviour } from "./throw";
import type { ActionDef, ActionKind, ItemDef } from "./types";
import type { Wielder } from "./wielder";
import { zoomBehaviour } from "./zoom";

/** The button an action is on, this tick. */
export interface ButtonState {
  /** Down this tick. */
  readonly held: boolean;
  /** Went down this tick. */
  readonly pressed: boolean;
  /** The hands were still cycling as the tick began: held automatic fire carries the cooldown's remainder. */
  readonly cycling: boolean;
}

export interface ActionBehaviour<A extends ActionDef = ActionDef> {
  readonly kind: A["kind"];
  /** Acts on the button's press (a zoom, toggles, detonate) instead of every tick. */
  readonly onPress: boolean;
  /**
   * One tick with the item in hand (`item`: its instance — a gun with its
   * magazine, a grenade's stack; null: none). True when it fired or swung
   * this tick: spread and recoil skip their recovery.
   */
  use(ctx: SimContext, w: Wielder, item: ItemInstance | null, def: ItemDef, action: A, button: ButtonState): boolean;
  /** Bots: hold the button, or tap it. */
  botPress(action: A): "hold" | "tap";
}

type BehaviourFor<K extends ActionKind> = ActionBehaviour<Extract<ActionDef, { kind: K }>>;

/** Every behaviour, by the action kind it runs. */
const BEHAVIOURS: { readonly [K in ActionKind]?: BehaviourFor<K> } = {
  hitscan: hitscanBehaviour,
  melee: meleeBehaviour,
  throw: throwBehaviour,
  zoom: zoomBehaviour,
  projectile: projectileBehaviour,
};

/** The behaviour that runs `action`. */
export function behaviourOf<A extends ActionDef>(action: A): ActionBehaviour<A> {
  const b = BEHAVIOURS[action.kind];
  if (!b) throw new Error(`No behaviour runs a "${action.kind}" action yet`);
  // One entry per kind, each typed for its kind: the lookup by `action.kind` is that entry.
  return b as unknown as ActionBehaviour<A>;
}

/** Whether a kind of action has a behaviour (the content tests check every item's). */
export const hasBehaviour = (kind: ActionKind): boolean => BEHAVIOURS[kind] !== undefined;
