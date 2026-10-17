/**
 * What hands do with items (M10 SC2).
 *
 * - **fire** — a round about to go off (every trigger-pulled item: guns, launchers, blades, beams, streams;
 *   sim/items/trigger.ts): change its `damage` (an action that deals one: a gun's per bullet, a blade's) and its
 *   `spreadScale` (the cone's standing, moving and hip parts — the bloom is the shooter's own); cancel and nothing
 *   goes off — no round spent, nothing told —, but the trigger cycles as if it had (a misfire: the next comes at the
 *   gun's rate).
 * - **reload** — a reload about to start (sim/items/reload.ts): cancel and it does not (an empty gun asks again).
 * - **pickup** — an item about to be taken off the floor or a rack, by E or by walking over it (sim/pickup.ts):
 *   change what is in it (`mag`, `reserve`); cancel and it stays where it lies (walked over, it is asked again).
 * - **drop** — an item about to land loose (thrown down, flung at a death, swapped out: sim/drops.ts `spawnDrop`):
 *   change how hard it flies (`speed`, m/s); cancel and **it is gone** — out of the hands already, it lies nowhere
 *   (a script that clears the guns of the dead).
 * - **interact** — E on a thing in reach, about to act on it (a door, a switch, a safe, a bomb, cuffs …:
 *   sim/world/interact.ts): cancel and nothing is done.
 */
import type { SimContext } from "../context";
import type { ItemDef } from "../items/types";
import { propose, type Changes, type HookList, type Intervene } from "./list";

/** A round about to go off. */
export interface FireProposal {
  readonly soldierId: number;
  readonly item: string;
  readonly uid: number;
  /** Its damage (per bullet, per pellet, per blow); -1: its action deals none of its own (a launcher's is its shell's). */
  readonly damage: number;
  /** × the cone's own spread (1: as it is). */
  readonly spreadScale: number;
}
export type FireHook = Intervene<FireProposal>;
const FIRE_CHANGES: Changes<FireProposal> = { damage: "scale", spreadScale: "scale" };

/** A reload about to start. */
export interface ReloadProposal {
  readonly soldierId: number;
  readonly item: string;
  readonly uid: number;
  readonly mag: number;
  readonly reserve: number;
}
export type ReloadHook = Intervene<ReloadProposal>;

/** An item about to be picked up. */
export interface PickupProposal {
  readonly soldierId: number;
  /** The pickup it lies as. */
  readonly entityId: number;
  readonly item: string;
  readonly mag: number;
  readonly reserve: number;
  /** Walked over (true), or taken by E. */
  readonly auto: boolean;
}
export type PickupHook = Intervene<PickupProposal>;
const PICKUP_CHANGES: Changes<PickupProposal> = { mag: "scale", reserve: "scale" };

/** An item about to land loose. */
export interface DropProposal {
  readonly soldierId: number;
  readonly item: string;
  readonly uid: number;
  /** m/s it flies at (0: let go where it is). */
  readonly speed: number;
}
export type DropHook = Intervene<DropProposal>;
const DROP_CHANGES: Changes<DropProposal> = { speed: "scale" };

/** E about to act on a thing. */
export interface InteractProposal {
  readonly soldierId: number;
  readonly entityId: number;
  /** Its entity kind ("door", "switch", "bomb" …). */
  readonly kind: string;
}
export type InteractHook = Intervene<InteractProposal>;
const NO_CHANGES = {} as const;

/** What `fireRound` may hand a hook of an action: its damage and its spread, where it has them. */
interface Fired {
  readonly damage?: unknown;
  readonly spread?: unknown;
}

/** `spread` (a SpreadDef) scaled by `k`: its standing, scoped, moving and hip parts. */
function scaleSpread(spread: Record<string, unknown>, k: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...spread };
  for (const key of ["base", "scoped", "moving"]) if (typeof out[key] === "number") out[key] = (out[key] as number) * k;
  const hip = spread.hip as { perMetre: number; max: number } | undefined;
  if (hip) out.hip = { perMetre: hip.perMetre * k, max: hip.max * k };
  return out;
}

/**
 * The action a round about to go off fires with, as the hooks leave it (`action` itself, or a copy with its damage
 * and spread changed), or null: cancelled.
 */
export function askFire<A>(ctx: SimContext, list: HookList<FireHook>, soldierId: number, def: Readonly<ItemDef>, uid: number, action: A): A | null {
  if (list.size === 0) return action;
  const a = action as Fired;
  const damage = typeof a.damage === "number" ? a.damage : -1;
  const base: FireProposal = { soldierId, item: def.id, uid, damage, spreadScale: 1 };
  const p = propose(ctx, list, base, FIRE_CHANGES);
  if (!p) return null;
  if (p === base) return action;
  const out: Record<string, unknown> = { ...(action as object) };
  if (damage >= 0 && p.damage !== damage) out.damage = p.damage;
  if (p.spreadScale !== 1 && a.spread !== null && typeof a.spread === "object") out.spread = scaleSpread(a.spread as Record<string, unknown>, p.spreadScale);
  return out as A;
}

/** May the reload start? */
export function askReload(ctx: SimContext, list: HookList<ReloadHook>, soldierId: number, item: string, uid: number, mag: number, reserve: number): boolean {
  return list.size === 0 || propose(ctx, list, { soldierId, item, uid, mag, reserve }, NO_CHANGES) !== null;
}

/** What is in an item about to be picked up as the hooks leave it, or null: it stays. */
export function askPickup(ctx: SimContext, list: HookList<PickupHook>, p: PickupProposal): Readonly<PickupProposal> | null {
  return list.size === 0 ? p : propose(ctx, list, p, PICKUP_CHANGES);
}

/** How hard an item about to land loose flies (`speed`, or the hooks'), or null: it is gone. */
export function askDrop(ctx: SimContext, list: HookList<DropHook>, soldierId: number, item: string, uid: number, speed: number): number | null {
  if (list.size === 0) return speed;
  return propose(ctx, list, { soldierId, item, uid, speed }, DROP_CHANGES)?.speed ?? null;
}

/** May E act on entity `entityId` of kind `kind`? */
export function askInteract(ctx: SimContext, list: HookList<InteractHook>, soldierId: number, entityId: number, kind: string): boolean {
  return list.size === 0 || propose(ctx, list, { soldierId, entityId, kind }, NO_CHANGES) !== null;
}
