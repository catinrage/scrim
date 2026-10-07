/**
 * What body armour does to blows (sim/armour/types.ts; the one damage path calls it: sim/damage/damage.ts).
 *
 * - **Its reduction** (`reduction`): of a blow of a type it names, that share is taken off — floored, as kevlar's
 *   share is — and the rest lands; a negative share adds (the ghillie's jute burns). While a piece is worn its
 *   reduction stands in for kevlar's absorption: the kevlar takes nothing, and keeps its points for when the piece
 *   comes off (they never stack). A blow of a type it does not name lands whole (fire, gas, cold … for most).
 * - **Its wearer's blows** (`strikes`): a blow its wearer deals with its own hands (`byId` −1: no grenade, rocket or
 *   mine of its) of a type it names is scaled, whole points — the exo-suit's melee and blade, half again —, on whatever it
 *   strikes, before the target's rules and resistance.
 * - **Thorns** (`thorns`): of a blow of its types that hurt its wearer, `share` (rounded) is dealt back to whoever
 *   dealt it — a soldier —, through the one damage path, credited to the wearer and sourced to its piece (the kill
 *   feed's icon), of the same type (the striker's own armour has its say). It takes nothing off the blow it answers,
 *   a blow dealt back is never dealt back again, and nothing is returned to the world or to oneself. The `thorns`
 *   event says so.
 *
 * Deterministic, no dice.
 */
import * as smath from "../../core/smath";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { DamageInfo } from "../damage/types";
import type { Soldier } from "../state";
import type { ArmourDef } from "./types";
import { armourItemOf, armourOf } from "./worn";

/** The share of a blow of `type` armour `def` takes off (0: none). */
export const reductionOf = (def: ArmourDef, type: string): number => def.reduction[type] ?? 0;

/** Whole points of `damage` that land through a reduction of `share` (floored off, as kevlar's share is). */
export const throughReduction = (damage: number, share: number): number => (share === 0 ? damage : damage - Math.floor(damage * share));

/** `blow` as armour `def` lets it land: the same object when it takes nothing off a blow of its type. */
export function reducedBlow(def: ArmourDef, blow: DamageInfo): DamageInfo {
  const share = reductionOf(def, blow.type);
  if (share === 0) return blow;
  return { ...blow, damage: Math.max(0, throughReduction(blow.damage, share)) };
}

/** `blow` as its dealer's armour makes it (`strikes`: the exo-suit's melee and blade): the same object when it changes nothing. */
export function struckHarder(ctx: SimContext, blow: DamageInfo): DamageInfo {
  if (blow.attackerId < 0 || blow.byId >= 0 || blow.reflected) return blow;
  const by = soldierOf(ctx, blow.attackerId);
  const k = by ? armourOf(by)?.strikes?.[blow.type] : undefined;
  return k === undefined ? blow : { ...blow, damage: Math.round(blow.damage * k) };
}

/** Its wearer (`wearer`, wearing `def`) took `dealt` of `blow`: its thorns deal their share back to whoever dealt it. */
export function dealBack(ctx: SimContext, wearer: Soldier, def: ArmourDef, blow: DamageInfo, dealt: number, deal: (ctx: SimContext, id: number, info: DamageInfo) => number): void {
  const thorns = def.thorns;
  if (!thorns || blow.reflected || dealt <= 0 || blow.attackerId < 0 || blow.attackerId === wearer.id || !thorns.types.includes(blow.type)) return;
  const back = Math.round(dealt * thorns.share);
  const striker = soldierOf(ctx, blow.attackerId);
  if (back <= 0 || !striker || !striker.alive) return;
  const item = armourItemOf(wearer)?.def ?? "";
  const dx = striker.x - wearer.x;
  const dy = striker.y - wearer.y;
  const angle = dx * dx + dy * dy > 1e-12 ? smath.atan2(dy, dx) : blow.angle + Math.PI;
  const done = deal(ctx, striker.id, {
    attackerId: wearer.id,
    source: ITEMS.find(item) ? item : blow.source,
    damage: back,
    angle,
    x: striker.x,
    y: striker.y,
    z: blow.z,
    type: blow.type,
    penetration: 0,
    byId: -1,
    fromAbove: false,
    reflected: true,
  });
  ctx.emit("thorns", { soldierId: wearer.id, targetId: striker.id, item, damage: done, damageType: blow.type, x: striker.x, y: striker.y });
}

/** The soldier with this id (the roster is short; no allocation). */
function soldierOf(ctx: SimContext, id: number): Soldier | undefined {
  for (const s of ctx.state.soldiers) if (s.id === id) return s;
  return undefined;
}
