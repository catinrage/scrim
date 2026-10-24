/**
 * Status effects (docs/design/foundation.md §3.4, F2): lasting effects that
 * live in the state as plain records on their bearer (`Soldier.status`; an
 * entity whose kind has a `status` list), defined as content (STATUSES) and
 * ticked once a tick in the status phase (sim/damage/status-phase.ts).
 *
 * A dose (`applyStatus`) of `amount` holds at full for `hold` s — by default
 * the definition's hold × the amount — then fades by `decay` a second; a new
 * dose meets a running one by the definition's stack rule (max, add or
 * refresh). Each dose emits `status`; an end, `statusEnd`.
 *
 * The readers ask for an amount (`statusAmount`; `blindness`, `blindHold`,
 * `deafness`) or a modifier (`statusMod`: speed for movement, accuracy for
 * the spread cone, turn and hearing for bots) — the product over every
 * status, each scaled by its amount, exactly 1 with none; the damage path
 * asks how they scale a blow (`damageScale`: soaked and a current).
 */
import type { SoldierTune, Tunable } from "../scripts/tune";
import { noteDose } from "../assists";
import { STATUSES } from "../content";
import { mayWrite, type SimContext } from "../context";
import { doseScale, statusBlocked } from "../items/passives";
import { guardRefuses } from "../spawn-guard";
import { armourOf } from "../armour/worn";
import type { StatusId, StatusInstance, StatusMods } from "./types";
import type { KnownSoldier } from "../known";
import { askStatus } from "../hooks/harm";

/** A flashbang's light: the whiteout (content/statuses.ts). */
export const BLINDED = "blinded";
/** A bang close by: ringing ears, muffled hearing. */
export const DEAFENED = "deafened";
/** Knocked silly for a moment. */
export const DAZED = "dazed";
/** Tased (Phase 4: the taser): held down on its knees, convulsing (content/statuses.ts). */
export const STUNNED = "stunned";

/** What carries statuses: a soldier, or an entity whose kind has a `status` list. */
export interface StatusBearer {
  readonly id: number;
  status: StatusInstance[];
}

/** Who and what gave a dose, its hold when not the definition's (s), and where it came from (the `status` event). */
export interface Dose {
  readonly source: string;
  readonly by: number;
  readonly hold?: number;
  readonly fromX?: number;
  readonly fromY?: number;
}

/** The bearer's running status `id`, if any. */
export function statusOf(bearer: Readonly<StatusBearer>, id: StatusId): StatusInstance | undefined {
  for (const inst of bearer.status) if (inst.id === id) return inst;
  return undefined;
}

/** How much of status `id` the bearer has now (0: none). */
export const statusAmount = (bearer: Readonly<StatusBearer>, id: StatusId): number => statusOf(bearer, id)?.amount ?? 0;

/** A soldier's flash whiteout, 0..1 (the `blinded` status). */
export const blindness = (s: Readonly<KnownSoldier>): number => statusAmount(s, BLINDED);

/** Seconds the whiteout still holds at full before it fades. */
export const blindHold = (s: Readonly<KnownSoldier>): number => statusOf(s, BLINDED)?.hold ?? 0;

/** How deaf a bang left a soldier, 0..1 (the `deafened` status): the ringing and the muffle. */
export const deafness = (s: Readonly<KnownSoldier>): number => statusAmount(s, DEAFENED);

/** A status the bearer carries keeps doses of status `id` off (its `blocks`: a stun while stunned, or numb after one). */
export function resists(bearer: Readonly<StatusBearer>, id: StatusId): boolean {
  for (const inst of bearer.status) if (STATUSES.get(inst.id).blocks?.includes(id)) return true;
  return false;
}

/** A status holds the bearer now (its `holds`: a taser's stun): it neither moves, turns nor uses its hands. */
export function isHeld(bearer: Readonly<StatusBearer>): boolean {
  for (const inst of bearer.status) if (STATUSES.get(inst.id).holds === true && inst.amount > 0) return true;
  return false;
}

/** A status keeps the bearer's hands from attacking now (its `disarms`: a round's freeze): Fire, Alt and the gadget do nothing. */
export function isDisarmed(bearer: Readonly<StatusBearer>): boolean {
  for (const inst of bearer.status) if (STATUSES.get(inst.id).disarms === true && inst.amount > 0) return true;
  return false;
}

/** A status knocks the bearer out now (its `senseless`: a sap's takedown): its mind, a guard's, does nothing. */
export function isSenseless(bearer: Readonly<StatusBearer>): boolean {
  for (const inst of bearer.status) if (STATUSES.get(inst.id).senseless === true && inst.amount > 0) return true;
  return false;
}

/** What holds the bearer holds it as it stands (`rigid`: frozen in ice), not on its knees (a stun). */
export function heldRigid(bearer: Readonly<StatusBearer>): boolean {
  for (const inst of bearer.status) {
    const def = STATUSES.get(inst.id);
    if (def.holds === true && def.rigid === true && inst.amount > 0) return true;
  }
  return false;
}

/** A dose of status `id` would take on the bearer now: nothing it carries or wears keeps it off. */
export const canTake = (bearer: Readonly<StatusBearer>, id: StatusId): boolean => !resists(bearer, id) && !statusBlocked(bearer, STATUSES.get(id));

/**
 * The bearer's modifier `key` now: the product over its statuses of each
 * one's mod scaled by its amount (1 + (m − 1) × min(amount, 1)), and the
 * body armour it wears (its `mods`, whole: sim/armour/types.ts). Exactly 1
 * with no status and no armour that has that mod — so every reader is
 * unchanged then.
 */
export function statusMod(bearer: Readonly<StatusBearer>, key: keyof StatusMods): number {
  let m = 1;
  for (const inst of bearer.status) {
    const mod = STATUSES.get(inst.id).mods?.[key];
    if (mod !== undefined) m *= 1 + (mod - 1) * Math.min(1, inst.amount);
  }
  const worn = armourOf(bearer)?.mods?.[key];
  const out = worn === undefined ? m : m * worn;
  // A script's tuning of the bearer (sim/scripts/tune.ts): one product more, none when it has none.
  const tuned = (bearer as Tunable).tune?.[key as keyof SoldierTune];
  return tuned === undefined ? out : out * tuned;
}

/**
 * How the bearer's statuses scale a blow of `type` it takes (their `scale`: soaked doubles a current's): the product
 * over its statuses of each one's scale for that type, by its amount (1 + (k − 1) × min(amount, 1)). Exactly 1 with
 * no status that scales that type — so every blow lands as it did.
 */
export function damageScale(bearer: Readonly<StatusBearer>, type: string): number {
  let m = 1;
  for (const inst of bearer.status) {
    const k = STATUSES.get(inst.id).scale?.[type];
    if (k !== undefined) m *= 1 + (k - 1) * Math.min(1, inst.amount);
  }
  return m;
}

/**
 * Dose `bearer` with `amount` of status `id`, held `dose.hold` s (default:
 * the definition's hold × amount), met with a running one by the
 * definition's stack rule; it credits `dose.by` from now on. Emits `status`.
 * What a soldier wears switched on may keep it off (a gas mask: the status's
 * `blockedBy`) or scale the amount (night vision's `doses`). The instance, or
 * null when there is nothing to give.
 */
export function applyStatus(ctx: SimContext, bearer: StatusBearer, id: StatusId, amount: number, dose: Dose): StatusInstance | null {
  const def = STATUSES.get(id);
  if (!(amount > 0)) return null;
  // A prediction doses its own soldier alone (sim/predict.ts): what it would do to anyone else is the server's to say.
  if (!mayWrite(ctx, bearer.id)) return null;
  // What it wears on may keep the status off (a gas mask) or scale the dose (night vision): sim/items/passives.ts.
  if (statusBlocked(bearer, def)) return null;
  // A status it carries may keep it off (a stun while stunned, or numb after one: `blocks`).
  if (resists(bearer, id)) return null;
  // Spawn protection keeps off what hurts or holds (sim/spawn-guard.ts).
  if (guardRefuses(bearer, def)) return null;
  const scale = doseScale(bearer, id);
  if (scale !== 1) amount *= scale;
  // A dose scaled by what is worn holds as much longer too (night vision: a flash's whiteout 1.6× as deep and as long).
  let hold = dose.hold !== undefined ? dose.hold * scale : amount * def.hold;
  // The dose's hooks may make it more or less, or keep it off (sim/hooks/harm.ts).
  if (ctx.hooks.statusApply.size > 0) {
    const asked = askStatus(ctx, ctx.hooks.statusApply, { targetId: bearer.id, status: id, amount, hold, source: dose.source, by: dose.by });
    if (!asked || !(asked.amount > 0)) return null;
    amount = asked.amount;
    hold = asked.hold;
  }
  let inst = statusOf(bearer, id);
  if (!inst) {
    // Its damage (or healing) comes a pulse after it starts.
    inst = { id, amount: 0, hold: 0, source: dose.source, by: dose.by, pulse: def.damage?.pulse ?? def.heal?.pulse ?? 0, carry: 0 };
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
  // A solid dose of one that earns an assist (a flash's whiteout) on a soldier: its doser's part (sim/assists.ts).
  if (def.assist !== undefined) {
    const s = ctx.state.soldiers.find((o) => o === bearer);
    if (s) noteDose(ctx, s, id, dosed, dose.by);
  }
  ctx.emit("status", {
    targetId: bearer.id,
    status: id,
    amount: inst.amount,
    hold: inst.hold,
    source: dose.source,
    by: dose.by,
    ...(dose.fromX !== undefined && dose.fromY !== undefined ? { fromX: dose.fromX, fromY: dose.fromY } : {}),
  });
  // What it puts an end to (frost: a fire on the bearer — the statuses its tag cleanses).
  if (def.cleanses !== undefined) cleanse(ctx, bearer, def.cleanses);
  return inst;
}

/**
 * The bearer's running status `id` holds at least `seconds` more from now (a stun kept on while hands are on him:
 * sim/items/restrain.ts). No dose, no event: it has the status already, and what blocks a new dose of it does not
 * stand in the way. False if it has none.
 */
export function holdStatus(bearer: StatusBearer, id: StatusId, seconds: number): boolean {
  const inst = statusOf(bearer, id);
  if (!inst || inst.amount <= 0) return false;
  inst.hold = Math.max(inst.hold, seconds);
  return true;
}

/** End the bearer's status `id` now (`reason`: "cleansed" …); false if it had none. Emits `statusEnd`. */
export function endStatus(ctx: SimContext, bearer: StatusBearer, id: StatusId, reason: string): boolean {
  const i = bearer.status.findIndex((inst) => inst.id === id);
  if (i < 0) return false;
  bearer.status = bearer.status.filter((_, k) => k !== i);
  ctx.emit("statusEnd", { targetId: bearer.id, status: id, reason });
  return true;
}

/** End every status that `tag` cleanses (a bandage: "bandage", a medkit: "medkit"). How many ended. */
export function cleanse(ctx: SimContext, bearer: StatusBearer, tag: string): number {
  const ending = bearer.status.filter((inst) => STATUSES.get(inst.id).cleansedBy.includes(tag));
  for (const inst of ending) endStatus(ctx, bearer, inst.id, "cleansed");
  return ending.length;
}

/**
 * Its bearer died: what does not outlast death ends (burning, bleeding …);
 * what does stays and fades while it is down (the whiteout, the ringing).
 * A new list, so a status phase ticking the old one stops (the tick checks).
 */
export function endStatusesAtDeath(ctx: SimContext, bearer: StatusBearer): void {
  const ending = bearer.status.filter((inst) => !STATUSES.get(inst.id).keepOnDeath);
  if (ending.length === 0) return;
  bearer.status = bearer.status.filter((inst) => STATUSES.get(inst.id).keepOnDeath);
  for (const inst of ending) ctx.emit("statusEnd", { targetId: bearer.id, status: inst.id, reason: "death" });
}

/** Every status off at once, silently (a respawn: a fresh body; its `spawn` says so). */
export function clearStatuses(bearer: StatusBearer): void {
  bearer.status = [];
}
