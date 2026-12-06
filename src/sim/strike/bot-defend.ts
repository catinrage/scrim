/**
 * The defenders' errands (docs/plan M6.6), out of a fight:
 *
 * - **Before the plant** each holds its post: a way into its site, the attackers' first (sim/strike/bot-spots.ts), or
 *   — the free one — the post between the sites, until news calls it elsewhere (sim/strike/bot-team.ts).
 * - **After the plant**, once it has taken the news in, the retake: one defuses — whoever would finish soonest, a kit
 *   counting, or whoever is at it already —, the others hold the site's ways in. The defuser waits for a second
 *   defender near the bomb while the fuse leaves time to spare, then goes in; a defuse that could not finish before
 *   the blast (the fuse short of the defuse, the way there and a margin) is never started: then they all run out of
 *   the blast. Too few to retake — the attackers alive outnumber them by `saveDown` — they save themselves the same way.
 */
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import type { BotDifficultyDef } from "../bot-difficulty";
import { firm, loose, type Errand } from "../bot-plan";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { bombDef, defuseTime } from "./bomb-read";
import { BOMB_STATE, DEFUSE_BOMB, type BombEntity } from "./bomb-types";
import { BLAST, blastCall, defuse, flee, hold, standHere, still, timeTo } from "./bot-acts";
import { holdWay } from "./bot-attack";
import { mapPlan } from "./bot-spots";
import { bombIn, bombSite, livingOf, rankAt } from "./bot-team";
import { ROLE, STRIKE_BOTS, type StrikeMind } from "./bot-types";
import { STRIKE_SIDE } from "./map";

/** Defender `s`'s errand (see the header; null: none — a map with no site). */
export function defendErrand(ctx: SimContext, s: Soldier, b: BotBrain, m: StrikeMind, d: BotDifficultyDef): Errand | null {
  const plan = mapPlan(ctx.map);
  if (plan.sites.length === 0) return null;
  const planted = bombIn(ctx, BOMB_STATE.Planted);
  // (The news of it taken in: an easy bot leaves its post later.)
  if (planted && !pending(m)) return retake(ctx, s, b, m, d, planted);
  const site = plan.sites[m.site];
  if (site) return loose(holdWay(ctx, s, b, m, d, site, STRIKE_SIDE.Defenders, rankAt(ctx, s, m.site), undefined, true));
  if (!plan.mid) return null;
  return loose(hold(ctx, s, b, m, d, { ...plan.mid, face: plan.midFace }));
}

/** News it has yet to act on calls it to another site. */
const pending = (m: Readonly<StrikeMind>): boolean => m.next >= 0 && m.site !== m.next;

/** Who defuses `bomb`: whoever is at it already, else the bot that would finish soonest; and whether that one can before the blast (-1: nobody can try). */
function defuserOf(ctx: SimContext, bomb: Readonly<BombEntity>): { id: number; can: boolean } {
  const left = bomb.until - ctx.state.time;
  const defenders = livingOf(ctx, STRIKE_SIDE.Defenders);
  for (const o of defenders) if (o.busy?.what === DEFUSE_BOMB && o.busy.entity === bomb.id) return { id: o.id, can: o.busy.left <= left };
  let best = -1;
  let soonest = Number.POSITIVE_INFINITY;
  for (const o of defenders) {
    // (A bot that has yet to take the news in holds its post: not it.)
    if (!o.bot || (o.bot.strike && pending(o.bot.strike))) continue;
    // (One on the bomb already has it: the choice holds as they come near.)
    const t = (smath.hypot(o.x - bomb.x, o.y - bomb.y) <= STRIKE_BOTS.approach ? 0 : timeTo(o, bomb.x, bomb.y)) + defuseTime(o, bomb);
    if (t < soonest) {
      best = o.id;
      soonest = t;
    }
  }
  return { id: best, can: best >= 0 && soonest + STRIKE_BOTS.defuseMargin <= left };
}

/** The retake (see the header). */
function retake(ctx: SimContext, s: Soldier, b: BotBrain, m: StrikeMind, d: BotDifficultyDef, bomb: Readonly<BombEntity>): Errand {
  const who = defuserOf(ctx, bomb);
  if (!who.can || outnumbered(ctx)) return leave(ctx, s, b, m, d, bomb);
  if (who.id === s.id) {
    m.x = bomb.x;
    m.y = bomb.y;
    return firm(regroup(ctx, s, bomb) ? still(smath.atan2(bomb.y - s.y, bomb.x - s.x)) : defuse(ctx, s, b, d, bomb));
  }
  const site = mapPlan(ctx.map).sites[bombSite(ctx, bomb)]!;
  const rank = livingOf(ctx, STRIKE_SIDE.Defenders).filter((o) => o.bot && o.id !== who.id).findIndex((o) => o.id === s.id);
  // Retaking teammates push inside the site to clear post-plant angles and cover the defuser rather than watching outside lanes.
  return firm(holdWay(ctx, s, b, m, d, site, STRIKE_SIDE.Attackers, Math.max(0, rank) + (m.role === ROLE.Rotator ? 1 : 0), bomb));
}

/** Nobody can finish a defuse before the blast: out of its reach (and, out of it, staying out). */
function leave(ctx: SimContext, s: Soldier, b: BotBrain, m: StrikeMind, d: BotDifficultyDef, bomb: Readonly<BombEntity>): Errand {
  if (blastCall(ctx, s, m, bomb) === BLAST.Out || smath.hypot(s.x - bomb.x, s.y - bomb.y) > bombReach(bomb)) return firm(standHere(s, m, smath.atan2(bomb.y - s.y, bomb.x - s.x)));
  return firm(flee(ctx, s, b, m, d, bomb));
}

/** The defenders are too few to retake: the attackers alive (everyone knows who lives) outnumber them by `saveDown` or more. They save themselves. */
const outnumbered = (ctx: SimContext): boolean => livingOf(ctx, STRIKE_SIDE.Attackers).length - livingOf(ctx, STRIKE_SIDE.Defenders).length >= STRIKE_BOTS.saveDown;

/** How far the bomb's blast is run from (m): its radius and a margin. */
const bombReach = (bomb: Readonly<BombEntity>): number => bombDef(bomb).blast.radius + STRIKE_BOTS.fleeExtra;

/**
 * The defuser waits near the bomb for a second defender while the fuse leaves time to spare: another lives, none is
 * near the bomb yet, and it is near enough to go in when one comes.
 */
function regroup(ctx: SimContext, s: Soldier, bomb: Readonly<BombEntity>): boolean {
  const left = bomb.until - ctx.state.time;
  const spare = left - (defuseTime(s, bomb) + STRIKE_BOTS.defuseMargin + timeTo(s, bomb.x, bomb.y));
  if (spare < STRIKE_BOTS.regroupSlack || smath.hypot(s.x - bomb.x, s.y - bomb.y) > STRIKE_BOTS.regroupStage) return false;
  const others = livingOf(ctx, STRIKE_SIDE.Defenders).filter((o) => o.id !== s.id);
  if (others.length === 0) return false;
  // Wait briefly only if a teammate is actively arriving nearby (not already on site, and not stuck across the map).
  const alreadyNear = others.some((o) => smath.hypot(o.x - bomb.x, o.y - bomb.y) <= STRIKE_BOTS.regroupNear);
  const incoming = others.some((o) => smath.hypot(o.x - bomb.x, o.y - bomb.y) <= STRIKE_BOTS.regroupIncoming);
  return !alreadyNear && incoming;
}
