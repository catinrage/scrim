/**
 * Health that comes back by itself (the owner, 2026-10-07: "an option to auto-heal when not taking damage, like COD"):
 * a rule of the match (`SimRules.regen`, off by default; offered by the match-rules registry, sim/match-rules/). Each
 * tick, in the status phase after the statuses have ticked, a living soldier that has taken no damage for `regenDelay`
 * seconds — its last blow (`lastHit`), and nothing that hurts it while it lasts (a status with `damage`: bleeding,
 * burning, gas) — and is under `regenCap` of its body's hit points gets `regenRate` points a second back, in whole points
 * every REGEN.pulse seconds (the fraction carried), through the one heal path (sim/damage/heal.ts: its hooks, the
 * `heal` event), never past the cap.
 *
 * While it climbs it carries the `recovering` status (content/statuses.ts): a mark the HUD shows (its health bar
 * filling), whose instance keeps the pulse and the fraction; the next blow, a bleed or a burn, or the cap reached ends
 * it (`statusEnd`: "hurt", "full"). Deterministic: the tick, the rules and the soldier; no randomness drawn. A client's
 * prediction of its own soldier runs the same step (sim/predict.ts).
 */
import { STATUSES } from "../content";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { actorOf } from "../teams/actors";
import { TICK_DT } from "../types";
import { heal } from "./heal";
import { applyStatus, endStatus, statusOf } from "./status";
import type { StatusInstance } from "./types";

export const REGEN = {
  /** The mark it carries while it climbs (STATUSES). */
  status: "recovering",
  /** Seconds between two heals (whole points each, the fraction carried). */
  pulse: 0.25,
  /** What the `heal` event says healed it. */
  source: "regen",
  /** How long the mark holds past the last tick that kept it up (s): it is kept up every tick. */
  hold: 0.25,
} as const;

/** Seconds soldier `s` has gone unhurt (Infinity: never hurt). */
export const calmFor = (ctx: Pick<SimContext, "state">, s: Readonly<Pick<Soldier, "lastHit">>): number => (s.lastHit ? (ctx.state.tick - s.lastHit.tick) * TICK_DT : Infinity);

/** Something it carries hurts it while it lasts (bleeding, burning, gas …). */
const hurting = (s: Readonly<Soldier>): boolean => s.status.some((inst) => STATUSES.get(inst.id).damage !== undefined);

/** The most the rules let it climb to: `regenCap` of its body's hit points, in whole points. */
export const regenTop = (ctx: Pick<SimContext, "state">, s: Readonly<Soldier>): number => Math.floor(actorOf(s).hp * Math.min(1, Math.max(0, ctx.state.rules.regenCap)) + 1e-9);

/** One tick of soldier `s`'s regeneration (see the header): the status phase's, for each; a prediction's, for its own. */
export function regenOf(ctx: SimContext, s: Soldier): void {
  const rules = ctx.state.rules;
  if (!rules.regen || !s.alive) return;
  const mark = statusOf(s, REGEN.status);
  const top = regenTop(ctx, s);
  const full = s.hp >= top;
  if (full || rules.regenRate <= 0 || hurting(s) || calmFor(ctx, s) < rules.regenDelay) {
    if (mark) endStatus(ctx, s, REGEN.status, full ? "full" : "hurt");
    return;
  }
  let inst: StatusInstance | null = mark ?? null;
  if (inst) inst.hold = Math.max(inst.hold, REGEN.hold);
  else {
    inst = applyStatus(ctx, s, REGEN.status, 1, { source: REGEN.source, by: -1, hold: REGEN.hold });
    if (!inst) return;
    // Its first points come a pulse after it starts.
    inst.pulse = REGEN.pulse;
    inst.carry = 0;
  }
  inst.pulse -= TICK_DT;
  if (inst.pulse > 1e-9) return;
  inst.pulse += REGEN.pulse;
  const owed = rules.regenRate * REGEN.pulse + inst.carry;
  const points = Math.floor(owed + 1e-9);
  inst.carry = Math.max(0, owed - points);
  const give = Math.min(points, top - s.hp);
  if (give > 0) heal(ctx, s.id, give, REGEN.source);
}

/** The regeneration's step: every soldier's, in roster order (the status phase's, after the statuses). */
export function stepRegen(ctx: SimContext): void {
  if (!ctx.state.rules.regen) return;
  for (const s of ctx.state.soldiers) regenOf(ctx, s);
}
