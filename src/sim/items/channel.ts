import { control } from "../hooks/control";
import { ITEMS } from "../content";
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
 * dropping, dying, or losing the item cancel it — and, when its action says
 * (`ChannelBreaks`, Phase 6), a blow landing (`hurt`: not a status's own
 * pulses). **It holds its doer still, CS's way** (the owner, 2026-10-16): a
 * channel whose action names a `speed` — a held E or Fire, a bandage, a plant,
 * the cuffs — freezes the legs while it runs (`channelLegs`: the move keys
 * are not heard; the aim turns as ever), where it once broke on a run. When
 * its time runs out, the
 * behaviour that started it finishes it (`ActionBehaviour.finish`, called by
 * the hands: sim/items/hands.ts). The `busy` event says when one starts, is
 * done or is cancelled (and why, when it was broken: `reason` "released",
 * "moved", "hurt") — the HUD's channel bar reads `busy.left` / `busy.total`.
 *
 * A held E is a channel too (sim/world/interact.ts: a lock picked, a fuse
 * pulled): on the entity it acts on (`Busy.entity`), with the tool it needs
 * as its item — or none (bare hands).
 */
import { hasButton, type Command } from "../command";
import type { SimContext } from "../context";
import { setScope } from "../loadout";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { itemOf, NO_ITEM, wieldedDef, type Busy, type ItemInstance } from "./inventory";
import type { ChannelBreaks } from "./types";
import { cancelReload } from "./reload";
import { releaseTrigger } from "./trigger";
import { ownHands } from "./wielder";

/**
 * What `stepChannel` found: no channel (or it was cancelled), one still running, or the one that has just run its time
 * (`item`: what it was on; null for a held E that needs no tool).
 */
export type ChannelStep = null | typeof RUNNING | { readonly done: Busy; readonly item: ItemInstance | null };

/** A channel still running this tick. */
export const RUNNING = "running";

/** Why a channel was broken short (the `busy` event's `reason`): its button let go, a run, a blow — or whom it was on got away (cuffs: sim/items/restrain.ts). */
export type ChannelBreak = "released" | "moved" | "hurt" | "slipped";

/**
 * Begin a channel of `time` seconds on item `it` (null: on no item — a held E with bare hands,
 * sim/world/interact.ts), started by an action of kind `what`; `hold` is the button it needs held all along (0:
 * none), and `breaks` what else stops it short (a run, a blow). The reload and the scope stop, and the trigger is
 * let go.
 */
export function startChannel(ctx: SimContext, s: Soldier, what: string, it: ItemInstance | null, time: number, hold: number, breaks?: ChannelBreaks): void {
  if (objectiveChannel(what, it?.def ?? "") && ctx.hooks.objectiveStart.size) {
    const p = control(ctx, "objectiveStart", { soldierId: s.id, entityId: -1, objective: what === "deploy" ? "plant" : "defuse", duration: time });
    if (!p) return;
    time = Math.max(TICK_DT, p.duration);
  }
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  // A burst under way ends, a charge is lost (a worn toggle while a gun is in hand).
  if (s.burstLeft > 0 || s.charge > 0) releaseTrigger(ctx, ownHands(s), wieldedDef(s));
  const item = it?.def ?? "";
  s.busy = { what, ref: it?.uid ?? NO_ITEM, left: time, total: time, item, hold, speed: breaks?.speed ?? 0, hurt: breaks?.hurt ?? false };
  ctx.emit("busy", { soldierId: s.id, what, item, state: "start", time });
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
  // The item it is on is gone (dropped, used up): it stops. A held E with bare hands is on none.
  const it = b.ref === NO_ITEM ? null : (itemOf(s, b.ref) ?? null);
  if (b.ref !== NO_ITEM && !it) {
    cancelChannel(ctx, s);
    return null;
  }
  // Its button let go, or (its action says) the soldier running: it stops short.
  const why: ChannelBreak | null = b.hold !== 0 && !hasButton(cmd.buttons, b.hold) ? "released" : null;
  if (why) {
    cancelChannel(ctx, s, why);
    return null;
  }
  if ((ctx.hooks.objectiveProgress.size || ctx.hooks.objectiveComplete.size) && objectiveChannel(b.what, b.item)) {
    const objective = b.what === "deploy" ? "plant" : "defuse";
    const p = ctx.hooks.objectiveProgress.size ? control(ctx, "objectiveProgress", { soldierId: s.id, entityId: b.entity ?? -1, objective, from: b.total - b.left, to: Math.min(b.total, b.total - b.left + TICK_DT) }) : { to: b.total - b.left + TICK_DT };
    if (!p) return RUNNING;
    const next = ctx.hooks.objectiveProgress.size ? Math.max(0, b.total - Math.min(b.total, p.to)) : b.left - TICK_DT;
    if (next <= 1e-9 && ctx.hooks.objectiveComplete.size && !control(ctx, "objectiveComplete", { soldierId: s.id, entityId: b.entity ?? -1, objective, team: s.team })) return RUNNING;
    b.left = next;
  } else b.left -= TICK_DT;
  if (b.left > 1e-9) return RUNNING;
  s.busy = null;
  ctx.emit("busy", { soldierId: s.id, what: b.what, item: b.item, state: "done", time: b.total });
  return { done: b, item: it };
}

/** Does the channel under way hold `s` still (its action names a speed it once broke above)? */
export const holdsStill = (s: Readonly<Pick<Soldier, "busy">>): boolean => s.busy !== null && s.busy.speed > 0;

/** `cmd` as `s`'s legs hear it: held still by its channel, no move keys (the same command when it is not, or none were down). */
export function channelLegs(s: Readonly<Pick<Soldier, "busy">>, cmd: Command): Command {
  return holdsStill(s) && (cmd.moveX !== 0 || cmd.moveY !== 0) ? { ...cmd, moveX: 0, moveY: 0 } : cmd;
}

/** The channel under way, if any, stops short: nothing happens (`busy` "cancel", with why when it was broken). */
export function cancelChannel(ctx: SimContext, s: Soldier, reason?: ChannelBreak): void {
  const b = s.busy;
  if (!b) return;
  s.busy = null;
  ctx.emit("busy", { soldierId: s.id, what: b.what, item: b.item, state: "cancel", time: b.total, ...(reason ? { reason } : {}) });
}

/**
 * The channel under way is done now, whatever its clock says: what it was for has happened (a site finished by its
 * crew: sim/build/labour.ts). `busy` "done", and nothing else — its behaviour's `finish` is not called.
 */
export function completeChannel(ctx: SimContext, s: Soldier): void {
  const b = s.busy;
  if (!b) return;
  s.busy = null;
  ctx.emit("busy", { soldierId: s.id, what: b.what, item: b.item, state: "done", time: b.total });
}

/** A blow landed on `s` (sim/damage/damage.ts; not a status's own pulse): a channel that a blow breaks stops short. */
export function hurtChannel(ctx: SimContext, s: Soldier): void {
  if (s.busy?.hurt) cancelChannel(ctx, s, "hurt");
}

/** Identify objective channels through the item registry rather than an item id. */
function objectiveChannel(what: string, item: string): boolean {
  if (what === "defuse-bomb") return true;
  if (what !== "deploy") return false;
  const def = ITEMS.find(item);
  return [def?.fire, def?.alt].some(a => a?.kind === "deploy" && a.entity === "bomb");
}
