/**
 * The `cuffs` entity kind (docs/plan M14): a restraint locked on a soldier
 * (sim/items/restrain.ts: the `restrain` behaviour of the item a guard
 * carries). It is where he is, for as long as the status that holds him
 * lasts (`cuffed`: for good); when he is gone — he left the game, a restart
 * — or the status is, the cuffs go too ("freed"). It does nothing itself:
 * the status holds him (sim/damage/status.ts `isHeld`), and the cuffs are
 * what is seen on him, and whom to ask who caught whom (`owner`, `on`).
 *
 * **Taken off** (the owner, 2026-10-16): anyone but him holds E on them with a tool their restraint's action names
 * (`RestrainAction.free`: keys a second, a lockpick four; the first of them carried, in its order) — a held E
 * (sim/world/interact.ts: still, unhurt, E held all along). Done, the status ends, the cuffs go ("freed") and a `heist`
 * "freed" says who freed whom. With none of the tools E does nothing (the HUD says what it needs: ui/cuff-hints.ts);
 * he who wears them cannot reach them. An enemy with keys or a lockpick frees him as well as a friend does (the
 * owner, the same day); an enemy without one is not offered them at all (E stays with whatever else is near).
 */
import { ITEMS } from "../content";
import type { SimContext, SimRead } from "../context";
import { endStatus, isHeld, statusAmount } from "../damage/status";
import { carried } from "../doors/door";
import type { Carrying, CountedItem } from "../items/inventory";
import { restrainOf } from "../items/restrain";
import type { RestrainFree, StatusId } from "../items/types";
import type { Known, KnownSoldier } from "../known";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";
import { LAYER, PHASE, type EntityKindDef, type HoldDef } from "../world/entity";
import { announce } from "./state";
import type { CuffsEntity } from "./types";

/** How near a friend's centre must be to whom they hold (m) to take them off: as near as they were put on from. */
export const FREE_REACH = 1.3;
/** What taking cuffs off is called (`Soldier.busy.what`, the `busy` event: the dial's label is by it). */
export const UNCUFF = "uncuff";

export const CUFFS: EntityKindDef<CuffsEntity> = {
  id: "cuffs",
  // After the soldiers have moved: they are where he is.
  phase: PHASE.Loose,
  layers: LAYER.Interact,
  extent: () => FREE_REACH,
  interpolate: false,
  roundScoped: true,
  step: stepCuffs,
  interact: {
    reach: FREE_REACH,
    hold: 0,
    prompt: UNCUFF,
    can: mayFree,
    use: () => {},
    channel: freeFor,
    done: freed,
  },
};

/** The ways `e` comes off (its item's restraint's `free`): none for cuffs no action names. */
export function freesOf(e: Pick<CuffsEntity, "item">): readonly RestrainFree[] {
  const def = ITEMS.find(e.item);
  return (def && restrainOf(def)?.free) ?? [];
}

/** The first way `e` comes off that `s` carries the tool for, and the tool; null: it carries none. */
export function freeingTool<I extends CountedItem>(s: Carrying<I>, e: Pick<CuffsEntity, "item">): { readonly free: RestrainFree; readonly tool: I } | null {
  for (const free of freesOf(e)) {
    const tool = carried(s, free.tag);
    if (tool) return { free, tool };
  }
  return null;
}

/** May `s` work at `e`: alive, its hands its own, not him — a friend always (the HUD says what it needs), an enemy only with a tool that frees him. */
function mayFree(ctx: SimRead, s: Readonly<KnownSoldier>, e: Known<CuffsEntity>): boolean {
  if (!s.alive || s.id === e.on || isHeld(s)) return false;
  const on = ctx.world.soldier(e.on);
  if (on === undefined || !on.alive) return false;
  return !hostile(ctx.state, s, on) || freeingTool(s as Carrying<CountedItem>, e) !== null;
}

/** E held on them for the first way off `s` carries the tool for; none: E does nothing. */
function freeFor(_ctx: SimContext, s: Soldier, e: CuffsEntity): HoldDef | null {
  const way = freeingTool(s, e);
  return way ? { what: UNCUFF, time: way.free.time, tool: way.tool.uid } : null;
}

/** The held E ran its time: the status that held him ends, the cuffs go, and it is said. */
function freed(ctx: SimContext, s: Soldier, e: CuffsEntity): void {
  const on = ctx.world.soldier(e.on);
  if (on) endStatus(ctx, on, e.holds, "freed");
  ctx.world.remove(e, "freed");
  announce(ctx, "freed", { by: s.id, target: e.on, entityId: e.id, x: e.x, y: e.y, note: e.item });
}

/** Cuffs of item `item` locked on `on` by `by`, who wears `status` under them — the kind's one factory. */
export function lockCuffs(ctx: SimContext, by: Soldier, on: Soldier, item: string, status: StatusId): CuffsEntity {
  return ctx.world.spawn(CUFFS, { x: on.x, y: on.y, z: 0, vx: 0, vy: 0, vz: 0, angle: on.aim, owner: by.id, team: by.team, item, on: on.id, holds: status });
}

/** The cuffs soldier `id` wears, if any. */
export function cuffsOn(ctx: Pick<SimRead, "world">, id: number): CuffsEntity | null {
  for (const e of ctx.world.all(CUFFS)) if (e.on === id) return e;
  return null;
}

/** One tick: they ride with whom they hold; he gone, or free of their status, they go. */
function stepCuffs(ctx: SimContext, e: CuffsEntity): void {
  const s = ctx.world.soldier(e.on);
  if (!s || !s.alive || statusAmount(s, e.holds) <= 0) return ctx.world.remove(e, "freed");
  e.x = s.x;
  e.y = s.y;
  e.angle = s.aim;
}
