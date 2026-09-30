/**
 * The riot shield in play (ROADMAP Phase 4; content/melee.ts; the plate's
 * geometry is sim/melee/shield-plate.ts):
 *
 * - **Rounds** meet the plate in their line (sim/items/hitscan.ts asks
 *   `plateAlong`): they stop there, and the plate takes them (`blockRound`).
 * - **Blows** that have no line (a blade, a fist, a blast) meet it in
 *   `applyDamage` (`guardBlow`): one of its `types` from within its arc lands
 *   on it instead of the body (`scale` of it getting through), a blast from
 *   the front reaches the body at `blast` of its force. From the flanks, or
 *   under or over its band, everything gets through.
 * - What the plate takes wears it down (`ItemInstance.mag` holds its hit
 *   points): at 0 it shatters — the `block` event says `broke`, and its bearer
 *   no longer carries it.
 * - **The gadget** (V, sim/melee/gadget.ts): a shield that is down comes up;
 *   one that is up bashes — on Alt too while the item in hand has no Alt of
 *   its own (`altTaken`: a Glock keeps its selector, a USP-S its suppressor).
 * - Up, its bearer moves at its `speed` (sim/soldiers.ts `maxSpeed`).
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { DamageInfo } from "../damage/types";
import { heldDef, unstow, type ItemInstance } from "../items/inventory";
import type { ItemDef } from "../items/types";
import type { Wielder } from "../items/wielder";
import type { Soldier } from "../state";
import { blockOf, fromFront, plateLow, plateTop, raisedShield, type PlateHit } from "./shield-plate";

/** A blast's damage type: a plate facing it lets `blast` of it through (content/damage-types.ts). */
const EXPLOSIVE = "explosive";

/** Who struck the plate, with what and which way. */
interface Blow {
  readonly attackerId: number;
  readonly source: string;
  readonly type: string;
  readonly angle: number;
}

/**
 * Shield `it` on `bearer` takes `damage` of a blow at (x, y, z) on its face (nx, ny): its hit points go down, the
 * `block` event says so, and at 0 it shatters and is gone from its bearer.
 */
function plateTakes(ctx: SimContext, bearer: Soldier, it: ItemInstance, damage: number, blow: Blow, x: number, y: number, z: number, nx: number, ny: number): void {
  const took = Math.max(0, Math.round(damage));
  const hp = blockOf(it).hp;
  if (hp !== undefined) it.mag = Math.max(0, it.mag - took);
  const broke = hp !== undefined && it.mag <= 0;
  ctx.emit("block", {
    soldierId: bearer.id,
    attackerId: blow.attackerId,
    item: it.def,
    source: blow.source,
    damageType: blow.type,
    x,
    y,
    z,
    nx,
    ny,
    angle: blow.angle,
    damage: took,
    hpLeft: it.mag,
    broke,
  });
  if (broke) unstow(bearer, it.uid);
}

/** A round of `def` (its `damage` where it met the plate, of its damage type) stopped on the plate `hit`, fired by `w` along `angle`. */
export function blockRound(ctx: SimContext, w: Wielder, def: ItemDef, type: string, damage: number, hit: PlateHit, angle: number): void {
  plateTakes(ctx, hit.soldier, hit.item, damage, { attackerId: w.id, source: def.id, type, angle }, hit.x, hit.y, hit.z, hit.nx, hit.ny);
}

/**
 * Blow `blow` on soldier `victim` (after the damage hooks): what of it reaches the body past a raised plate — `blow`
 * itself when the plate takes none of it, a smaller copy when it takes some, null when it takes it all.
 */
export function guardBlow(ctx: SimContext, victim: Soldier, blow: DamageInfo): DamageInfo | null {
  const it = raisedShield(victim);
  if (!it) return blow;
  const block = blockOf(it);
  if (!fromFront(victim, block, blow.angle)) return blow;
  let share: number;
  if (blow.type === EXPLOSIVE && block.blast !== undefined) share = block.blast;
  else if (block.types.includes(blow.type) && blow.z >= plateLow(victim, block) - 1e-9 && blow.z <= plateTop(victim) + 1e-9) share = block.scale;
  else return blow;
  const through = Math.round(blow.damage * share);
  // Where it struck the plate: straight back along the blow from the bearer's centre, at the plate's reach.
  const back = blow.angle + Math.PI;
  const r = block.reach ?? victim.radius;
  const nx = Math.cos(back);
  const ny = Math.sin(back);
  const z = Math.min(plateTop(victim), Math.max(plateLow(victim, block), blow.z));
  plateTakes(ctx, victim, it, blow.damage - through, blow, victim.x + nx * r, victim.y + ny * r, z, nx, ny);
  return through > 0 ? { ...blow, damage: through } : null;
}

/** Share of its run speed `s` keeps: its raised plate's `speed` (exactly 1 with none up). */
export function shieldSpeed(s: Soldier): number {
  const it = raisedShield(s);
  return it ? (blockOf(it).speed ?? 1) : 1;
}

/**
 * Alt bashes with the shield up in `s`'s hands: only while the item in hand has no Alt of its own (a P250, a Desert
 * Eagle, bare hands) — a Glock's selector, a USP-S's suppressor, an R8's fan, a knife's stab keep theirs (V always
 * bashes: sim/melee/gadget.ts).
 */
export const altTaken = (s: Soldier): boolean => {
  const it = raisedShield(s);
  return it !== null && ITEMS.get(it.def).worn?.gadget !== undefined && heldDef(s).alt === undefined;
};
