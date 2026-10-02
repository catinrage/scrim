/**
 * Worn equipment that is used (WORN_USES, by the `kind` of a `WornUse`; `WornDef.use`): the key of its slot
 * (`Command.equip`) works it at once, whatever is in hand, instead of switching it on or off (sim/items/toggle.ts). A
 * use spends its whole charge — the instance's `mag`, its passive's `battery` — which comes back by itself at its
 * `recharge` (sim/items/regen.ts); short of a full charge its key does nothing but say so (`warpFail` "charging").
 *
 * - **rewind** (the Backstep Hourglass): its wearer goes back to where it stood `back` s ago with the health and the
 *   armour it had then — along its recent past (sim/history.ts), under the jumps' rules (sim/warp.ts):
 *   - to the oldest moment of the last `back` s at which there is room for its body now (a door shut since, a hull
 *     parked there: the next moment after it); none at all, or no past yet: nothing, and it says why ("no-room",
 *     "empty") — its charge is kept;
 *   - **health and armour** are set to what they were, lower or higher; nothing else is. **Statuses** stay as they
 *     are now (it still burns, bleeds, is blind or marked: a rewind is no cure), **ammunition** too (rounds fired stay
 *     fired, a reload under way runs on, what was thrown stays thrown), and what its hands are doing (a bandage half
 *     wrapped is wrapped on: its key works in the middle of a channel);
 *   - **a seat**: its key is not read while it sits in something (sim/items/hands.ts), and going back never seats it
 *     again — where it sat `back` s ago it stands, if there is room to;
 *   - its velocity and facing are kept (a runner runs on), and its past begins again where it came back to: a second
 *     rewind cannot reach beyond the first.
 */
import type { SimContext } from "../context";
import { HISTORY_STRIDE, restartHistory, sampleAt, sampleBack, samples, type HistorySample } from "../history";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { roomNear, warpFail, warpSoldier } from "../warp";
import type { ItemInstance } from "./inventory";
import type { ItemDef, RewindUse, WornUse } from "./types";

type Use<U extends WornUse> = (ctx: SimContext, s: Soldier, it: ItemInstance, def: ItemDef, use: U) => boolean;

const sample: HistorySample = { tick: 0, x: 0, y: 0, crouch: 0, hp: 0, armour: 0 };
const spot = { x: 0, y: 0 };

/** Back along its past: true when it went. */
const rewind: Use<RewindUse> = (ctx, s, _it, def, use) => {
  const h = s.history;
  const n = h ? samples(h) : 0;
  if (!h || n === 0) {
    warpFail(ctx, s.id, "rewind", def.id, "empty", s.x, s.y);
    return false;
  }
  // From the moment `back` s ago toward now: the first at which its body has room where it stood.
  let at = sampleBack(h, ctx.state.tick, use.back);
  for (; at < n; at++) if (roomNear(ctx, sampleAt(h, at, sample).x, sample.y, s.radius, 0, spot)) break;
  if (at >= n) {
    sampleAt(h, sampleBack(h, ctx.state.tick, use.back), sample);
    warpFail(ctx, s.id, "rewind", def.id, "no-room", sample.x, sample.y);
    return false;
  }
  // The way it came since then (oldest first: x, y by turns), for whoever draws it.
  const path: number[] = [];
  for (let i = at; i < n; i++) path.push(h.samples[i * HISTORY_STRIDE]!, h.samples[i * HISTORY_STRIDE + 1]!);
  sampleAt(h, at, sample);
  s.hp = sample.hp;
  s.armour = sample.armour;
  restartHistory(h);
  warpSoldier(ctx, s, sample.x, sample.y, { how: "rewind", item: def.id, sourceId: -1, otherId: -1, back: (ctx.state.tick - sample.tick) * TICK_DT, hp: s.hp, armour: s.armour, path });
  return true;
};

/** Every use, by kind. */
const WORN_USES: { readonly [K in WornUse["kind"]]: Use<Extract<WornUse, { kind: K }>> } = {
  rewind,
};

/** Is worn equipment `it` charged to be used (anything without a battery always is)? */
export function useReady(it: Readonly<Pick<ItemInstance, "mag">>, def: ItemDef): boolean {
  const capacity = def.worn?.passive.battery;
  return capacity === undefined || it.mag >= capacity;
}

/**
 * Soldier `s` uses worn equipment `it` (its slot's key): its `use`, when it is charged — then its charge is spent.
 * True when it worked.
 */
export function useWorn(ctx: SimContext, s: Soldier, it: ItemInstance, def: ItemDef, use: WornUse): boolean {
  if (!useReady(it, def)) {
    warpFail(ctx, s.id, use.kind, def.id, "charging", s.x, s.y);
    return false;
  }
  if (!WORN_USES[use.kind](ctx, s, it, def, use)) return false;
  if (def.worn?.passive.battery !== undefined) it.mag = 0;
  return true;
}
