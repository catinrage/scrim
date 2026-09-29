/**
 * Assists (the playtest round, ROADMAP Phase 0b; CS2's rules), in every game
 * mode. Each soldier keeps a damage ledger for its present life
 * (`Soldier.ledger`, emptied at every spawn and at death): who of its
 * enemies took how many hit points off it (a friend's stray rounds and its
 * own grenades do not count), and when each last dosed it with a status that
 * earns an assist (`StatusDef.assist`: the flashbang's solid whiteout).
 *
 * When an enemy kills it, one assist goes to the other enemy who took the
 * most off it, if that is more than 40 (ASSIST.damage: 41 or more; a tie to
 * whoever hit first). Failing that, a flash assist goes to whoever dosed the
 * whiteout it is still in (the victim at the kill holds at least the
 * status's `assist` amount: the latest of those doses). Never the killer; a
 * teamkill, a suicide or a death to the world gives none. The mode credits
 * it (`Soldier.assists`, sim/teams/mode-sandbox.ts `scoreEnemyKill`); the
 * `death` event names the assister (`assisterId`, `flashAssist`).
 *
 * Plain data, no dice: the same blows give the same assists.
 */
import { STATUSES } from "./content";
import type { SimContext } from "./context";
import type { Soldier } from "./state";
import { hostile } from "./teams/teams";

export const ASSIST = {
  /** Hit points (41: "more than 40") an enemy must take off a victim someone else kills, for an assist. */
  damage: 41,
} as const;

/** One enemy's part in a soldier's present life (`Soldier.ledger`). Every field is always present. */
export interface Contribution {
  /** The enemy soldier. */
  by: number;
  /** Hit points it took off this life. */
  damage: number;
  /** When it last dosed a solid assist-earning status (a flash's whiteout) on it (sim time, s; -1: never). */
  dosedAt: number;
}

/** Who helped kill a soldier, and how: by damage, or by a flash (a solid whiteout the victim died in). */
export interface Assist {
  readonly id: number;
  readonly flash: boolean;
}

/** `by`'s line in `s`'s ledger, made on its first contribution (the ledger is in the order enemies first joined in). */
function lineOf(s: Soldier, by: number): Contribution {
  let c = s.ledger.find((x) => x.by === by);
  if (!c) {
    c = { by, damage: 0, dosedAt: -1 };
    s.ledger.push(c);
  }
  return c;
}

/** `by`, a soldier in the roster, is an enemy of `s` (only an enemy's part counts). */
function enemyOf(ctx: SimContext, s: Soldier, by: number): boolean {
  if (by < 0 || by === s.id) return false;
  const o = ctx.state.soldiers.find((x) => x.id === by);
  return !!o && hostile(ctx.state, o, s);
}

/** A blow took `hp` hit points off soldier `s`: its attacker's part, when an enemy's (sim/damage/damage.ts). */
export function noteDamage(ctx: SimContext, s: Soldier, by: number, hp: number): void {
  if (hp > 0 && enemyOf(ctx, s, by)) lineOf(s, by).damage += hp;
}

/** Status `id` was dosed on soldier `s` by `by`, `amount` of it: a solid dose of one that earns assists is noted (sim/damage/status.ts). */
export function noteDose(ctx: SimContext, s: Soldier, id: string, amount: number, by: number): void {
  const solid = STATUSES.get(id).assist;
  if (solid !== undefined && amount >= solid && enemyOf(ctx, s, by)) lineOf(s, by).dosedAt = ctx.state.time;
}

/** The victim is still in a solid dose of an assist-earning status (a flash's whiteout). */
function stillDosed(s: Soldier): boolean {
  return s.status.some((inst) => {
    const solid = STATUSES.get(inst.id).assist;
    return solid !== undefined && inst.amount >= solid;
  });
}

/**
 * Who assisted in `killerId`'s kill of `victim` (null: nobody — or a teamkill, a suicide, a death to the world): the
 * other enemy who took the most off it (ASSIST.damage or more), else whoever dosed the solid whiteout it died in —
 * the latest such dose, if that was not the killer's own.
 */
export function assistOf(ctx: SimContext, victim: Soldier, killerId: number): Assist | null {
  if (!enemyOf(ctx, victim, killerId)) return null;
  const lines = victim.ledger.filter((c) => enemyOf(ctx, victim, c.by));
  let best: Contribution | null = null;
  for (const c of lines) if (c.by !== killerId && c.damage >= ASSIST.damage && (!best || c.damage > best.damage)) best = c;
  if (best) return { id: best.by, flash: false };
  if (!stillDosed(victim)) return null;
  let latest: Contribution | null = null;
  for (const c of lines) if (c.dosedAt >= 0 && (!latest || c.dosedAt > latest.dosedAt)) latest = c;
  return latest && latest.by !== killerId ? { id: latest.by, flash: true } : null;
}

/** A new life (a spawn) or its end (a death): nobody has a part in it yet. */
export function clearLedger(s: Soldier): void {
  s.ledger = [];
}
