/**
 * The attackers' errands (docs/plan M6.6), out of a fight:
 *
 * - **The carrier** takes the bomb to the team's site — the nearest, when it is the last attacker alive or the clock
 *   would not let it get to that one and plant —, to a plant spot with cover (sim/strike/bot-spots.ts), and, once its
 *   team knows of no defender at the site, plants it: the bomb in hand, Fire held (sim/strike/bot-acts.ts).
 * - **The bomb lying** is fetched by the nearest living attacking bot, who carries it on.
 * - **The others** go to the site and hold its ways in, the defenders' first; a lurker holds another site's.
 * - **After the plant** everyone holds the bomb site's ways in, the defenders' first, and runs out of the blast when
 *   the fuse is short.
 */
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import type { BotDifficultyDef } from "../bot-difficulty";
import { firm, loose, type Errand } from "../bot-plan";
import { BUTTON } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { inRegion, type Region } from "../map-regions";
import type { Soldier } from "../state";
import { bombCarried } from "./bomb-read";
import { BOMB_STATE, type BombEntity } from "./bomb-types";
import { BLAST, blastCall, flee, goTo, hold, plant, standHere, still } from "./bot-acts";
import { mapPlan, nearestSite, watchSpot, wayTo, type Point, type SitePlan } from "./bot-spots";
import { bombIn, bombSite, foesSeenAt, livingOf, rankAt } from "./bot-team";
import { STRIKE_BOTS, type StrikeMind } from "./bot-types";
import { STRIKE_SIDE } from "./map";
import { phaseLeft } from "./state";
import type { StrikeState } from "./types";

/** Attacker `s`'s errand (see the header; null: none — a map with no site). */
export function attackErrand(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, b: BotBrain, m: StrikeMind, d: BotDifficultyDef): Errand | null {
  const plan = mapPlan(ctx.map);
  if (plan.sites.length === 0) return null;
  const planted = bombIn(ctx, BOMB_STATE.Planted);
  if (planted) return afterPlant(ctx, s, b, m, d, planted);
  const mine = bombCarried(s);
  if (mine) return firm(carry(ctx, st, s, b, m, d, mine.uid));
  const lying = bombIn(ctx, BOMB_STATE.Dropped);
  if (lying && fetcherOf(ctx, lying) === s.id) {
    m.x = lying.x;
    m.y = lying.y;
    return firm(goTo(ctx, s, b, d, lying.x, lying.y).intent);
  }
  const index = m.site >= 0 ? m.site : m.goal;
  const site = plan.sites[index];
  if (!site) return null;
  // Split-wing support pinches through mid first, then pivots into the target site.
  if (m.viaMid && plan.mid) {
    if (smath.hypot(plan.mid.x - s.x, plan.mid.y - s.y) <= STRIKE_BOTS.midPivot) {
      m.viaMid = false;
    } else {
      m.x = plan.mid.x;
      m.y = plan.mid.y;
      const go = goTo(ctx, s, b, d, plan.mid.x, plan.mid.y);
      if (go.failed) m.viaMid = false;
      else return loose(go.intent);
    }
  }
  const intent = holdWay(ctx, s, b, m, d, site, STRIKE_SIDE.Attackers, rankAt(ctx, s, index));
  // Support spacing behind entry: walk briefly at round start so entry hits the angle first.
  if (m.stageUntil > ctx.state.time && (intent.move.x !== 0 || intent.move.y !== 0)) {
    return loose({ ...intent, buttons: intent.buttons | BUTTON.Walk });
  }
  return loose(intent);
}

/** Holding side `side`'s `rank`th watch on `site` (away from `avoid`; the site's middle where it has none). */
export function holdWay(
  ctx: SimContext,
  s: Soldier,
  b: BotBrain,
  m: StrikeMind,
  d: BotDifficultyDef,
  site: SitePlan,
  side: number,
  rank: number,
  avoid?: Point,
  crossfire = false,
): ReturnType<typeof hold> {
  return hold(ctx, s, b, m, d, watchSpot(site, side, rank + m.skip, avoid, crossfire) ?? { x: site.region.x, y: site.region.y, face: m.face });
}

/** The living attacking bot nearest the bomb lying (by id among equals): it fetches it (-1: none). */
function fetcherOf(ctx: SimContext, e: Readonly<BombEntity>): number {
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of livingOf(ctx, STRIKE_SIDE.Attackers)) {
    const d = smath.hypot(o.x - e.x, o.y - e.y);
    if (o.bot && d < bestD) {
      best = o.id;
      bestD = d;
    }
  }
  return best;
}

/** The site the carrier makes for: the team's — the nearest when it is the last attacker alive, or the clock is short for the team's. */
function carrierSite(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, m: StrikeMind, plantTime: number): number {
  const sites = mapPlan(ctx.map).sites;
  const goal = m.goal >= 0 ? m.goal : nearestSite(ctx.map, s.x, s.y);
  const need = wayTo(ctx.map, sites[goal]!, s.x, s.y) / STRIKE_BOTS.run + plantTime + STRIKE_BOTS.clockShort;
  const alone = livingOf(ctx, STRIKE_SIDE.Attackers).length <= 1;
  return alone || phaseLeft(ctx.state.time, st) < need ? nearestSite(ctx.map, s.x, s.y) : goal;
}

/** The carrier (see the header): to a plant spot of its site, then the plant once the site is clear. */
function carry(ctx: SimContext, st: Readonly<StrikeState>, s: Soldier, b: BotBrain, m: StrikeMind, d: BotDifficultyDef, uid: number): ReturnType<typeof still> {
  const it = s.items.find((x) => x.uid === uid)!;
  const action = ITEMS.get(it.def).fire;
  const plantTime = action?.kind === "deploy" ? action.time : 0;
  // (Turned to the nearest, it keeps to it: the way back is longer still.)
  const index = carrierSite(ctx, st, s, m, plantTime);
  m.goal = index;
  const site = mapPlan(ctx.map).sites[index]!;
  const r = site.region;
  if (m.plantAt !== index) {
    m.plantAt = index;
    m.plant = nearestPlant(site, s);
  }
  const spot = site.plants[m.plant % site.plants.length]!;
  m.x = spot.x;
  m.y = spot.y;
  const there = smath.hypot(spot.x - s.x, spot.y - s.y) <= 0.6;
  const hurry = phaseLeft(ctx.state.time, st) < plantTime + STRIKE_BOTS.clockShort / 2;
  if (inRegion(r, s.x, s.y) && (there || hurry)) {
    const aim = smath.hypot(r.x - s.x, r.y - s.y) > 1 ? smath.atan2(r.y - s.y, r.x - s.x) : s.aim;
    if (!hurry && s.busy === null && !clear(ctx, s, r)) return still(aim);
    const p = plant(ctx, s, uid, aim);
    if (!p.ok) m.plant++;
    return p.intent;
  }
  const go = goTo(ctx, s, b, d, spot.x, spot.y);
  if (go.failed) m.plant++;
  // Pace quietly behind the entry fragger during initial staging when teammates are alive and clock is safe.
  if (!hurry && m.stageUntil > ctx.state.time && livingOf(ctx, STRIKE_SIDE.Attackers).length > 1 && (go.intent.move.x !== 0 || go.intent.move.y !== 0)) {
    return { ...go.intent, buttons: go.intent.buttons | BUTTON.Walk };
  }
  return go.intent;
}

/** The plant spot of `site` nearest `s` (an index into its `plants`). */
function nearestPlant(site: SitePlan, s: Readonly<Soldier>): number {
  let best = 0;
  site.plants.forEach((p, i) => {
    const q = site.plants[best]!;
    if (smath.hypot(p.x - s.x, p.y - s.y) < smath.hypot(q.x - s.x, q.y - s.y)) best = i;
  });
  return best;
}

/** Is region `r` clear enough to plant in: no defender its team has seen of late in it, or by it? */
function clear(ctx: SimContext, s: Soldier, r: Region): boolean {
  const reach = r.radius > 0 ? r.radius : smath.hypot(r.halfLength, r.halfWidth);
  return foesSeenAt(ctx, s, r, reach + STRIKE_BOTS.clearNear, STRIKE_BOTS.clearFresh) === 0;
}

/** After the plant (see the header). */
function afterPlant(ctx: SimContext, s: Soldier, b: BotBrain, m: StrikeMind, d: BotDifficultyDef, bomb: Readonly<BombEntity>): Errand {
  const call = blastCall(ctx, s, m, bomb);
  if (call === BLAST.Run) return firm(flee(ctx, s, b, m, d, bomb));
  if (call === BLAST.Out) return firm(standHere(s, m, smath.atan2(bomb.y - s.y, bomb.x - s.x)));
  const site = mapPlan(ctx.map).sites[bombSite(ctx, bomb)]!;
  const rank = livingOf(ctx, STRIKE_SIDE.Attackers).filter((o) => o.bot).findIndex((o) => o.id === s.id);
  return firm(holdWay(ctx, s, b, m, d, site, STRIKE_SIDE.Attackers, Math.max(0, rank), bomb));
}
