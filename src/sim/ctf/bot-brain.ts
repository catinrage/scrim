/**
 * Capture the Flag's bots (BRAINS "ctf": sim/brains.ts — the mode names it for its bots, sim/teams/mode-ctf.ts): the
 * soldier brain (sim/bots.ts) with the flags laid over it (sim/bot-plan.ts). They see, fight, search and patrol as every
 * soldier does; on top, while a match is played:
 *
 * - **every tick**: the mind for the match (its role: sim/ctf/bot-team.ts) and its task from the flags, as fresh news
 *   allows (its difficulty's `decide`);
 * - **attack**: for the enemy's flag — on its stand, or where it lies — by a way point drawn for the run (the lanes
 *   differ from run to run), then down the way; touched, it is taken;
 * - **carry**: home by the way its team has seen fewest enemies on lately, down the way; on its base with its own flag
 *   home, it scores; its own flag away, it **waits** on its base's ground, watching the way in;
 * - **escort**: the attacker nearest a team mate carrying keeps a few steps behind him, watching back;
 * - **return**: whoever is near its own flag lying — and the nearest two of its team — go and touch it home;
 * - **hunt**: its own flag taken, the defenders (and some attackers; all while their team holds the enemy's flag) chase
 *   the taker, whose flag marker everyone knows — or wait for him on his own base, when they are nearer it than he is;
 * - **defend**: spots round its own stand, watching the way in.
 *
 * Out of a fight the flags come before a gun to man or a vehicle to drive (a bot sent off to an emplacement is a bot
 * out of the game), and before a search — but a defender looks into what it heard near its post; a player's ping
 * comes first, but not before a flag in hand or one's own lying. A capture or a return a step away comes before the
 * fight; an attacker, a carrier and an escort fight on the run (a burst standing against an enemy near, then on their
 * way again: never about the enemy). A sound sends it to look as it sends any soldier, but not a carrier, a returner
 * or an escort, and not one far from where it is going.
 *
 * Everything goes through the command a player sends, and only what its side may know is read: both flags (everyone's),
 * its own team, its team's sightings.
 */
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import type { BotDifficultyDef } from "../bot-difficulty";
import { lastHeard } from "../bot-memory";
import { firm, loose, type BotPlan } from "../bot-plan";
import { investigate } from "../bot-senses";
import { armoury } from "../bot-arms";
import { combat, type Intent } from "../bots";
import { BUTTON } from "../command";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { still } from "../strike/bot-acts";
import { baseIndexOf, guardSpot, hold, onto, run, standOf, travel, waitSpot } from "./bot-acts";
import { botsOf, enemyFlag, mindOf, takeNews } from "./bot-team";
import { CTF_BOTS, ROLE, STAGE, TASK, type CtfMind } from "./bot-types";
import { flagOfTeam } from "./flag";
import { ctfLive, ctfOf } from "./state";
import { FLAG_STATE } from "./types";
import { wayTo } from "./ways";

export { CTF_BRAIN_ID } from "./bot-types";

/** Tasks that come before a ping a player sent it on (see the header). */
const FIRST: ReadonlySet<string> = new Set([TASK.Carry, TASK.Wait, TASK.Return]);

/** A capture or a return this near (m) comes before a fight. */
const A_STEP = { capture: 5, give: 2.5 } as const;

/** Capture the Flag's plan over the soldier brain (see the header). */
export const CTF_PLAN: BotPlan = {
  first(ctx, s, b, target, d) {
    const st = ctfOf(ctx.state);
    if (!st || !ctfLive(ctx)) return null;
    const m = mindOf(ctx, st, s, b);
    takeNews(ctx, st, s, m);
    if (target) {
      if (onTheRun(ctx, s, m)) return fightOnTheRun(ctx, s, b, m, d, target);
      return aStepAway(ctx, s, m) ? act(ctx, s, b, m, d) : null;
    }
    // Out of a fight: a player's ping it was sent by comes first (sim/bot-orders.ts) — but not before the flag in hand,
    // or its own lying; a defender looks into what it heard (its errand gives way to the search).
    if (b.order && !FIRST.has(m.task)) return null;
    if (m.task === TASK.Defend && b.mode === "search") return null;
    return act(ctx, s, b, m, d);
  },
  errand(ctx, s, b, d) {
    const m = b.ctf;
    const st = ctfOf(ctx.state);
    if (!m || !st || m.match !== st.match || !ctfLive(ctx)) return null;
    const intent = act(ctx, s, b, m, d);
    return m.task === TASK.Defend ? loose(intent) : firm(intent);
  },
};

/** Tasks that fight on the run: the way to the flag, home with it, at its carrier's back (see the header). */
const ON_THE_RUN: ReadonlySet<string> = new Set([TASK.Attack, TASK.Carry, TASK.Escort]);

/** An enemy this near (m) is fought standing, a burst at a time; one farther off, on the run. */
const STAND_AND_FIGHT = 16;

/** A return this near (m) is run for under fire. */
const RUN_TO_RETURN = 12;

/** Does `s` fight on the run (keep going where its task takes it, its hands on the enemy in sight)? */
function onTheRun(ctx: SimContext, s: Soldier, m: CtfMind): boolean {
  if (ON_THE_RUN.has(m.task)) return true;
  const own = m.task === TASK.Return ? flagOfTeam(ctx, s.team) : undefined;
  return own !== undefined && smath.hypot(own.x - s.x, own.y - s.y) <= RUN_TO_RETURN;
}

/**
 * Fighting `target` on the run: the soldier brain's engagement (sim/bots.ts `combat`) — its reaction, its aim and its
 * error, its bursts, standing still to fire each one (a round fired on the run goes wide) — but between the bursts its
 * feet go where its task takes it, not about the enemy.
 */
function fightOnTheRun(ctx: SimContext, s: Soldier, b: BotBrain, m: CtfMind, d: BotDifficultyDef, target: Soldier): Intent {
  const hands = combat(ctx, s, b, target, armoury(s, ctx.state.rules), d);
  const near = smath.hypot(target.x - s.x, target.y - s.y) <= STAND_AND_FIGHT;
  if (near && hands.move.x === 0 && hands.move.y === 0) return hands;
  const feet = act(ctx, s, b, m, d);
  return { ...hands, move: feet.move, buttons: hands.buttons & ~BUTTON.Walk };
}

/** Is the capture or the return it is on a step away (see A_STEP)? */
function aStepAway(ctx: SimContext, s: Soldier, m: CtfMind): boolean {
  if (m.task === TASK.Carry) {
    const stand = standOf(ctx, baseIndexOf(ctx, s.team));
    return stand !== null && smath.hypot(stand.x - s.x, stand.y - s.y) <= A_STEP.capture;
  }
  const own = m.task === TASK.Return ? flagOfTeam(ctx, s.team) : undefined;
  return own !== undefined && smath.hypot(own.x - s.x, own.y - s.y) <= A_STEP.give;
}

/** What its task asks of bot `s` now. */
function act(ctx: SimContext, s: Soldier, b: BotBrain, m: CtfMind, d: BotDifficultyDef): Intent {
  const home = baseIndexOf(ctx, s.team);
  const theirs = enemyFlag(ctx, s);
  const away = theirs ? baseIndexOf(ctx, theirs.team) : -1;
  switch (m.task) {
    case TASK.Carry: {
      const stand = standOf(ctx, home);
      return stand ? run(ctx, s, b, m, d, TASK.Carry, away, home, stand.x, stand.y) : still(s.aim);
    }
    case TASK.Wait: {
      const spot = waitSpot(ctx, home, s);
      return spot ? hold(ctx, s, b, m, d, spot) : still(s.aim);
    }
    case TASK.Escort:
      return escort(ctx, s, b, m, d, theirs?.carrier ?? -1, home);
    case TASK.Return: {
      const own = flagOfTeam(ctx, s.team);
      return own ? onto(ctx, s, b, m, d, own.x, own.y) : still(s.aim);
    }
    case TASK.Hunt:
      return hunt(ctx, s, b, m, d, home, away);
    case TASK.Defend: {
      const spot = guardSpot(ctx, home, defenderRank(ctx, s, m), m);
      return spot ? hold(ctx, s, b, m, d, spot) : still(s.aim);
    }
    default: {
      if (!theirs || away < 0) return still(s.aim);
      // On its stand: a run there by a way point — waiting outside for a team mate first —; lying: straight for it, down
      // the way to its stand while far off.
      if (theirs.state === FLAG_STATE.Home) return staged(ctx, s, m, away, theirs) ?? run(ctx, s, b, m, d, TASK.Attack, home, away, theirs.x, theirs.y);
      return onto(ctx, s, b, m, d, theirs.x, theirs.y);
    }
  }
}

/**
 * An attack on a flag at home that its team has seen held lately waits outside its base (`CTF_BOTS.stage` m off by the
 * way) until `group` of its team are as near — or `stageWait` s have gone by —, then goes in together: where it stands,
 * watching the way to the flag (null: not waiting — not there yet, gone in, or the base is not known to be held).
 */
function staged(ctx: SimContext, s: Soldier, m: CtfMind, away: number, flag: { readonly x: number; readonly y: number }): Intent | null {
  if (m.stagedAt === STAGE.Gone) return null;
  const near = (o: Soldier): boolean => wayTo(ctx.map, away, o.x, o.y) <= CTF_BOTS.stage + 2;
  if (!near(s)) return null;
  const now = ctx.state.time;
  // (A base nobody has been seen holding lately is gone into at once.)
  if (m.stagedAt === STAGE.None && !held(ctx, s, flag)) {
    m.stagedAt = STAGE.Gone;
    return null;
  }
  if (m.stagedAt === STAGE.None) m.stagedAt = now;
  // (Its own team's: membership, not a relation.)
  const team = s.team;
  const mates = ctx.state.soldiers.filter((o) => o.team === team && o.alive && o.summon === null && near(o)).length;
  if (mates >= CTF_BOTS.group || now - m.stagedAt >= CTF_BOTS.stageWait) {
    m.stagedAt = STAGE.Gone;
    return null;
  }
  const face = smath.atan2(flag.y - s.y, flag.x - s.x);
  m.x = s.x;
  m.y = s.y;
  m.face = face;
  return still(face + CTF_BOTS.sweep * smath.sin(now * CTF_BOTS.sway + s.id));
}

/** Has `s`'s team seen an enemy near the flag at `flag` lately (`CTF_BOTS.heldFresh` s, `heldNear` m)? */
function held(ctx: SimContext, s: Soldier, flag: { readonly x: number; readonly y: number }): boolean {
  const now = ctx.state.time;
  // (The team's own records: what its side has seen.)
  const team = s.team;
  for (const r of ctx.state.sightings) {
    if (r.team === team && now - r.at <= CTF_BOTS.heldFresh && smath.hypot(r.x - flag.x, r.y - flag.y) <= CTF_BOTS.heldNear) return true;
  }
  return false;
}

/** Its place among its team's living defenders, by id: which spot round the stand it takes. */
function defenderRank(ctx: SimContext, s: Soldier, m: CtfMind): number {
  const defenders = botsOf(ctx, s.team, m.match).filter((o) => o.bot!.ctf!.role === ROLE.Defend);
  return Math.max(0, defenders.findIndex((o) => o.id === s.id));
}

/** A few steps behind the carrier (`carrier`), watching back the way he came; far behind, after him down the way home. */
function escort(ctx: SimContext, s: Soldier, b: BotBrain, m: CtfMind, d: BotDifficultyDef, carrier: number, home: number): Intent {
  const c = ctx.state.soldiers.find((o) => o.id === carrier);
  if (!c) return still(s.aim);
  const dist = smath.hypot(c.x - s.x, c.y - s.y);
  const stand = standOf(ctx, home);
  // Back the way he came: away from home.
  const back = stand ? smath.atan2(c.y - stand.y, c.x - stand.x) : s.aim;
  if (dist <= CTF_BOTS.escortGap) {
    m.x = s.x;
    m.y = s.y;
    m.face = back;
    return still(back + CTF_BOTS.sweep * smath.sin(ctx.state.time * CTF_BOTS.sway + s.id));
  }
  return travel(ctx, s, b, m, d, c.x, c.y, -1);
}

/**
 * After the taker of its own flag (its marker is known to everyone): nearer his base than he is, it waits for him there
 * (on his stand's ground, where he must come to score); else after him, down the way to his base, where he is going.
 */
function hunt(ctx: SimContext, s: Soldier, b: BotBrain, m: CtfMind, d: BotDifficultyDef, _home: number, away: number): Intent {
  const own = flagOfTeam(ctx, s.team);
  if (!own || own.state !== FLAG_STATE.Carried || away < 0) return still(s.aim);
  const ahead = wayTo(ctx.map, away, s.x, s.y) + CTF_BOTS.leg / 2 < wayTo(ctx.map, away, own.x, own.y);
  if (ahead) {
    const stand = standOf(ctx, away);
    if (stand) return travel(ctx, s, b, m, d, stand.x, stand.y, away);
  }
  return travel(ctx, s, b, m, d, own.x, own.y, -1);
}

/** A sound has gone into its memory (sim/brains.ts `heard`): it goes to look — not while it carries, returns or escorts, nor far from where it is going. */
export function ctfHeard(ctx: SimContext, s: Soldier, b: BotBrain): void {
  if (b.mode === "engage") return;
  const m = b.ctf;
  const h = lastHeard(b.memory);
  if (m && ctfLive(ctx) && h) {
    if (m.task === TASK.Carry || m.task === TASK.Return || m.task === TASK.Escort || m.task === TASK.Wait) return;
    const at = m.task === TASK.Defend && m.x >= 0 ? m : s;
    if (smath.hypot(h.x - at.x, h.y - at.y) > CTF_BOTS.leash + h.r) return;
  }
  investigate(b);
}
