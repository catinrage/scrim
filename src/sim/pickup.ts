/**
 * Picking weapons up and putting them down (PLAN §4): G tosses the gun in
 * hand forward and raises the next best weapon; E picks up the nearest floor
 * or rack weapon within reach (PICKUP_RADIUS, and not behind a wall, however
 * close) into its slot, letting go of whatever was there (a swap), and
 * raises it. A rack's gun comes fresh and empties the rack for RACK_RESPAWN
 * seconds. The weapons themselves — loose ones tumbling, racks refilling —
 * are sim/drops.ts.
 */
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import { PICKUP_RADIUS, RACK_RESPAWN, spawnDrop } from "./drops";
import { slotOf } from "./items/legacy";
import { bestSlot, setScope } from "./loadout";
import { tilesClear } from "./los";
import { cancelReload } from "./reload";
import { activeWeapon } from "./soldiers";
import { fullItem, type DroppedWeapon, type Soldier } from "./state";
import { equip } from "./switching";

/** Throw speeds (m/s): G tosses the gun forward; a swap just lets go (a death flings it: sim/death.ts DEATH_FLING). */
const TOSS = { speed: 3, up: 1.2 } as const;
const SWAP = { speed: 1.2, up: 0.8 } as const;
/** A loose weapon can be picked up once it is this low (m). */
const PICKUP_MAX_Z = 0.5;

/** G: toss the gun in hand forward and raise the next best weapon. */
export function dropHeld(ctx: SimContext, s: Soldier): void {
  const slot = s.activeSlot;
  if (slot !== 0 && slot !== 1) return;
  const item = s.slots[slot];
  if (!item) return;
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  s.slots[slot] = null;
  spawnDrop(ctx, s, item, s.aim, TOSS);
  equip(ctx, s, bestSlot(s), item.id);
}

/**
 * The nearest weapon within reach (a rack's, or a loose one that has landed),
 * with nothing solid in between: not through the corner where two blocks
 * touch (the hitscan corner rule), into a room sealed off from this one.
 */
function reachable(ctx: SimContext, s: Soldier): DroppedWeapon | null {
  let best: DroppedWeapon | null = null;
  let bestD = PICKUP_RADIUS;
  for (const d of ctx.state.drops) {
    if (!d.fromRack && d.z > PICKUP_MAX_Z) continue;
    const dist = Math.hypot(d.x - s.x, d.y - s.y);
    if (dist <= bestD && tilesClear(ctx.map, s.x, s.y, d.x, d.y)) {
      best = d;
      bestD = dist;
    }
  }
  return best;
}

/** E: pick up the nearest weapon in reach into its slot, dropping what was there, and raise it. */
export function tryPickup(ctx: SimContext, s: Soldier): void {
  const st = ctx.state;
  const d = reachable(ctx, s);
  if (!d) return;
  const slot = slotOf(ITEMS.get(d.item.id));
  if (slot !== 0 && slot !== 1) return;
  const from = activeWeapon(s);
  cancelReload(ctx, s);
  st.drops.splice(st.drops.indexOf(d), 1);
  let item = d.item;
  if (d.fromRack) {
    const rack = st.racks.find((r) => r.dropId === d.id);
    if (rack) {
      rack.dropId = -1;
      rack.timer = RACK_RESPAWN;
    }
    item = fullItem(d.item.id);
  }
  ctx.emit("pickup", { soldierId: s.id, dropId: d.id, weapon: item.id, ...(d.fromRack ? { fromRack: true } : {}) });
  const old = s.slots[slot];
  if (old) spawnDrop(ctx, s, old, s.aim, SWAP);
  s.slots[slot] = item;
  equip(ctx, s, slot, from);
}
