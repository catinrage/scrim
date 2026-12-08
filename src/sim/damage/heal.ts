/**
 * Healing (docs/design/foundation.md §3.4, F2): the one way hp comes back —
 * medkits and bandages (P3c's consume), dispensers, a mode's regeneration.
 * `heal(ctx, targetId, amount, source)` runs the `heal` hooks (each may
 * change the amount; nothing left cancels it), then heals a living soldier
 * up to its actor's hit points (MAX_HP for a soldier: sim/teams/actors.ts) —
 * or an entity that is a body with `hp` and `maxHp` up to its
 * max — and emits `heal`. Amounts are whole points, like damage (a heal over
 * time adds its fractions up itself). Ending statuses is `cleanse`
 * (sim/damage/status.ts). An amount that is not a number (NaN, ±Infinity:
 * as it comes in, or as a hook leaves it) heals nothing (defect A10).
 */
import type { SimContext } from "../context";
import { hpMax } from "../scripts/tune";
import type { Entity } from "../world/entity";
import { kindOf } from "../world/kind-registry";

/** An amount there is to heal: a number, more than nothing. */
const real = (amount: number): boolean => amount > 0 && Number.isFinite(amount);

/** An entity with hit points of its own (a dummy; later a vehicle, a crate). */
type Healable = Entity & { hp?: unknown; maxHp?: unknown };

/** Heal a soldier or an entity by id; the hp it gained (0: dead, at full, no hp, or cancelled). */
export function heal(ctx: SimContext, targetId: number, amount: number, source: string): number {
  let give = amount;
  if (!real(give)) return 0;
  for (const hook of ctx.hooks.heal.list) {
    give = hook(ctx, targetId, give, source);
    if (!real(give)) return 0;
  }
  const s = ctx.state.soldiers.find((o) => o.id === targetId);
  if (s) {
    const healed = s.alive ? Math.min(give, hpMax(s) - s.hp) : 0;
    if (healed <= 0) return 0;
    s.hp += healed;
    ctx.emit("heal", { targetId, targetKind: "soldier", amount: healed, hpLeft: s.hp, source });
    return healed;
  }
  const e = ctx.world.get(targetId) as Healable | undefined;
  if (!e || typeof e.hp !== "number" || typeof e.maxHp !== "number" || !kindOf(e).body?.(e)) return 0;
  const healed = Math.min(give, e.maxHp - e.hp);
  if (healed <= 0) return 0;
  e.hp += healed;
  ctx.emit("heal", { targetId, targetKind: e.kind, amount: healed, hpLeft: e.hp, source });
  return healed;
}
