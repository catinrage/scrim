/** Safe weapon upgrades: visible, reachable loose pickups, enough ammo, and a real improvement in their slot. */
import * as smath from "../core/smath";
import { ageOf, lastHeard, lastSeen } from "./bot-memory";
import { navigate, setGoal } from "./bot-nav";
import type { Intent } from "./bots";
import { BUTTON } from "./command";
import { CATEGORIES, ITEMS } from "./content";
import type { SimContext } from "./context";
import { calmFor } from "./damage/regen";
import { PICKUP, PICKUP_RADIUS, type PickupEntity } from "./drops";
import { onBelt, type ItemInstance } from "./items/inventory";
import { letGoFor } from "./items/space";
import { isReloading } from "./items/reload";
import type { ItemDef } from "./items/types";
import { tilesClear } from "./los";
import { canSeePoint } from "./perception/sight";
import { justDropped, PICKUP_MAX_Z } from "./pickup";
import type { BotBrain, Soldier } from "./state";
import { mayCarry } from "./teams/actors";
import { LAYER } from "./world/entity";
import { interactable } from "./world/interact";

const near: number[] = [];
const SAFE_FOR = 3;

/** At least a quarter magazine, tank or energy cell, including reserves. */
export function enoughAmmo(it: ItemInstance, def: ItemDef): boolean {
  return !def.ammo || it.mag + it.reserve >= Math.max(1, Math.ceil(def.ammo.magazine / 4));
}

/** General combat value from definitions, without a weapon-id table. */
export function weaponValue(it: ItemInstance): number {
  const def = ITEMS.get(it.def), fire = def.fire;
  if (def.bot?.role !== "fight" || !fire || !enoughAmmo(it, def)) return 0;
  const range = Math.max(1, Math.min(40, def.bot.range));
  let power = 0;
  if (fire.kind === "hitscan") power = fire.damage * Math.min(fire.pellets, 4) * Math.min(10, fire.trigger.rpm / 60);
  else if (fire.kind === "beam" || fire.kind === "stream") power = fire.damage / fire.pulse;
  else if (fire.kind === "melee") power = fire.damage * fire.trigger.rpm / 60;
  else if (fire.kind === "projectile") power = 160;
  return power * (0.5 + range / 40);
}

/** An improvement in this slot, with margin to avoid alternating between near-equal weapons. */
export function upgrades(s: Soldier, drop: PickupEntity): boolean {
  const def = ITEMS.get(drop.item.def), score = weaponValue(drop.item);
  if (score <= 0 || !mayCarry(s, def.id)) return false;
  const category = CATEGORIES.get(def.category);
  if (onBelt(def.id) || category.worn || category.capacity !== 1) return false;
  const old = letGoFor(s, def.id);
  if (!old) return true;
  if (old.def === drop.item.def) return enoughAmmo(drop.item, def) && !enoughAmmo(old, def);
  return score > weaponValue(old) * 1.15;
}

/** Cancel for enemies, recent danger, busy hands, or the mode's more urgent job. */
export function scavengeStep(ctx: SimContext, s: Soldier, b: BotBrain, target: Soldier | null): Intent | null {
  if (!ctx.state.rules.botsScavenge || target || s.seat >= 0 || s.summon || s.grenadeHold || isReloading(s) || s.busy || b.mode === "blind") return null;
  const now = ctx.state.time;
  if (calmFor(ctx, s) < SAFE_FOR || ageOf(lastSeen(b.memory), now) < SAFE_FOR || ageOf(lastHeard(b.memory), now) < SAFE_FOR) return null;
  let best: PickupEntity | null = null;
  let nearest = 8;
  for (const id of ctx.world.near(s.x, s.y, nearest, LAYER.Interact, near)) {
    const e = ctx.world.get(id);
    if (e?.kind !== PICKUP.id) continue;
    const drop = e as PickupEntity;
    if (drop.dead || drop.rack >= 0 || drop.z > PICKUP_MAX_Z || justDropped(drop, s.id) || !upgrades(s, drop)) continue;
    const dist = smath.hypot(drop.x - s.x, drop.y - s.y);
    if (dist >= nearest || !canSeePoint(ctx, s, drop.x, drop.y, drop.z) || !tilesClear(ctx.map, s.x, s.y, drop.x, drop.y)) continue;
    best = drop;
    nearest = dist;
  }
  if (!best) return null;
  const ready = nearest <= PICKUP_RADIUS && interactable(ctx, s)?.id === best.id;
  if (b.goalX < 0 || smath.hypot(b.goalX - best.x, b.goalY - best.y) > 0.5) setGoal(b, best.x, best.y);
  const steer = ready ? { mx: 0, my: 0, failed: false } : navigate(ctx, s, b, best.x, best.y);
  if (steer.failed) return null;
  const aim = smath.atan2(best.y - s.y, best.x - s.x);
  return { move: { x: steer.mx, y: steer.my }, aim, aimDist: nearest, fire: false, exact: aim, tolerance: 0,
    buttons: ready && (s.buttons & BUTTON.Use) === 0 ? BUTTON.Use : 0 };
}
