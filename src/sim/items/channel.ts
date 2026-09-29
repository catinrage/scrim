/**
 * Channelled uses (docs/design/foundation.md §3.5 `busy`): what takes a
 * soldier's hands for a while before it happens — a bandage wrapped
 * (consume), a mine planted (deploy), a suppressor screwed on or a gas mask
 * pulled over the face (toggle). `Soldier.busy` holds the one under way:
 * what started it (the action's kind), the item it is on, seconds left of how
 * many, and the button it needs held (0: none).
 *
 * While it runs the hands do nothing else: no round, no swing, no reload, no
 * scope. Letting go of its button (when it needs one held), switching away,
 * dropping, dying, or losing the item cancel it; when its time runs out, the
 * behaviour that started it finishes it (`ActionBehaviour.finish`, called by
 * the hands: sim/items/hands.ts). The `busy` event says when one starts, is
 * done or is cancelled — the HUD's channel bar reads `busy.left` /
 * `busy.total`.
 */
import { hasButton, type Command } from "../command";
import type { SimContext } from "../context";
import { setScope } from "../loadout";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { heldDef, itemOf, type Busy, type ItemInstance } from "./inventory";
import { cancelReload } from "./reload";
import { releaseTrigger } from "./trigger";
import { ownHands } from "./wielder";

/** What `stepChannel` found: no channel (or it was cancelled), one still running, or the one that has just run its time. */
export type ChannelStep = null | typeof RUNNING | { readonly done: Busy; readonly item: ItemInstance };

/** A channel still running this tick. */
export const RUNNING = "running";

/**
 * Begin a channel of `time` seconds on item `it`, started by an action of
 * kind `what`; `hold` is the button it needs held all along (0: none). The
 * reload and the scope stop, and the trigger is let go.
 */
export function startChannel(ctx: SimContext, s: Soldier, what: string, it: ItemInstance, time: number, hold: number): void {
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  // A burst under way ends, a charge is lost (a worn toggle while a gun is in hand).
  if (s.burstLeft > 0 || s.charge > 0) releaseTrigger(ctx, ownHands(s), heldDef(s));
  s.busy = { what, ref: it.uid, left: time, total: time, item: it.def, hold };
  ctx.emit("busy", { soldierId: s.id, what, item: it.def, state: "start", time });
}

/**
 * One tick of the channel under way, before the hands act. It is cancelled
 * when its item is gone or its button let go (null); else it runs on
 * (RUNNING), or has run its time now (`done`: `busy` "done" is emitted, and
 * the caller has what it does happen — the hands do nothing more this tick).
 */
export function stepChannel(ctx: SimContext, s: Soldier, cmd: Command): ChannelStep {
  const b = s.busy;
  if (!b) return null;
  const it = itemOf(s, b.ref);
  if (!it || (b.hold !== 0 && !hasButton(cmd.buttons, b.hold))) {
    cancelChannel(ctx, s);
    return null;
  }
  b.left -= TICK_DT;
  if (b.left > 1e-9) return RUNNING;
  s.busy = null;
  ctx.emit("busy", { soldierId: s.id, what: b.what, item: b.item, state: "done", time: b.total });
  return { done: b, item: it };
}

/** The channel under way, if any, stops short: nothing happens (`busy` "cancel"). */
export function cancelChannel(ctx: SimContext, s: Soldier): void {
  const b = s.busy;
  if (!b) return;
  s.busy = null;
  ctx.emit("busy", { soldierId: s.id, what: b.what, item: b.item, state: "cancel", time: b.total });
}
