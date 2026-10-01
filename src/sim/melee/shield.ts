/**
 * The riot shield in play (ROADMAP Phase 4; content/melee.ts; where its plate
 * stands is sim/melee/shield-plate.ts, what the hands do with it
 * sim/melee/shield-hands.ts):
 *
 * - **Rounds** meet the plate in their line (sim/items/hitscan.ts asks
 *   `plateAlong`) — in front, aside or on the back: they stop there, and the
 *   plate takes them (`blockRound`).
 * - **Blows** that have no line (a blade, a fist, a blast) meet it in
 *   `applyDamage` (`guardBlow`): one of its `types` from where it stands lands
 *   on it instead of the body (`scale` of it getting through), a blast from
 *   its side reaches the body at `blast` of its force. From anywhere else, or
 *   under or over its band, everything gets through.
 * - What the plate takes wears it down (`ItemInstance.mag` holds its hit
 *   points): at 0 it shatters — the `block` event says `broke`, and its bearer
 *   no longer carries it.
 * - In hand, its bearer moves at its stance's `speed` (sim/soldiers.ts
 *   `maxSpeed`): 80 % behind it in front, 95 % with it aside.
 */
import * as smath from "../../core/smath";
import { mayWrite, type SimContext } from "../context";
import type { DamageInfo } from "../damage/types";
import { unstow, type ItemInstance } from "../items/inventory";
import type { ItemDef } from "../items/types";
import type { Wielder } from "../items/wielder";
import type { Soldier } from "../state";
import { facesBlow, guardOf, plateLow, plateOf, plateTop, shieldInHand, stanceOf, type PlateHit } from "./shield-plate";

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
  // A prediction's round wears nobody's plate down (sim/predict.ts): the server says what it took.
  if (!mayWrite(ctx, bearer.id)) return;
  const took = Math.max(0, Math.round(damage));
  const hp = plateOf(it).hp;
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
 * Blow `blow` on soldier `victim` (after the damage hooks): what of it reaches the body past his plate — `blow` itself
 * when the plate takes none of it, a smaller copy when it takes some, null when it takes it all.
 */
export function guardBlow(ctx: SimContext, victim: Soldier, blow: DamageInfo): DamageInfo | null {
  const g = guardOf(victim);
  if (!g) return blow;
  const { item, stance } = g;
  const plate = plateOf(item);
  if (!facesBlow(victim, stance, blow.angle)) return blow;
  let share: number;
  if (blow.type === EXPLOSIVE && plate.blast !== undefined) share = plate.blast;
  else if (plate.types.includes(blow.type) && blow.z >= plateLow(victim, stance) - 1e-9 && blow.z <= plateTop(victim) + 1e-9) share = plate.scale;
  else return blow;
  const through = Math.round(blow.damage * share);
  // Where it struck the plate: straight back along the blow from the bearer's centre, at the plate's reach.
  const back = blow.angle + Math.PI;
  const r = stance.reach;
  const nx = smath.cos(back);
  const ny = smath.sin(back);
  const z = Math.min(plateTop(victim), Math.max(plateLow(victim, stance), blow.z));
  plateTakes(ctx, victim, item, blow.damage - through, blow, victim.x + nx * r, victim.y + ny * r, z, nx, ny);
  return through > 0 ? { ...blow, damage: through } : null;
}

/** Share of its run speed `s` keeps: the stance of the shield in its hand (exactly 1 with none in hand). */
export function shieldSpeed(s: Soldier): number {
  const it = shieldInHand(s);
  return it ? (stanceOf(s, it).speed ?? 1) : 1;
}
