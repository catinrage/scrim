/**
 * A team's plan for a round of Strike, and the news it goes by (docs/plan M6.6; the mind is sim/strike/bot-types.ts).
 *
 * - **The plan** is made by the first bot of a team to think in a live round, for every bot of its team, with the
 *   bots' dice (sim/random.ts): the attackers pick a site — leaning, as their difficulty's `siteSense` says, to the
 *   one they reach well ahead of the defenders — and go with the bomb, one of them perhaps lurking at another; the
 *   defenders split over the sites, two or three each, one left free to rotate when there are three or more. A bot
 *   that comes when its team has planned already joins it: the attack, or the free one.
 * - **News**, every tick, from what its side may know: a planted bomb (everyone's), the team's sightings
 *   (`state.sightings`: a carrier seen, attackers massing at a site, defenders at the site the attack is going to), a
 *   dropped bomb it sees itself. A bot acts on news after its difficulty's `decide` (and, leaving a post, `rotate`).
 */
import * as smath from "../../core/smath";
import { difficultyOf, type BotDifficultyDef } from "../bot-difficulty";
import type { BotBrain } from "../bot-brain";
import type { SimContext } from "../context";
import { canSeePoint } from "../perception/sight";
import { botRandom, botRange } from "../random";
import type { Soldier } from "../state";
import { bombCarriers, bombsIn } from "./bomb-issue";
import { attacks, bombCarried } from "./bomb-read";
import { BOMB_STATE, type BombEntity } from "./bomb-types";
import { mapPlan, nearestSite, wayTo, type MapPlan } from "./bot-spots";
import { createStrikeMind, ROLE, STRIKE_BOTS, TACTIC, type StrikeMind } from "./bot-types";
import { inRegion, type Region } from "../map-regions";
import { friendly } from "../teams/teams";
import { phaseLeft, sideOf } from "./state";
import type { StrikeState } from "./types";

/** The round's bomb lying in the world in state `state` (null: none is). */
export function bombIn(ctx: SimContext, state: string): BombEntity | null {
  for (const e of bombsIn(ctx)) if (e.state === state) return e;
  return null;
}

/** The living players of side `side`, in roster order. */
export const livingOf = (ctx: SimContext, side: number): Soldier[] => ctx.state.soldiers.filter((o) => o.alive && o.summon === null && sideOf(ctx.state, o.team) === side);

/** The site a planted bomb is in (an index into the map's sites; the nearest, if it names none). */
export function bombSite(ctx: SimContext, e: BombEntity): number {
  const plan = mapPlan(ctx.map);
  const named = plan.sites.findIndex((p) => p.region.name === e.site);
  return named >= 0 ? named : nearestSite(ctx.map, e.x, e.y);
}

/**
 * Bot `s`'s place among its side's living bots that play at `site` this round — by the rank each was given, then by
 * id —: which watch it takes there (those that came from elsewhere fall in behind, and the gap one leaves is filled).
 */
export function rankAt(ctx: SimContext, s: Soldier, site: number): number {
  const at = livingOf(ctx, sideOf(ctx.state, s.team)).filter((o) => o.bot?.strike?.site === site && o.bot.strike.round === s.bot?.strike?.round);
  at.sort((a, b) => a.bot!.strike!.rank - b.bot!.strike!.rank || a.id - b.id);
  return Math.max(0, at.findIndex((o) => o.id === s.id));
}

/** Bot `s`'s mind for this round of `st`: made now, with its team's plan, if it has none (null: no plan can be made). */
export function mindOf(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, b: BotBrain): StrikeMind | null {
  if (b.strike && b.strike.round === st.round) return b.strike;
  const side = sideOf(ctx.state, s.team);
  const mates = livingOf(ctx, side).filter((o) => o.bot !== null);
  const planned = mates.find((o) => o.bot!.strike?.round === st.round)?.bot!.strike;
  if (planned) b.strike = createStrikeMind(st.round, attacks(ctx, s) ? ROLE.Support : ROLE.Rotator, planned.goal, attacks(ctx, s) ? planned.goal : -1, mates.length, planned.tactic);
  else if (attacks(ctx, s)) planAttack(ctx, st, mates, difficultyOf(ctx.state.rules, s));
  else planDefence(ctx, st, mates);
  return b.strike;
}

/** The attack (see the header): coordinated entry fragger, support/utility, and lurker on an execute or split. */
function planAttack(ctx: SimContext, st: Readonly<StrikeState>, mates: readonly Soldier[], d: BotDifficultyDef): void {
  const plan = mapPlan(ctx.map);
  const goal = drawSite(ctx, plan, d);
  const n = plan.sites.length;
  const free = mates.filter((o) => !bombCarried(o));
  const tactic = n > 1 && mates.length >= 3 && plan.mid !== null && botRandom(ctx.state) < STRIKE_BOTS.splitChance ? TACTIC.Split : TACTIC.Execute;
  // Pick entry fragger first (non-carrier) so the bomb carrier doesn't die first at the doorway.
  const entry = free.length > 0 ? free[Math.floor(botRandom(ctx.state) * free.length)]! : mates[0] ?? null;
  const restFree = free.filter((o) => o !== entry);
  const lurkRoll = botRandom(ctx.state);
  const lurker =
    n > 1 && restFree.length > 0 && mates.length >= STRIKE_BOTS.lurk.from && lurkRoll < STRIKE_BOTS.lurk.chance
      ? restFree[Math.floor(botRandom(ctx.state) * restFree.length)]!
      : null;
  const lurkAt = lurker ? (goal + 1 + Math.floor(botRandom(ctx.state) * (n - 1))) % n : -1;
  // On a split, one non-entry/non-lurker/non-carrier support pinches through mid.
  const splitCandidates = restFree.filter((o) => o !== lurker);
  const splitWing = tactic === TACTIC.Split && splitCandidates.length > 0 ? splitCandidates[0]! : null;
  let rank = 1;
  const liveAt = st.phaseAt;
  for (const o of mates) {
    if (o === entry) {
      o.bot!.strike = createStrikeMind(st.round, ROLE.Entry, goal, goal, 0, tactic, 0, false);
    } else if (o === lurker) {
      o.bot!.strike = createStrikeMind(st.round, ROLE.Lurker, goal, lurkAt, 0, tactic, 0, false);
    } else if (bombCarried(o)) {
      // Carrier paces briefly behind the entry fragger when teammates live.
      const delay = mates.length >= 3 ? liveAt + STRIKE_BOTS.carrierDelay : 0;
      o.bot!.strike = createStrikeMind(st.round, ROLE.Support, goal, goal, rank++, tactic, delay, false);
    } else {
      const viaMid = o === splitWing;
      const delay = viaMid ? 0 : liveAt + STRIKE_BOTS.supportDelay;
      o.bot!.strike = createStrikeMind(st.round, ROLE.Support, goal, goal, rank++, tactic, delay, viaMid);
    }
  }
}

/** The site the attack goes for: a draw over the sites, leaning gently to those the attackers reach well ahead of the defenders. */
function drawSite(ctx: SimContext, plan: MapPlan, d: BotDifficultyDef): number {
  const sites = plan.sites;
  if (sites.length === 0) return -1;
  const weights = sites.map((p) => {
    const lead = wayTo(ctx.map, p, plan.defenders.x, plan.defenders.y) - wayTo(ctx.map, p, plan.attackers.x, plan.attackers.y);
    return smath.exp(Math.max(-8, Math.min(8, (d.objective.siteSense * lead) / SITE_LEAD)));
  });
  let r = botRandom(ctx.state) * weights.reduce((a, w) => a + w, 0);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i]!;
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** Metres of the attackers' lead on a site that make it e (2.7) times as likely, at a `siteSense` of 1. */
const SITE_LEAD = 20;

/** The defence (see the header): every defending bot's mind. */
function planDefence(ctx: SimContext, st: Readonly<StrikeState>, mates: readonly Soldier[]): void {
  const n = mapPlan(ctx.map).sites.length;
  const order = [...mates];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(botRandom(ctx.state) * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const rotator = order.length >= STRIKE_BOTS.rotatorFrom || n === 0 ? order.shift() : undefined;
  if (rotator) rotator.bot!.strike = createStrikeMind(st.round, ROLE.Rotator, -1, -1, 0);
  const first = n > 0 ? Math.floor(botRandom(ctx.state) * n) : 0;
  const ranks = new Array<number>(Math.max(1, n)).fill(0);
  order.forEach((o, k) => {
    const site = n > 0 ? (first + k) % n : -1;
    o.bot!.strike = createStrikeMind(st.round, ROLE.Anchor, -1, site, site >= 0 ? ranks[site]!++ : k);
  });
}

/** Bot `s` takes in this tick's news (see the header), and acts on what it heard a while ago. */
export function takeNews(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, m: StrikeMind): void {
  const now = ctx.state.time;
  if (m.next >= 0 && now >= m.nextAt) arrive(m);
  const call = attacks(ctx, s) ? attackCall(ctx, st, s, m) : defenceCall(ctx, s, m);
  const current = m.goal >= 0 ? m.goal : m.site;
  if (call < 0 || call === m.next || (call === current && m.next < 0)) return;
  const o = difficultyOf(ctx.state.rules, s).objective;
  m.next = call;
  // Decisive rotations: the mid rotator, anyone hearing a bomb plant, or an anchor reinforcing confirmed contact/bomb reacts cleanly.
  const planted = !attacks(ctx, s) && bombIn(ctx, BOMB_STATE.Planted) !== null;
  const urgentDef = !attacks(ctx, s) && (planted || m.role === ROLE.Rotator || bombSeen(ctx, s) >= 0);
  const decide = botRange(ctx.state, o.decide[0], o.decide[1]) * (urgentDef ? 0.45 : 1);
  const extra = attacks(ctx, s) || urgentDef ? 0 : botRange(ctx.state, o.rotate[0], o.rotate[1]) * 0.5;
  m.nextAt = now + decide + extra;
}

/** The news it waited on is its plan now. */
function arrive(m: StrikeMind): void {
  if (m.goal >= 0) {
    // (The attack turned: everyone pushing the objective pivots to the new site; a lurker already there joins it.)
    m.switched = true;
    const pushing = m.role === ROLE.Entry || m.role === ROLE.Support || m.role === ROLE.Escort;
    if (pushing || m.site === m.next) {
      if (m.role === ROLE.Lurker) m.role = ROLE.Support;
      m.site = m.next;
      m.viaMid = false;
    }
    m.goal = m.next;
  } else m.site = m.next;
  m.next = -1;
  m.skip = 0;
}

/** Where the attack is (the carrier, else the bomb lying, else `s` itself). */
function anchorOf(ctx: SimContext, s: Soldier): { x: number; y: number } {
  const c = bombCarriers(ctx).find((o) => o.alive);
  return c ?? bombIn(ctx, BOMB_STATE.Dropped) ?? s;
}

/** The attack turns to another site (its difficulty's `switchSeen`: the team has seen that many defenders at its own before it got there), or -1. */
function attackCall(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, m: StrikeMind): number {
  const seen = difficultyOf(ctx.state.rules, s).objective.switchSeen;
  if (m.goal < 0 || m.switched || seen <= 0 || bombIn(ctx, BOMB_STATE.Planted)) return -1;
  if (phaseLeft(ctx.state.time, st) < STRIKE_BOTS.switchClock) return -1;
  const plan = mapPlan(ctx.map);
  const at = anchorOf(ctx, s);
  if (wayTo(ctx.map, plan.sites[m.goal]!, at.x, at.y) < STRIKE_BOTS.switchFar) return -1;
  if (foesSeenAt(ctx, s, plan.sites[m.goal]!.region, STRIKE_BOTS.atSite, STRIKE_BOTS.fresh) < seen) return -1;
  return nearestSite(ctx.map, at.x, at.y, m.goal);
}

/**
 * Where defender `s` is called (-1: nowhere new): a planted bomb calls everyone to it; the bomb seen on its way to a
 * site, or attackers massing at one, calls the mid rotator and the second anchor of each other site; teammate contact
 * (even one attacker sighted or a fallen anchor near a site) calls the mid rotator immediately.
 */
function defenceCall(ctx: SimContext, s: Soldier, m: StrikeMind): number {
  const planted = bombIn(ctx, BOMB_STATE.Planted);
  if (planted) return bombSite(ctx, planted);
  const called = (site: number): number => (m.role === ROLE.Rotator || (m.site !== site && m.rank >= 1) ? site : -1);
  const seen = bombSeen(ctx, s);
  if (seen >= 0) return called(seen);
  const plan = mapPlan(ctx.map);
  for (let i = 0; i < plan.sites.length; i++) {
    if (foesSeenAt(ctx, s, plan.sites[i]!.region, STRIKE_BOTS.massNear, STRIKE_BOTS.massFresh) >= STRIKE_BOTS.mass) return called(i);
  }
  // Teammate contact or fallen defenders at a site: rotator reinforces immediately on 1+ contact/death; off-site anchor only on 2+ fallen or mass.
  for (let i = 0; i < plan.sites.length; i++) {
    const r = plan.sites[i]!.region;
    const fallen = fallenDefendersAt(ctx, s, r, STRIKE_BOTS.contactNear);
    if (fallen >= 2) return i;
    if (m.role === ROLE.Rotator && (fallen >= 1 || foesSeenAt(ctx, s, r, STRIKE_BOTS.contactNear, STRIKE_BOTS.contactFresh) >= 1)) return i;
  }
  return -1;
}

/** How many dead teammates of defender `s` fell within `near` m of region `r` this round (teammate contact on a site). */
function fallenDefendersAt(ctx: SimContext, s: Soldier, r: Region, near: number): number {
  let n = 0;
  for (const o of ctx.state.soldiers) {
    if (o.alive || o.summon !== null || !friendly(ctx.state, s, o)) continue;
    if (inRegion(r, o.x, o.y) || smath.hypot(o.x - r.x, o.y - r.y) <= near) n++;
  }
  return n;
}

/** The site the bomb is seen heading to by defender `s`'s side: its carrier in the team's sight, or the bomb lying in its own (-1: none, or near none). */
function bombSeen(ctx: SimContext, s: Soldier): number {
  let at: { x: number; y: number } | null = null;
  // (The team's own records: what its side has seen.)
  const team = s.team;
  for (const r of ctx.state.sightings) {
    if (r.team !== team || !r.seen) continue;
    const o = ctx.state.soldiers.find((x) => x.id === r.id);
    if (o?.alive && bombCarried(o)) at = r;
  }
  const lying = bombIn(ctx, BOMB_STATE.Dropped);
  if (!at && lying && canSeePoint(ctx, s, lying.x, lying.y, 0.1)) at = lying;
  if (!at) return -1;
  const site = nearestSite(ctx.map, at.x, at.y);
  return site >= 0 && wayTo(ctx.map, mapPlan(ctx.map).sites[site]!, at.x, at.y) <= STRIKE_BOTS.newsNear ? site : -1;
}

/** How many living enemies of `s` its team has seen within `near` m of region `r` in the last `fresh` s. */
export function foesSeenAt(ctx: SimContext, s: Soldier, r: Region, near: number, fresh: number): number {
  const now = ctx.state.time;
  const team = s.team;
  let n = 0;
  for (const rec of ctx.state.sightings) {
    if (rec.team !== team || now - rec.at > fresh) continue;
    const o = ctx.state.soldiers.find((x) => x.id === rec.id);
    if (o?.alive && (inRegion(r, rec.x, rec.y) || smath.hypot(rec.x - r.x, rec.y - r.y) <= near)) n++;
  }
  return n;
}
