/**
 * The match's rules over a blow (sim/state.ts `SimRules`; offered by the match-rules registry, sim/match-rules/), in
 * the one damage path (sim/damage/damage.ts `applyDamage`) — never per weapon:
 *
 * - **off-screen damage** off (CS2D's `mp_offscreendamage 0`): a blow credited to a soldier does nothing to a target
 *   outside that soldier's own screen — the box a server's interest sends it (sim/perception/screen.ts
 *   `playerScreen`; docs/plan D26), for a player and a bot alike —, whatever dealt it: a round, a blade, a blast, fire,
 *   a thrown or a launched thing, what it set up (a mine, a sentry) or dosed (bleeding, burning). A soldier's blow at
 *   itself, and the world's, are never off its screen;
 * - **friendly fire's share**: a blow from another soldier on a friendly side lands at `friendlyFireScale` (what
 *   decides whether it may land at all is each kind of blow's own: `friendlyFire`);
 * - **the damage scale**: every blow at a soldier at `damageScale`.
 *
 * At the defaults (on, 1, 1) a blow comes back as the same object: today's numbers to the bit.
 */
import type { SimContext } from "../context";
import { playerScreen } from "../perception/screen";
import type { BotView } from "../perception/view";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import type { DamageInfo } from "./types";

/** The attacker's screen (reused). */
const screen: BotView = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 };

const soldierById = (ctx: SimContext, id: number): Soldier | undefined => {
  for (const s of ctx.state.soldiers) if (s.id === id) return s;
  return undefined;
};

/**
 * Is (x, y) — where target `targetId` is — on the screen of soldier `attackerId`, the one a blow is credited to?
 * Always for the world's blow (-1), a soldier's at itself, and one whose soldier is gone.
 */
export function onAttackerScreen(ctx: SimContext, attackerId: number, targetId: number, x: number, y: number): boolean {
  if (attackerId < 0 || attackerId === targetId) return true;
  const a = soldierById(ctx, attackerId);
  if (!a) return true;
  playerScreen(ctx, a, screen);
  return Math.abs(x - screen.x) <= screen.halfWidth && Math.abs(y - screen.y) <= screen.halfHeight;
}

/** `blow`'s damage times `k`, in whole points (the same object for k = 1). */
const scaled = (blow: DamageInfo, k: number): DamageInfo => (k === 1 ? blow : { ...blow, damage: Math.round(blow.damage * k) });

/**
 * `blow` at the target (`targetId`, at x, y; `victim`: the soldier it is, or null — an entity) as the rules let it
 * land, or null: it does nothing (see the header).
 */
export function ruledBlow(ctx: SimContext, targetId: number, x: number, y: number, victim: Soldier | null, blow: DamageInfo): DamageInfo | null {
  const rules = ctx.state.rules;
  if (!rules.offscreenDamage && !onAttackerScreen(ctx, blow.attackerId, targetId, x, y)) return null;
  if (!victim) return blow;
  let k = rules.damageScale;
  if (rules.friendlyFireScale !== 1 && blow.attackerId >= 0 && blow.attackerId !== victim.id) {
    const a = soldierById(ctx, blow.attackerId);
    if (a && friendly(ctx.state, a, victim)) k *= rules.friendlyFireScale;
  }
  return scaled(blow, k);
}
