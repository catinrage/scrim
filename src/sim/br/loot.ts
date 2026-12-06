/**
 * Battle Royale data-driven ground loot & airdrops (M17 / R4).
 *
 * ZERO hardcoded weapon/item string IDs: every loot pool is derived dynamically from the `ITEMS`
 * registry using item categories, tags, droppable flags, and armour stats. Same seed produces
 * identical ground loot and airdrop schedules.
 */
import * as smath from "../../core/smath";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { PICKUP } from "../drops";
import { newItem } from "../items/inventory";
import { offeredIn } from "../items/offered";
import type { ItemDef, ItemId } from "../items/types";
import { WATER } from "../map-types";
import { nextRandom } from "../random";
import { TICK_DT } from "../types";
import { waterAtTile } from "../water";
import { dropPois } from "./plane";
import { BR_MODE, type BrAirdropState, type BrState } from "./types";

export interface BrLootPools {
  readonly starterMelee: ItemId | null;
  readonly pistols: readonly ItemId[];
  readonly closeGuns: readonly ItemId[];
  readonly rifles: readonly ItemId[];
  readonly highTierGuns: readonly ItemId[];
  readonly heavyGuns: readonly ItemId[];
  readonly medical: readonly ItemId[];
  readonly grenades: readonly ItemId[];
  readonly commonArmour: readonly ItemId[];
  readonly rareArmour: readonly ItemId[];
}

const isTactical = (d: ItemDef): boolean =>
  !d.id.startsWith("test-") &&
  offeredIn(d, BR_MODE) &&
  !d.tags.includes("arcana") &&
  !d.tags.includes("mounted") &&
  !d.tags.includes("portal");

/** Build tiered loot pools purely from `ITEMS.all` (no hardcoded item IDs). */
export function buildLootPools(): BrLootPools {
  const pistols: ItemId[] = [];
  const closeGuns: ItemId[] = [];
  const rifles: ItemId[] = [];
  const highTierGuns: ItemId[] = [];
  const heavyGuns: ItemId[] = [];
  const medical: ItemId[] = [];
  const grenades: ItemId[] = [];
  const armours: { id: ItemId; score: number }[] = [];
  let starterMelee: ItemId | null = null;

  for (const d of ITEMS.all) {
    if (!isTactical(d)) continue;
    if (d.category === "melee" && d.tags.includes("backup-melee") && starterMelee === null) {
      starterMelee = d.id;
    }
    if (d.droppable === false) continue;
    if (d.category === "secondary" && d.tags.includes("pistol") && !d.tags.includes("taser")) {
      pistols.push(d.id);
    } else if (d.category === "primary" && d.droppable === true) {
      if (d.tags.includes("sniper") || d.tags.includes("lmg")) highTierGuns.push(d.id);
      else if (d.tags.includes("rifle")) rifles.push(d.id);
      else if (d.tags.includes("smg") || d.tags.includes("shotgun")) closeGuns.push(d.id);
    } else if (d.category === "heavy" && d.droppable === true) {
      heavyGuns.push(d.id);
    } else if (d.category === "consumable" && d.tags.includes("medical")) {
      medical.push(d.id);
    } else if (d.category === "grenade" && d.tags.includes("grenade") && !d.tags.includes("noise")) {
      grenades.push(d.id);
    } else if (d.category === "armour" && d.armour) {
      let score = 0;
      for (const v of Object.values(d.armour.reduction)) if (v && v > 0) score += v;
      if (d.armour.conceal) score += 0.6;
      if (d.armour.thorns) score += 0.4;
      armours.push({ id: d.id, score });
    }
  }

  armours.sort((a, b) => a.score - b.score);
  const split = Math.max(1, Math.ceil(armours.length * 0.45));
  const commonArmour = armours.slice(0, split).map((a) => a.id);
  const rareArmour = armours.slice(split).map((a) => a.id);

  return {
    starterMelee,
    pistols,
    closeGuns,
    rifles,
    highTierGuns: highTierGuns.length > 0 ? highTierGuns : rifles,
    heavyGuns: heavyGuns.length > 0 ? heavyGuns : highTierGuns,
    medical,
    grenades,
    commonArmour,
    rareArmour: rareArmour.length > 0 ? rareArmour : commonArmour,
  };
}

function pickFrom(ctx: SimContext, list: readonly ItemId[]): ItemId | null {
  if (list.length === 0) return null;
  const idx = Math.min(list.length - 1, Math.floor(nextRandom(ctx.state) * list.length));
  return list[idx]!;
}

/** Pick one ground-loot item ID according to POI tier (`highTier`: 0..1) using `gameplay` RNG. */
function rollGroundItem(ctx: SimContext, pools: BrLootPools, highTier: number): ItemId | null {
  const r = nextRandom(ctx.state);
  if (r < 0.24) return pickFrom(ctx, pools.closeGuns) ?? pickFrom(ctx, pools.pistols);
  if (r < 0.44) return pickFrom(ctx, pools.rifles) ?? pickFrom(ctx, pools.closeGuns);
  if (r < 0.56) return pickFrom(ctx, pools.pistols);
  if (r < 0.66 + highTier * 0.12) return pickFrom(ctx, pools.highTierGuns) ?? pickFrom(ctx, pools.rifles);
  if (r < 0.8) return pickFrom(ctx, pools.medical);
  if (r < 0.91) return pickFrom(ctx, pools.grenades);
  return pickFrom(ctx, nextRandom(ctx.state) < highTier ? pools.rareArmour : pools.commonArmour);
}

/** Spawn a persistent BR ground pickup (owner = -1 so player drop eviction never removes world loot). */
export function spawnLootPickup(ctx: SimContext, itemId: ItemId, x: number, y: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!ctx.map.isWalkable(tx, ty) || waterAtTile(ctx.map, tx, ty) === WATER.Deep) return false;
  const item = newItem(ctx.state, itemId);
  const angle = nextRandom(ctx.state) * Math.PI * 2;
  ctx.world.spawn(PICKUP, {
    x,
    y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle,
    owner: -1,
    team: -1,
    item,
    spin: 0,
    age: -900, // Never expires during a 15-min BR match
    rack: -1,
  });
  return true;
}

/** Find a walkable dry ground spot inside a box `(cx ± hw, cy ± hh)` via `gameplay` RNG. */
function findDrySpot(ctx: SimContext, cx: number, cy: number, hw: number, hh: number): { x: number; y: number } | null {
  for (let tries = 0; tries < 14; tries++) {
    const x = Math.max(2, Math.min(ctx.map.w - 2, cx + (nextRandom(ctx.state) * 2 - 1) * hw));
    const y = Math.max(2, Math.min(ctx.map.h - 2, cy + (nextRandom(ctx.state) * 2 - 1) * hh));
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (ctx.map.isWalkable(tx, ty) && waterAtTile(ctx.map, tx, ty) === WATER.None) {
      return { x: tx + 0.5, y: ty + 0.5 };
    }
  }
  return null;
}

/** Populate Riverbend (or any BR map) with seeded ground loot scaled by POI density. */
export function spawnInitialLoot(ctx: SimContext, st: BrState): number {
  if (st.lootSpawned) return 0;
  st.lootSpawned = true;
  const pools = buildLootPools();
  const pois = dropPois(ctx.map);
  let spawned = 0;

  for (const poi of pois) {
    const count = Math.max(4, Math.min(28, Math.round(poi.weight * 1.4)));
    const highTier = Math.min(0.6, 0.25 + poi.weight * 0.015);
    for (let i = 0; i < count; i++) {
      const spot = findDrySpot(ctx, poi.x, poi.y, poi.w * 0.45, poi.h * 0.45);
      if (!spot) continue;
      const id = rollGroundItem(ctx, pools, highTier);
      if (id && spawnLootPickup(ctx, id, spot.x, spot.y)) spawned++;
    }
  }
  return spawned;
}

const AIRDROP_ALTITUDE = 36;
const AIRDROP_DESCENT = 4.5; // ~8 s sky descent
const AIRDROP_INTERVAL = 70; // seconds between drops

/** Call in an airdrop inside the current safe zone onto walkable dry ground. */
export function spawnAirdrop(ctx: SimContext, st: BrState): BrAirdropState | null {
  const z = st.zone;
  if (z.radius < 20) return null;
  const spread = Math.max(8, z.radius * 0.55);
  const spot = findDrySpot(ctx, z.x, z.y, spread, spread);
  if (!spot) return null;
  const drop: BrAirdropState = {
    id: st.nextAirdropId++,
    x: spot.x,
    y: spot.y,
    altitude: AIRDROP_ALTITUDE,
    landed: false,
  };
  st.airdrops.push(drop);
  return drop;
}

/** Step falling airdrops; upon landing, spawn high-tier gun, rare armour, medical & grenade loot. */
export function stepAirdrops(ctx: SimContext, st: BrState, pace = 1): void {
  if (st.phase === "over") return;
  if (st.phase === "play" && ctx.state.time >= st.nextAirdropAt && st.zone.radius >= 35) {
    spawnAirdrop(ctx, st);
    st.nextAirdropAt = ctx.state.time + AIRDROP_INTERVAL / Math.max(0.25, pace);
  }
  if (st.airdrops.length === 0) return;
  let pools: BrLootPools | null = null;
  for (const drop of st.airdrops) {
    if (drop.landed) continue;
    drop.altitude = Math.max(0, drop.altitude - AIRDROP_DESCENT * TICK_DT);
    if (drop.altitude <= 0) {
      drop.landed = true;
      pools ??= buildLootPools();
      const rewards = [
        pickFrom(ctx, pools.highTierGuns),
        pickFrom(ctx, pools.heavyGuns),
        pickFrom(ctx, pools.rareArmour),
        pickFrom(ctx, pools.medical),
        pickFrom(ctx, pools.grenades),
      ];
      let k = 0;
      for (const id of rewards) {
        if (!id) continue;
        const a = (k++ / 5) * Math.PI * 2;
        const lx = drop.x + smath.cos(a) * 0.9;
        const ly = drop.y + smath.sin(a) * 0.9;
        if (!spawnLootPickup(ctx, id, lx, ly)) spawnLootPickup(ctx, id, drop.x, drop.y);
      }
    }
  }
}
