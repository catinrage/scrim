/**
 * A blade that drinks (`MeleeAction.leech`, a share 0..1: a bloodthirst blade). What a blow of it took of a body's
 * health — what was left of the blow after the damage path's hooks, a shield's plate, the armour and god mode
 * (sim/damage/damage.ts), and never more than the body had — comes back to its wielder as that share of it, in
 * whole points, through the heal path (sim/damage/heal.ts: its hooks may change or cancel it, and it never lifts
 * anyone over full health). `leech` says each such blow: what it took, what its wielder got back, and where the
 * blow landed — the motes the client sends from the one to the other.
 *
 * A blow that took nothing (blocked, deflected, spared) drinks nothing and says nothing.
 */
import type { SimContext } from "../context";
import { heal } from "../damage/heal";
import type { Target } from "../hitscan";
import type { ItemDef } from "../items/types";
import type { Wielder } from "../items/wielder";

/** The health body `t` has now: a soldier's, or an entity's own `hp` (a dummy's); 0 for what has none. */
export function healthOf(ctx: SimContext, t: Readonly<Target>): number {
  const s = ctx.world.soldier(t.id);
  if (s) return s.alive ? s.hp : 0;
  const hp = (ctx.world.get(t.id) as { hp?: unknown } | undefined)?.hp;
  return typeof hp === "number" && hp > 0 ? hp : 0;
}

/**
 * A blow of `def` by `w` took `taken` of body `t`'s health at (x, y, z): its wielder gets `share` of it back (whole
 * points, the half rounded up), and `leech` says so.
 */
export function drink(ctx: SimContext, w: Wielder, def: ItemDef, share: number, t: Readonly<Target>, taken: number, x: number, y: number, z: number): void {
  if (!(taken > 0) || !(share > 0)) return;
  const healed = heal(ctx, w.id, Math.round(taken * share), def.id);
  ctx.emit("leech", { soldierId: w.id, targetId: t.id, targetKind: t.kind, item: def.id, taken, healed, x, y, z });
}
