/**
 * The match's rules over a blow (sim/state.ts `SimRules`; offered by the match-rules registry, sim/match-rules/), in
 * the one damage path (sim/damage/damage.ts `applyDamage`) — never per weapon:
 *
 * - **off-screen damage** off (CS2D's `mp_offscreendamage 0`): what a soldier strikes with directly, at the moment of
 *   the hit — its rounds and beams, its blade, what it throws or launches (a grenade, a rocket) — does nothing to a
 *   target outside that soldier's own screen, the box a server's interest sends it (sim/perception/screen.ts
 *   `playerScreen`; docs/plan D26), for a player and a bot alike. Not stopped (`struckDirectly`, by data): what it set
 *   down earlier and strikes by itself — a mine, a tripwire, a satchel set off later, a building's gun or mortar (the
 *   blow's source item, as its definition says: set down — `fire` "deploy" or "build" —, set off later — `alt`
 *   "detonate" —, or a building's own) —, and a status's own ticks (bleeding, burning, gas: `pulse`). A soldier's
 *   blow at itself, and the world's, are never off its screen;
 * - **friendly fire's share**: a blow from another soldier on a friendly side lands at `friendlyFireScale` (what
 *   decides whether it may land at all is each kind of blow's own: `friendlyFire`);
 * - **the damage scale**: every blow at a soldier at `damageScale`.
 *
 * At the defaults (on, 1, 1) a blow comes back as the same object: today's numbers to the bit.
 */
import { ITEMS } from "../content";
import { BUILDING_ITEMS } from "../content/buildings";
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

/** Item `fire` kinds whose blows come later, from what was set down: a mine, a tripwire, an ammo box, a building's kit. */
const SET_DOWN: ReadonlySet<string> = new Set(["deploy", "build"]);

/** The buildings' own items (content/buildings: a sentry's gun, a mortar's tube): what a building fires by itself. */
let buildings: ReadonlySet<string> | null = null;
const buildingItems = (): ReadonlySet<string> => (buildings ??= new Set(BUILDING_ITEMS.map((d) => d.id)));

/**
 * Did a soldier strike `blow` directly, at the moment of the hit (see the header)? Not a status's tick; not what it set
 * down earlier — by the blow's source, as its definition says: an item that is set down (`fire` "deploy" or "build"),
 * one set off later (`alt` "detonate": a satchel), a building's own.
 */
export function struckDirectly(blow: Readonly<DamageInfo>): boolean {
  if (blow.pulse) return false;
  if (buildingItems().has(blow.source)) return false;
  const item = ITEMS.find(blow.source);
  return !(item && ((item.fire !== undefined && SET_DOWN.has(item.fire.kind)) || item.alt?.kind === "detonate"));
}

/** `blow`'s damage times `k`, in whole points (the same object for k = 1). */
const scaled = (blow: DamageInfo, k: number): DamageInfo => (k === 1 ? blow : { ...blow, damage: Math.round(blow.damage * k) });

/**
 * `blow` at the target (`targetId`, at x, y; `victim`: the soldier it is, or null — an entity) as the rules let it
 * land, or null: it does nothing (see the header).
 */
export function ruledBlow(ctx: SimContext, targetId: number, x: number, y: number, victim: Soldier | null, blow: DamageInfo): DamageInfo | null {
  const rules = ctx.state.rules;
  if (!rules.offscreenDamage && struckDirectly(blow) && !onAttackerScreen(ctx, blow.attackerId, targetId, x, y)) return null;
  if (!victim) return blow;
  let k = rules.damageScale;
  if (rules.friendlyFireScale !== 1 && blow.attackerId >= 0 && blow.attackerId !== victim.id) {
    const a = soldierById(ctx, blow.attackerId);
    if (a && friendly(ctx.state, a, victim)) k *= rules.friendlyFireScale;
  }
  // A script's tuning (sim/scripts/tune.ts): what its victim takes, what its dealer deals — asked only where scripts are.
  if (ctx.state.scripts) {
    if (victim.tune?.taken !== undefined) k *= victim.tune.taken;
    const dealt = blow.attackerId >= 0 ? soldierById(ctx, blow.attackerId)?.tune?.dealt : undefined;
    if (dealt !== undefined) k *= dealt;
  }
  return scaled(blow, k);
}
