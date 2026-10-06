/**
 * A Capture the Flag bot's place in its team (sim/ctf/bot-brain.ts; the mind is sim/ctf/bot-types.ts): its role, made
 * with its mind each life, and what the flags call it to do now.
 *
 * - **The role**: a new mind defends while its team has fewer living defenders than it wants (`CTF_BOTS.defend` of
 *   its players, at least one in a team of two or more — and, a team of bots alone, at least one attacker), else
 *   attacks. Roles hold from one life to the next: the dead's place is taken by the next to come back.
 * - **The task** (TASK), from what everyone knows of both flags (the flags are everyone's: sim/interest/kinds.ts):
 *   carrying the enemy's flag, it runs home — or waits on its base while its own is away; its own flag lying, the
 *   nearest of its team (and whoever is near) return it; a team mate carrying, the nearest attacker escorts him; its
 *   own flag taken, the defenders hunt the taker (and some of the attackers — all of them while their team holds the
 *   enemy's flag: it cannot score until its own is back); else its role.
 * - **News** — a task the flags call it to — is acted on after its difficulty's `decide` (sim/bot-difficulty.ts), as
 *   Strike's bots act on theirs; its own doings (it took the flag, a flag of its own at its feet) at once.
 *
 * Only what its side may know is read: the flags, its own team, the team's sightings.
 */
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import { difficultyOf } from "../bot-difficulty";
import type { SimContext } from "../context";
import { botRange } from "../random";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";
import { CTF_BOTS, createCtfMind, ROLE, TASK, type CtfMind } from "./bot-types";
import { flagOfTeam, flagsIn } from "./flag";
import type { CtfState, FlagEntity } from "./types";
import { FLAG_STATE } from "./types";

/** A soldier of team `team` that counts for the flags: a player (something summoned is nobody's team mate). */
const playerOf = (team: number) => (o: Soldier): boolean => o.team === team && o.summon === null;

/** The living bots of team `team` with a mind of match `match`, in roster order. */
export function botsOf(ctx: SimContext, team: number, match: number): Soldier[] {
  return ctx.state.soldiers.filter((o) => playerOf(team)(o) && o.alive && o.bot?.ctf?.match === match);
}

/** The flag of `s`'s enemies (the first hostile team's that has one), if any. */
export function enemyFlag(ctx: SimContext, s: Soldier): FlagEntity | undefined {
  return flagsIn(ctx).find((e) => hostile(ctx.state, s, e));
}

/** Bot `s`'s mind for this match of `st`: made now (its role: see the header) if it has none. */
export function mindOf(ctx: SimContext, st: Readonly<CtfState>, s: Soldier, b: BotBrain): CtfMind {
  if (b.ctf && b.ctf.match === st.match) return b.ctf;
  const mates = ctx.state.soldiers.filter(playerOf(s.team));
  const bots = mates.filter((o) => o.bot !== null).length;
  let want = mates.length >= 2 ? Math.max(CTF_BOTS.fewestDefenders, Math.round(mates.length * CTF_BOTS.defend)) : 0;
  // (A team of bots alone keeps one to attack; beside a player — who goes for the flag — they may all hold.)
  want = Math.min(want, bots - (bots === mates.length && bots > 1 ? 1 : 0));
  const defending = botsOf(ctx, s.team, st.match).filter((o) => o !== s && o.bot!.ctf!.role === ROLE.Defend).length;
  b.ctf = createCtfMind(st.match, defending < want ? ROLE.Defend : ROLE.Attack);
  return b.ctf;
}

/** Is `s` one of those its own flag, lying at `own`, calls back: within `returnNear` m of it, or one of its team's nearest? */
function returns(ctx: SimContext, st: Readonly<CtfState>, s: Soldier, own: FlagEntity): boolean {
  const d = (o: Soldier): number => smath.hypot(o.x - own.x, o.y - own.y);
  if (d(s) <= CTF_BOTS.returnNear) return true;
  const near = botsOf(ctx, s.team, st.match)
    .filter((o) => o.bot!.ctf!.task !== TASK.Carry && o.bot!.ctf!.task !== TASK.Wait)
    .sort((a, b) => d(a) - d(b) || a.id - b.id);
  return near.slice(0, CTF_BOTS.returners).includes(s);
}

/** The bot of team `team` that escorts carrier `carrier`: its nearest living attacker (anyone, if none attacks), or -1. */
export function escortOf(ctx: SimContext, st: Readonly<CtfState>, team: number, carrier: number): number {
  const c = ctx.state.soldiers.find((o) => o.id === carrier);
  if (!c) return -1;
  const mates = botsOf(ctx, team, st.match).filter((o) => o.id !== carrier);
  const attackers = mates.filter((o) => o.bot!.ctf!.role === ROLE.Attack);
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of attackers.length > 0 ? attackers : mates) {
    const d = smath.hypot(o.x - c.x, o.y - c.y);
    if (d < bestD) {
      best = o.id;
      bestD = d;
    }
  }
  return best;
}

/** Is attacker `s` among the share of its team's attackers that hunts the taker (the first by id)? */
function hunts(ctx: SimContext, st: Readonly<CtfState>, s: Soldier): boolean {
  const attackers = botsOf(ctx, s.team, st.match).filter((o) => o.bot!.ctf!.role === ROLE.Attack);
  const n = Math.ceil(attackers.length * CTF_BOTS.hunt);
  return attackers.slice(0, n).includes(s);
}

/** What the flags call bot `s` to do now (see the header), before the delay news takes. */
export function calledTo(ctx: SimContext, st: Readonly<CtfState>, s: Soldier, m: CtfMind): string {
  const own = flagOfTeam(ctx, s.team);
  const theirs = enemyFlag(ctx, s);
  if (theirs?.carrier === s.id) return own && own.state !== FLAG_STATE.Home ? TASK.Wait : TASK.Carry;
  if (own?.state === FLAG_STATE.Dropped && returns(ctx, st, s, own)) return TASK.Return;
  if (theirs?.state === FLAG_STATE.Carried && escortOf(ctx, st, s.team, theirs.carrier) === s.id) return TASK.Escort;
  if (own?.state === FLAG_STATE.Carried && (m.role === ROLE.Defend || theirs?.state === FLAG_STATE.Carried || hunts(ctx, st, s))) return TASK.Hunt;
  return m.role === ROLE.Defend ? TASK.Defend : TASK.Attack;
}

/** A task that is the bot's own doing, taken up at once: it carries the flag, or its own lies at its feet. */
function atOnce(ctx: SimContext, s: Soldier, task: string): boolean {
  if (task === TASK.Carry || task === TASK.Wait) return true;
  const own = flagOfTeam(ctx, s.team);
  return task === TASK.Return && own !== undefined && smath.hypot(own.x - s.x, own.y - s.y) <= CTF_BOTS.returnNear / 2;
}

/** Bot `s` takes in this tick's news (see the header): its task now. */
export function takeNews(ctx: SimContext, st: Readonly<CtfState>, s: Soldier, m: CtfMind): string {
  const call = calledTo(ctx, st, s, m);
  const now = ctx.state.time;
  if (call === m.task) {
    m.next = "";
    return m.task;
  }
  if (atOnce(ctx, s, call) || (m.next === call && now >= m.nextAt)) return setTask(m, call);
  if (m.next !== call) {
    const o = difficultyOf(ctx.state.rules, s).objective;
    m.next = call;
    m.nextAt = now + botRange(ctx.state, o.decide[0], o.decide[1]);
  }
  return m.task;
}

/** The mind turns to `task`: a fresh run (its way point, its leg drawn anew). */
function setTask(m: CtfMind, task: string): string {
  m.task = task;
  m.next = "";
  m.legX = -1;
  m.legY = -1;
  m.skip = 0;
  return task;
}
