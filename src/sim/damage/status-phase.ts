/**
 * The status phase (docs/design/foundation.md §3.3, §3.4): once a tick,
 * after the dummies and before the projectiles, every status effect ticks —
 * the soldiers' in roster order (the fallen too: what they keep fades while
 * they are down), then any entity's with a status list, in id order.
 *
 * A status holds at full while its hold lasts, then fades by its decay a
 * second (a decay of 0 ends it as the hold does); at 0 it ends (`statusEnd`
 * "faded"). One that deals damage does so in whole points every `pulse`
 * seconds while it lasts — perSecond × pulse × amount, the fraction carried
 * to the next pulse — through `applyDamage` (hooks, resistance, armour),
 * credited to whoever dosed it, as its own damage type, from its source. One
 * that heals (a heal over time, P3c's `mending`) gives its whole points back
 * the same way, through `heal`. One that leaves another behind as it fades
 * (`then`: a stun leaves its bearer numb) doses it once the bearer's
 * statuses have ticked. One whose light sears (`sears`: a spirit's orb) burns
 * the darkness round its bearer every tick it lasts.
 */
import { sear, searsNow } from "../areas/swallow";
import { STATUSES } from "../content";
import type { SimContext } from "../context";
import { TICK_DT } from "../types";
import { applyDamage } from "./damage";
import { heal } from "./heal";
import { applyStatus, type StatusBearer } from "./status";
import type { StatusInstance } from "./types";
import { askExpire } from "../hooks/harm";

/** A bearer as the phase sees it: where it is and which way it faces (a status's blow travels back from its front). */
export interface Placed extends StatusBearer {
  readonly x: number;
  readonly y: number;
}

/** Height a status's blow lands at (m): the torso. */
const TORSO_Z = 1;

/** The status phase: every bearer's statuses tick. */
export function stepStatuses(ctx: SimContext): void {
  for (const s of ctx.state.soldiers) if (s.status.length > 0) tickBearer(ctx, s, s.aim);
  for (const e of ctx.state.entities) {
    const bearer = e as unknown as Partial<StatusBearer>;
    if (!e.dead && bearer.status && bearer.status.length > 0) tickBearer(ctx, e as unknown as Placed, e.angle);
  }
}

/** One tick of one bearer's statuses (the phase's, for each; a prediction's, for its own soldier: sim/predict.ts). */
export function tickBearer(ctx: SimContext, bearer: Placed, facing: number): void {
  const list = bearer.status;
  following.length = 0;
  for (let i = 0; i < list.length; ) {
    const inst = list[i]!;
    // One whose light sears (a spirit's orb over its bearer: sim/areas/swallow.ts) burns the darkness round it.
    const sears = STATUSES.get(inst.id).sears;
    if (sears) sear(ctx, { x: bearer.x, y: bearer.y, radius: sears.radius, power: sears.power * Math.min(1, inst.amount), carve: searsNow(ctx, bearer.id, sears.every), item: inst.source, owner: inst.by });
    pulse(ctx, bearer, inst, facing);
    // A pulse that killed it ended what does not outlast death (a new list): the rest waits for next tick.
    if (bearer.status !== list) return;
    const was = inst.amount;
    fade(inst, TICK_DT);
    if (inst.amount > 0) {
      i++;
      continue;
    }
    // Faded out: its hooks may hold it on, at what it had (sim/hooks/harm.ts).
    const more = askExpire(ctx, ctx.hooks.statusExpire, bearer.id, inst.id, TICK_DT);
    if (more > 0) {
      inst.amount = was;
      inst.hold = more;
      i++;
      continue;
    }
    list.splice(i, 1);
    ctx.emit("statusEnd", { targetId: bearer.id, status: inst.id, reason: "faded" });
    // What it leaves behind as it fades (a stun: numb), dosed once every status has ticked.
    if (STATUSES.get(inst.id).then) following.push(inst);
  }
  for (const inst of following) {
    const then = STATUSES.get(inst.id).then!;
    applyStatus(ctx, bearer, then.status, 1, { source: inst.source, by: inst.by, hold: then.hold });
  }
}

/** Statuses that faded this tick and leave another behind (`StatusDef.then`); reused. */
const following: StatusInstance[] = [];

/** Its damage for this tick, if it deals any: a pulse every `pulse` s, in whole points, the fraction carried. */
function pulse(ctx: SimContext, bearer: Placed, inst: StatusInstance, facing: number): void {
  const def = STATUSES.get(inst.id);
  // One that heals (a status heals or hurts, never both: they would share its pulse).
  if (def.heal) {
    mend(ctx, bearer, inst, def.heal);
    return;
  }
  const damage = def.damage;
  if (!damage) return;
  inst.pulse -= TICK_DT;
  if (inst.pulse > 1e-9) return;
  inst.pulse += damage.pulse;
  const owed = damage.perSecond * damage.pulse * inst.amount + inst.carry;
  const points = Math.floor(owed + 1e-9);
  inst.carry = Math.max(0, owed - points);
  if (points <= 0) return;
  const angle = facing + Math.PI;
  applyDamage(ctx, bearer.id, {
    attackerId: inst.by,
    source: inst.source,
    damage: points,
    angle,
    x: bearer.x,
    y: bearer.y,
    z: TORSO_Z,
    type: damage.type,
    penetration: 0,
    byId: -1,
    fromAbove: false,
    pulse: true,
  });
}

/** Its healing for this tick (a heal over time: `mending`): a pulse every `pulse` s, whole points, the fraction carried. */
function mend(ctx: SimContext, bearer: Placed, inst: StatusInstance, rate: { readonly perSecond: number; readonly pulse: number }): void {
  inst.pulse -= TICK_DT;
  if (inst.pulse > 1e-9) return;
  inst.pulse += rate.pulse;
  const owed = rate.perSecond * rate.pulse * inst.amount + inst.carry;
  const points = Math.floor(owed + 1e-9);
  inst.carry = Math.max(0, owed - points);
  if (points > 0) heal(ctx, bearer.id, points, inst.source);
}

/** One tick of its amount: it holds, then fades (a decay of 0 ends it as the hold does). */
function fade(inst: StatusInstance, dt: number): void {
  if (inst.hold > 0) {
    inst.hold = Math.max(0, inst.hold - dt);
    return;
  }
  const decay = STATUSES.get(inst.id).decay;
  if (inst.amount > 0) inst.amount = decay > 0 ? Math.max(0, inst.amount - decay * dt) : 0;
}
