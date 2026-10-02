/**
 * A taser's current through a body (Phase 4: the taser, content/taser.ts): its probes striking one (the `stun`
 * payload, sim/projectiles/payloads.ts) or its contacts driven into one (a drive stun: a melee action's `stun`,
 * sim/melee/swing.ts).
 *
 * The body takes the current's damage (its type: `shock`, which no kevlar stops) and a soldier is stunned for the
 * hold (the `stunned` status, content/statuses.ts: held down on its knees, convulsing — sim/soldier-step.ts `stepHeld`),
 * unless it resists (stunned already, or numb after a stun: the status's `blocks`). A raised riot shield's plate
 * facing it takes the probes or the contacts instead: nothing reaches the body. Either way a `tase` event says where
 * the current went in and how long it holds (0: it did not take) — for the looks: the wires, the arcs, the crackle.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { shieldCovers } from "../melee/shield-plate";
import type { PayloadSource } from "../projectiles/payloads";
import type { StunPayload } from "../projectiles/types";
import { applyDamage } from "./damage";
import { applyStatus, STUNNED } from "./status";

/** One jolt: whose body, whose taser (credited, and the item: the kill feed's icon), where and which way, how much. */
export interface Tase {
  readonly targetId: number;
  readonly by: number;
  readonly item: string;
  /** Where the current went in (m), and the way the probes or the contacts travelled (rad). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  readonly damage: number;
  readonly damageType: string;
  /** s the stun holds. */
  readonly hold: number;
  /** The entity that dealt it (the probes; -1: the hands). */
  readonly byId: number;
  /** Its probes struck (their wires run back to the shooter), not its contacts. */
  readonly probes: boolean;
}

/** What a current did to a body (`jolt`). */
export interface Jolted {
  /** A raised shield's plate took it: nothing reached the body. */
  plate: boolean;
  /** The damage dealt (0 behind a plate). */
  dealt: number;
  /** The stun took. */
  took: boolean;
}

const jolted: Jolted = { plate: false, dealt: 0, took: false };

/**
 * A current through body `t.targetId` (a taser's, a storm's): its damage, and — on a soldier still alive, for a hold
 * above 0 — the stun, unless it resists. A raised shield facing it takes it instead. No event of its own: what the
 * current was says so (`tase`, `arc`). What it did (one scratch record: read it at once).
 */
export function jolt(ctx: SimContext, t: Omit<Tase, "probes">): Readonly<Jolted> {
  const s = ctx.world.soldier(t.targetId);
  // A raised shield facing it takes the probes or the contacts: the plate is no conductor.
  jolted.plate = s !== undefined && s.alive && shieldCovers(s, t.angle, t.z);
  jolted.dealt = 0;
  if (!jolted.plate) {
    jolted.dealt = applyDamage(ctx, t.targetId, {
      attackerId: t.by,
      source: t.item,
      damage: t.damage,
      angle: t.angle,
      x: t.x,
      y: t.y,
      z: t.z,
      type: t.damageType,
      penetration: 0,
      byId: t.byId,
      fromAbove: false,
    });
  }
  jolted.took = !jolted.plate && t.hold > 0 && s !== undefined && s.alive && applyStatus(ctx, s, STUNNED, 1, { source: t.item, by: t.by, hold: t.hold }) !== null;
  return jolted;
}

/** The current goes through body `t.targetId`: its damage, and the stun if it takes. True when the stun took. */
export function tase(ctx: SimContext, t: Tase): boolean {
  const took = jolt(ctx, t).took;
  ctx.emit("tase", { soldierId: t.by, targetId: t.targetId, item: t.item, x: t.x, y: t.y, z: t.z, hold: took ? t.hold : 0, probes: t.probes });
  return took;
}

/** The `stun` payload: the probes struck a body (`at.body`) — the current goes through it; striking none, nothing. */
export function probesStruck(ctx: SimContext, at: PayloadSource, payload: StunPayload): void {
  const body = at.body;
  if (body === undefined || body < 0) return;
  // The way the probes flew: from their shooter to the body (its surface's normal when the shooter is gone).
  const from = ctx.world.soldier(at.owner);
  const angle = from ? smath.atan2(at.y - from.y, at.x - from.x) : smath.atan2(-(at.ny ?? 0), -(at.nx ?? 1));
  tase(ctx, { targetId: body, by: at.owner, item: at.item, x: at.x, y: at.y, z: at.z, angle, damage: payload.damage, damageType: payload.damageType, hold: payload.hold, byId: at.id, probes: true });
}
