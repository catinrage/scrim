/**
 * Status effects (docs/design/foundation.md §3.4, F2): lasting effects that
 * live in the state as plain records on their bearer (`Soldier.status`; an
 * entity whose kind has a `status` list), defined as content (STATUSES) and
 * ticked once a tick in the status phase (`stepStatuses`).
 *
 * A dose (`applyStatus`) of `amount` holds at full for `hold` s — by default
 * the definition's hold × the amount — then fades by `decay` a second; a new
 * dose meets a running one by the definition's stack rule (max, add or
 * refresh). The readers ask for an amount (`statusAmount`; `blindness`,
 * `blindHold` for the flashbang's whiteout).
 */
import { STATUSES } from "../content";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import type { StatusId, StatusInstance } from "./types";

/** A flashbang's whiteout (content/statuses.ts). */
export const BLINDED = "blinded";

/** What carries statuses: a soldier, or an entity whose kind has a `status` list. */
export interface StatusBearer {
  readonly id: number;
  status: StatusInstance[];
}

/** Who and what gave a dose, and its hold when not the definition's (s). */
export interface Dose {
  readonly source: string;
  readonly by: number;
  readonly hold?: number;
}

/** The bearer's running status `id`, if any. */
export function statusOf(bearer: Readonly<StatusBearer>, id: StatusId): StatusInstance | undefined {
  for (const inst of bearer.status) if (inst.id === id) return inst;
  return undefined;
}

/** How much of status `id` the bearer has now (0: none). */
export const statusAmount = (bearer: Readonly<StatusBearer>, id: StatusId): number => statusOf(bearer, id)?.amount ?? 0;

/** A soldier's flash whiteout, 0..1 (the `blinded` status). */
export const blindness = (s: Readonly<Soldier>): number => statusAmount(s, BLINDED);

/** Seconds the whiteout still holds at full before it fades. */
export const blindHold = (s: Readonly<Soldier>): number => statusOf(s, BLINDED)?.hold ?? 0;

/**
 * Dose `bearer` with `amount` of status `id`, held `dose.hold` s (default:
 * the definition's hold × amount), met with a running one by the
 * definition's stack rule; it credits `dose.by` from now on. The instance, or
 * null when there is nothing to give.
 */
export function applyStatus(_ctx: SimContext, bearer: StatusBearer, id: StatusId, amount: number, dose: Dose): StatusInstance | null {
  const def = STATUSES.get(id);
  if (!(amount > 0)) return null;
  const hold = dose.hold ?? amount * def.hold;
  let inst = statusOf(bearer, id);
  if (!inst) {
    inst = { id, amount: 0, hold: 0, source: dose.source, by: dose.by, pulse: 0, carry: 0 };
    bearer.status.push(inst);
  }
  const dosed = Math.min(def.maxAmount, amount);
  switch (def.stack) {
    case "max":
      inst.amount = Math.max(inst.amount, dosed);
      inst.hold = Math.max(inst.hold, hold);
      break;
    case "add":
      inst.amount = Math.min(def.maxAmount, inst.amount + dosed);
      inst.hold = Math.max(inst.hold, hold);
      break;
    case "refresh":
      inst.amount = dosed;
      inst.hold = hold;
      break;
  }
  inst.source = dose.source;
  inst.by = dose.by;
  return inst;
}

/** Every status off (a respawn: a fresh body). */
export function clearStatuses(bearer: StatusBearer): void {
  bearer.status.length = 0;
}

/**
 * The status phase: each bearer's statuses tick — soldiers in roster order
 * (the fallen too: what they keep fades while they are down), then entities
 * with statuses in id order. A status holds, then fades; at 0 it ends.
 */
export function stepStatuses(ctx: SimContext): void {
  for (const s of ctx.state.soldiers) if (s.status.length > 0) tickBearer(s);
  for (const e of ctx.state.entities) {
    const bearer = e as unknown as Partial<StatusBearer>;
    if (!e.dead && bearer.status && bearer.status.length > 0) tickBearer(bearer as StatusBearer);
  }
}

function tickBearer(bearer: StatusBearer): void {
  const list = bearer.status;
  for (let i = 0; i < list.length; ) {
    const inst = list[i]!;
    tick(inst, TICK_DT);
    if (inst.amount > 0) i++;
    else list.splice(i, 1);
  }
}

/** One tick of one status: it holds, then fades (a decay of 0 ends it as the hold does). */
function tick(inst: StatusInstance, dt: number): void {
  if (inst.hold > 0) {
    inst.hold = Math.max(0, inst.hold - dt);
    return;
  }
  const decay = STATUSES.get(inst.id).decay;
  if (inst.amount > 0) inst.amount = decay > 0 ? Math.max(0, inst.amount - decay * dt) : 0;
}
