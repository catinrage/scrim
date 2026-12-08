/**
 * E (foundation §3.3 "Interactions"): what a soldier's Use acts on — the
 * nearest entity whose kind has an InteractDef, within that kind's reach of
 * the soldier's centre, that it `can` use now, with a clear line along the
 * floor to it (`tilesClear`: nothing solid in between, not through the corner
 * where two blocks touch, however close; to where the hand reaches for it:
 * its centre, or the point its kind gives — a door's near edge). Ties go to
 * the one made last (today's rule for weapons). Then the kind's `use`.
 *
 * A held E (Heist's world pieces): when the kind says E must be held for it
 * now (`InteractDef.channel`: a locked door and a lockpick, a fuse box), the
 * press starts a channel instead (sim/items/channel.ts: the progress dial) —
 * E held all along, the soldier standing still, the thing still in reach and
 * still asking for the same; let go, walked off, hurt or dead, it stops short.
 * When it has run its time the kind's `done` happens.
 */
import * as smath from "../../core/smath";
import { BUTTON } from "../command";
import { isPrediction, type SimContext, type SimRead, type SimWhole } from "../context";
import { cancelChannel, startChannel } from "../items/channel";
import { itemOf, NO_ITEM, type Busy } from "../items/inventory";
import { tilesClear } from "../los";
import type { Soldier } from "../state";
import { LAYER, type Entity, type HoldDef, type InteractDef } from "./entity";
import { entityKinds, kindOf } from "./kind-registry";
import type { KnownEntity, KnownSoldier, OwnSoldier } from "../known";
import { askInteract } from "../hooks/items";

/** A held E stops short when the soldier moves faster than this (m/s: it stands, or shuffles), or is hurt. */
export const HOLD = { speed: 0.9, hurt: true } as const;

const near: number[] = [];
const hand = { x: 0, y: 0 };

/** The longest reach of any kind's E (m): a handful of kinds, so asked afresh each time (a test may add one). */
function reachOfAll(): number {
  let farthest = 0;
  const kinds = entityKinds();
  for (const id in kinds) farthest = Math.max(farthest, kinds[id]!.interact?.reach ?? 0);
  return farthest;
}

/** Is the floor clear from `s` to where its hand reaches for `e` (its centre, or the point its kind gives)? */
function handReaches(ctx: SimRead, s: Readonly<KnownSoldier>, e: KnownEntity, it: InteractDef<Entity, KnownEntity>): boolean {
  if (!it.at) return tilesClear(ctx.map, s.x, s.y, e.x, e.y);
  it.at(s, e, hand);
  return tilesClear(ctx.map, s.x, s.y, hand.x, hand.y);
}

/**
 * What E would act on now (null: nothing in reach). Among the world's hash under LAYER.Interact, in id order. Asked
 * of the sim it answers its own record; of what a client knows — for its own soldier: the hint — what it knows of it.
 */
export function interactable(ctx: SimWhole, s: Readonly<Soldier>): Entity | null;
export function interactable(ctx: SimRead, s: Readonly<OwnSoldier>): KnownEntity | null;
export function interactable(ctx: SimRead, s: Readonly<OwnSoldier>): KnownEntity | null {
  let best: KnownEntity | null = null;
  let bestD = Infinity;
  for (const id of ctx.world.near(s.x, s.y, reachOfAll(), LAYER.Interact, near)) {
    const e = ctx.world.get(id);
    if (!e) continue;
    const it = kindOf(e).interact;
    if (!it || !it.can(ctx, s, e)) continue;
    const dist = smath.hypot(e.x - s.x, e.y - s.y);
    if (dist > it.reach || dist > bestD || !handReaches(ctx, s, e, it)) continue;
    best = e;
    bestD = dist;
  }
  return best;
}

/** E: act on what is in reach, if anything — at once, or (its kind asks for a held E now) over a channel. */
export function interact(ctx: SimContext, s: Soldier): void {
  // A prediction acts on nothing in the world (sim/predict.ts): what E did comes with the server's next state.
  if (isPrediction(ctx)) return;
  const e = interactable(ctx, s);
  if (!e) return;
  const it = kindOf(e).interact!;
  // Its hooks may keep E from acting on it (sim/hooks/items.ts).
  if (!askInteract(ctx, ctx.hooks.interact, s.id, e.id, e.kind)) return;
  const hold = it.channel?.(ctx, s, e) ?? null;
  if (hold && hold.time > 0) startHold(ctx, s, e, hold);
  else it.use(ctx, s, e);
}

/** A held E begins on `e`: a channel with E held, on the tool it needs (if any), that a run or a blow stops short. */
function startHold(ctx: SimContext, s: Soldier, e: Entity, hold: HoldDef): void {
  startChannel(ctx, s, hold.what, hold.tool === NO_ITEM ? null : (itemOf(s, hold.tool) ?? null), hold.time, BUTTON.Use, HOLD);
  if (s.busy) s.busy.entity = e.id;
}

/** The entity a held E under way is on, if it still stands: there, in reach, usable, and asking for the same hold. */
function heldOn(ctx: SimContext, s: Soldier, b: Busy): Entity | null {
  const e = b.entity === undefined ? undefined : ctx.world.get(b.entity);
  const it = e ? kindOf(e).interact : undefined;
  if (!e || !it || !it.can(ctx, s, e)) return null;
  if (smath.hypot(e.x - s.x, e.y - s.y) > it.reach || !handReaches(ctx, s, e, it)) return null;
  return it.channel?.(ctx, s, e)?.what === b.what ? e : null;
}

/**
 * One tick of a held E, before its channel steps (sim/items/hands.ts): it stops short ("moved") when what it is on is
 * gone, out of reach or no longer asks for it (a door someone else opened). Nothing for any other channel.
 */
export function keepHold(ctx: SimContext, s: Soldier): void {
  const b = s.busy;
  if (b && b.entity !== undefined && !heldOn(ctx, s, b)) cancelChannel(ctx, s, "moved");
}

/** A held E ran its time (`done`: the channel that ended): what its entity's kind does then, if it still stands. */
export function finishHold(ctx: SimContext, s: Soldier, done: Busy): void {
  if (isPrediction(ctx)) return;
  const e = done.entity === undefined ? undefined : ctx.world.get(done.entity);
  if (e) kindOf(e).interact?.done?.(ctx, s, e, done.what);
}
