/**
 * Action behaviours (docs/design/foundation.md §3.5): the code an action's
 * `kind` names. Content says what an item does (sim/items/types.ts); this
 * code registry says how each kind of action does it, for any wielder — a
 * soldier's own hands today, a mounted gun's later. Adding a behaviour is a
 * module and one line here; adding an item that uses one is data.
 *
 * Today's eight use hitscan (guns), melee (the knife), throw (grenades) and
 * zoom (the Longshot's scope); P3c brought toggle, consume, deploy and
 * detonate for the items of phases 3–6, P4 the projectile (launchers: no
 * item fires one yet); Phase 4 the beam (the laser rifle); stream comes with
 * the flamethrower.
 */
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { beamBehaviour } from "./beam";
import { callBehaviour } from "./call";
import { raiseBehaviour } from "./raise";
import { consumeBehaviour } from "./consume";
import { deployBehaviour } from "./deploy";
import { detonateBehaviour } from "./detonate";
import { gustBehaviour } from "./gust";
import { hitscanBehaviour } from "./hitscan";
import type { Busy, ItemInstance } from "./inventory";
import { meleeBehaviour } from "./melee";
import { projectileBehaviour } from "./projectile";
import { pulseBehaviour } from "./pulse";
import { restrainBehaviour } from "./restrain";
import { screamBehaviour } from "./scream";
import { streamBehaviour } from "./stream";
import { sustainBehaviour } from "./sustain";
import { throwBehaviour } from "./throw";
import { toggleBehaviour } from "./toggle";
import type { BotPress } from "./trigger";
import type { ActionDef, ActionKind, ItemDef } from "./types";
import type { Wielder } from "./wielder";
import { zoomBehaviour } from "./zoom";
import { buildBehaviour } from "../build/kit";

/** The button an action is on, this tick. */
export interface ButtonState {
  /** Down this tick. */
  readonly held: boolean;
  /** Went down this tick. */
  readonly pressed: boolean;
  /** The hands were still cycling as the tick began: held automatic fire carries the cooldown's remainder. */
  readonly cycling: boolean;
  // appended (foundation P3c)
  /** Which button it is (a BUTTON bit): what a channel started on it needs held (sim/items/channel.ts). */
  readonly bit: number;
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
  /** Bots: hold the button, tap it, or hold it until a charge is full and let go (sim/items/trigger.ts `botPressOf`). */
  botPress(action: A): BotPress;
  // appended (foundation P3c)
  /**
   * A channel this behaviour started on `item` ran its time (sim/items/channel.ts): do what it does — heal, place,
   * switch. `s` is the soldier whose hands it took.
   */
  finish?(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, done?: Readonly<Busy>): void;
}

type BehaviourFor<K extends ActionKind> = ActionBehaviour<Extract<ActionDef, { kind: K }>>;

type Behaviours = { readonly [K in ActionKind]?: BehaviourFor<K> };

/**
 * Every behaviour, by the action kind it runs. Filled on first use, not as this module loads: a behaviour's module
 * may lead back here before it has finished loading (the builder's kit → the buildings → a sentry's gun, which fires
 * through this table: sim/build/sentry-gun.ts).
 */
let registry: Behaviours | null = null;

const behaviours = (): Behaviours =>
  (registry ??= {
    hitscan: hitscanBehaviour,
    melee: meleeBehaviour,
    throw: throwBehaviour,
    zoom: zoomBehaviour,
    // appended (foundation P3c)
    toggle: toggleBehaviour,
    consume: consumeBehaviour,
    deploy: deployBehaviour,
    detonate: detonateBehaviour,
    // appended (foundation P4)
    projectile: projectileBehaviour,
    // appended (Phase 4: the laser rifle)
    beam: beamBehaviour,
    // appended (Phase 4: the flamethrower)
    stream: streamBehaviour,
    // appended (Heist: handcuffs)
    restrain: restrainBehaviour,
    // appended (the elements: a fan's beat)
    gust: gustBehaviour,
    // appended (Buildings: the builder's kit, sim/build/kit.ts)
    build: buildBehaviour,
    // appended (what is called down out of the sky: a meteor's scroll)
    call: callBehaviour,
    // appended (light and shadow: an area held up while its button is held)
    sustain: sustainBehaviour,
    // appended (sound: a bell's wave, a horn's scream)
    pulse: pulseBehaviour,
    scream: screamBehaviour,
    // appended (what is raised: a wand that raises the dead)
    raise: raiseBehaviour,
  });

/** The behaviour that runs `action`. */
export function behaviourOf<A extends ActionDef>(action: A): ActionBehaviour<A> {
  const b = behaviours()[action.kind];
  if (!b) throw new Error(`No behaviour runs a "${action.kind}" action yet`);
  // One entry per kind, each typed for its kind: the lookup by `action.kind` is that entry.
  return b as unknown as ActionBehaviour<A>;
}

/** The behaviour that runs actions of kind `kind` (a channel's `what`), if any. */
export const behaviourOfKind = (kind: string): ActionBehaviour | undefined =>
  (behaviours() as Readonly<Record<string, ActionBehaviour | undefined>>)[kind];

/** Whether a kind of action has a behaviour (the content tests check every item's). */
export const hasBehaviour = (kind: ActionKind): boolean => behaviours()[kind] !== undefined;
