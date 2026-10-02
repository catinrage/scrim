/**
 * Pulses (the `pulse` entity kind; docs/plan/milestones/arcana.md "the pulse event"): a wave with a speed and a reach
 * that marks what it passes. Sound made visible, and made to see with: its front runs out from where it was made at
 * its `speed` (m/s) until it has gone its `reach` (m), **through whatever stands in its way** — a wall hides a body
 * from an eye, not from a sound that fills the place —, and every living soldier hostile to its maker that the front
 * passes takes its `status` for `hold` s, dosed by its maker: `spotted`, so the maker's side's sight has him
 * (sim/team-sight.ts: the radar's blip, a ping that rides him) for that long and no longer.
 *
 * It reveals where, never more: the mark is the status's own, and an `echo` says where the front found him — for its
 * maker's side alone (as a ping is: sim/pings.ts `pingSeenBy`).
 *
 * Whatever makes one says its numbers (`PulseDef`: an item's `pulse` action — sim/items/pulse.ts —, later a building)
 * and calls `startPulse`; the record carries them, so nothing here names what made it. `pulse` announces a wave,
 * `echo` each enemy it passes; it is gone (`entityEnd` "spent") once its front has run its reach.
 *
 * The front passes a soldier in the tick it reaches him: where he stands then, at most PULSE.band behind it (what a
 * tick's run and the front's own step can put between them). One who walks into ground the front has left is not
 * marked. Deterministic: soldiers in roster order, no dice.
 */
import * as smath from "../core/smath";
import type { SimContext } from "./context";
import { applyStatus } from "./damage/status";
import type { ItemId, PulseDef, StatusId } from "./items/types";
import { hostile } from "./teams/teams";
import { TICK_DT } from "./types";
import { PHASE, type Entity, type EntityKindDef } from "./world/entity";
import type { Known } from "./known";

export const PULSE = {
  /** m behind its front a soldier still counts as passed this tick (a tick of the front's run and of his own). */
  band: 0.35,
} as const;

/** A wave in the world: where it was made (x, y, z), whose (`owner`, `team`), and how far its front has run. */
export interface PulseEntity extends Entity {
  /** What made it (an item: its look and its sound). */
  item: ItemId;
  /** Its numbers, as its maker's definition gave them (`PulseDef`): its `mark` the status its front leaves (an entity's `status` is the statuses it wears). */
  speed: number;
  reach: number;
  mark: StatusId;
  hold: number;
  /** m its front has run out so far. */
  radius: number;
  /** The soldiers its front has passed, in the order it passed them. */
  touched: number[];
}

/** What starts a wave: where, whose, what made it, and its numbers. */
export interface PulseStart {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly owner: number;
  readonly team: number;
  readonly item: ItemId;
  readonly wave: PulseDef;
  /** The mount it was made from (an event's `mountId`), when it was one. */
  readonly mountId?: number;
}

export const PULSE_KIND: EntityKindDef<PulseEntity> = {
  id: "pulse",
  // With what is deployed, before the statuses tick: a mark dosed this tick is counted down from this tick.
  phase: PHASE.Deployed,
  layers: 0,
  extent: () => 0,
  interpolate: false,
  roundScoped: true,
  step: stepPulse,
};

/** A wave leaves `at`: its entity (its one factory), announced by `pulse`. */
export function startPulse(ctx: SimContext, at: PulseStart): PulseEntity {
  const w = at.wave;
  const e = ctx.world.spawn(PULSE_KIND, { x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, angle: 0, owner: at.owner, team: at.team, item: at.item, speed: w.speed, reach: w.reach, mark: w.status, hold: w.hold, radius: 0, touched: [] });
  ctx.emit("pulse", { sourceId: e.id, soldierId: at.owner, item: at.item, x: at.x, y: at.y, z: at.z, speed: w.speed, reach: w.reach, ...(at.mountId !== undefined && at.mountId >= 0 ? { mountId: at.mountId } : {}) });
  return e;
}

/** How far the front of `e` has run (m). */
export const frontOf = (e: Readonly<Known<PulseEntity>>): number => e.radius;

/** One tick of a wave: its front runs on, marks whom it passes, and is gone at its reach. */
function stepPulse(ctx: SimContext, e: PulseEntity): void {
  const was = e.radius;
  e.radius = Math.min(e.reach, was + e.speed * TICK_DT);
  const st = ctx.state;
  const maker = { id: e.owner, team: e.team };
  for (const s of st.soldiers) {
    if (!s.alive || s.id === e.owner || !hostile(st, maker, s) || e.touched.includes(s.id)) continue;
    const d = smath.hypot(s.x - e.x, s.y - e.y);
    // Passed this tick: within its front now, and not left behind by it before (he came in behind the front: unmarked).
    if (d > e.radius || d <= was - PULSE.band) continue;
    e.touched.push(s.id);
    applyStatus(ctx, s, e.mark, 1, { source: e.item, by: e.owner, hold: e.hold, fromX: e.x, fromY: e.y });
    ctx.emit("echo", { sourceId: e.id, soldierId: e.owner, team: e.team, item: e.item, targetId: s.id, x: s.x, y: s.y, hold: e.hold });
  }
  if (e.radius >= e.reach) ctx.world.remove(e, "spent");
}
