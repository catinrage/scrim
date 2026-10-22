/** A bomb plan for modes that opt into objectives without Strike's economy or round machine. */
import * as smath from "../core/smath";
import { firm, type BotPlan } from "./bot-plan";
import { BOMB } from "./strike/bomb";
import { attacks, bombCarried, roundOn } from "./strike/bomb-read";
import { BOMB_STATE, DEFUSE_BOMB, type BombEntity } from "./strike/bomb-types";
import { defuse, goTo, plant } from "./strike/bot-acts";
import { siteAt, sitesOf } from "./strike/map";
import type { SimContext } from "./context";

const bombIn = (ctx: SimContext, state: string): BombEntity | undefined => ctx.world.all(BOMB).find(e => e.state === state);

export const BOMB_PLAN: BotPlan = {
  first(ctx, s, b, target, difficulty) {
    if (!roundOn(ctx)) return null;
    const carried = bombCarried(s);
    if (carried && siteAt(ctx.map.data, s.x, s.y) && (!target || s.busy?.what === "deploy")) {
      return plant(ctx, s, carried.uid, 0).intent;
    }
    const planted = attacks(ctx, s) ? undefined : bombIn(ctx, BOMB_STATE.Planted);
    if (planted && (!target || s.busy?.what === DEFUSE_BOMB) && smath.hypot(planted.x - s.x, planted.y - s.y) <= 1.3) {
      return defuse(ctx, s, b, difficulty, planted);
    }
    return null;
  },
  errand(ctx, s, b, difficulty) {
    if (!roundOn(ctx)) return null;
    if (bombCarried(s)) {
      const site = sitesOf(ctx.map.data)[0];
      return site ? firm(goTo(ctx, s, b, difficulty, site.x, site.y).intent) : null;
    }
    if (!attacks(ctx, s)) {
      const planted = bombIn(ctx, BOMB_STATE.Planted);
      return planted ? firm(defuse(ctx, s, b, difficulty, planted)) : null;
    }
    const dropped = bombIn(ctx, BOMB_STATE.Dropped);
    return dropped ? firm(goTo(ctx, s, b, difficulty, dropped.x, dropped.y).intent) : null;
  },
};
