/**
 * Strike's bots (docs/plan M6.6, BRAINS "strike": sim/brains.ts — the mode names it for its bots,
 * sim/teams/mode-strike.ts): the soldier brain (sim/bots.ts) with the bomb laid over it (sim/bot-plan.ts). They see,
 * fight, search and patrol as every soldier does; on top, while a round is live:
 *
 * - **every tick**: the mind for the round (made with the team's plan by the first of its team to think:
 *   sim/strike/bot-team.ts), the news taken in — and a plant or a defuse under way held on to, unless an enemy is in
 *   sight and it is not nearly done (fights first); shot at by one it does not see as it plants or comes to defuse,
 *   it turns to where the blow came from before it goes on (unless the defuse cannot wait);
 * - **out of a fight**: the errand — the attackers' (sim/strike/bot-attack.ts), the defenders'
 *   (sim/strike/bot-defend.ts) —, before a search when it is firm (the bomb carried, planted or retaken);
 * - **a sound** sends it to look as it sends any soldier, but not the bomb's beeps (where it is is known) and not one
 *   far from where it holds.
 *
 * Everything goes through the command a player sends, and only what its side may know is read.
 */
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import type { BotDifficultyDef } from "../bot-difficulty";
import { throwStep, THROW_STAGE } from "../bot-grenades";
import { lastHeard } from "../bot-memory";
import { firm, type BotPlan } from "../bot-plan";
import { investigate } from "../bot-senses";
import type { Intent } from "../bots";
import { BUTTON } from "../command";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { attacks, bombCarried, bombOfItem, defuseTime } from "./bomb-read";
import { BOMB_STATE, DEFUSE_BOMB } from "./bomb-types";
import { keepAt, still } from "./bot-acts";
import { attackErrand } from "./bot-attack";
import { defendErrand } from "./bot-defend";
import { bombIn, mindOf, takeNews } from "./bot-team";
import { ROLE, STRIKE_BOTS } from "./bot-types";
import { STRIKE_BOT_LOADOUTS } from "../content/strike-bots";
import { siteAt } from "./map";
import { roundLive, strikeOf } from "./state";
import { TICK_DT } from "../types";

export { STRIKE_BRAIN_ID } from "./bot-types";

/** Strike tactical utility order (smoke, flash, HE, molotov) for bots that bought grenades. */
const STRIKE_GRENADES: readonly string[] = STRIKE_BOT_LOADOUTS.throwableOrder;
const STRIKE_GRENADE_CD = 16;

/** Difficulty view with Strike utility enabled (keeps base `NORMAL` untouched for the golden master). */
function withStrikeUtility(d: BotDifficultyDef): BotDifficultyDef {
  return {
    ...d,
    grenades: STRIKE_GRENADES,
    grenadeCooldown: d.grenadeCooldown > 0 ? Math.min(d.grenadeCooldown, STRIKE_GRENADE_CD) : STRIKE_GRENADE_CD,
  };
}

/** Strike's plan over the soldier brain (see the header). */
export const STRIKE_PLAN: BotPlan = {
  first(ctx, s, b, target, d) {
    const st = strikeOf(ctx.state);
    if (!st || !roundLive(st)) return null;
    const m = mindOf(ctx, st, s, b);
    if (!m) return null;
    takeNews(ctx, st, s, m);
    const keep = finishing(s, target);
    if (keep) return keep;
    // Allow non-easy Strike bots to throw bought HE/flash/smoke/molotov when out of sight of a recently seen enemy.
    if (d.id !== "easy" && !s.busy && (b.throwStage !== THROW_STAGE.None || !target)) {
      const nade = throwStep(ctx, s, b, withStrikeUtility(d), target);
      if (nade) return nade;
    }
    return null;
  },
  errand(ctx, s, b, d) {
    const st = strikeOf(ctx.state);
    const m = b.strike;
    if (!st || !roundLive(st) || !m || m.round !== st.round) return null;
    const errand = attacks(ctx, s) ? attackErrand(ctx, st, s, b, m, d) : defendErrand(ctx, s, b, m, d);
    const back = errand ? shotAt(ctx, s) : null;
    return back === null ? errand : firm(still(back));
  },
};

/**
 * Shot at by an enemy it does not see while at the bomb — planting it, or about to defuse it —, a bot turns to where
 * the blow came from for a moment (fights first: the enemy it finds there it fights): the way it looks (rad), or null.
 * Not a defuse that must start now to finish before the blast: finishing is the better bet then.
 */
function shotAt(ctx: SimContext, s: Soldier): number | null {
  const hit = s.lastHit;
  if (!hit || hit.source === "world" || (ctx.state.tick - hit.tick) * TICK_DT > STRIKE_BOTS.blowLook) return null;
  const planting = bombCarried(s) !== undefined && siteAt(ctx.map.data, s.x, s.y) !== null;
  const planted = planting ? null : bombIn(ctx, BOMB_STATE.Planted);
  const defusing = planted !== null && !attacks(ctx, s) && smath.hypot(planted.x - s.x, planted.y - s.y) <= STRIKE_BOTS.approach;
  if (!planting && !defusing) return null;
  if (planted && planted.until - ctx.state.time < defuseTime(s, planted) + STRIKE_BOTS.defuseMargin + STRIKE_BOTS.blowSpare) return null;
  return hit.angle + Math.PI;
}

/**
 * A plant or a defuse under way is held on to — unless an enemy is in sight and more of it is left than is worth the
 * risk: then it is let go of, and the fight comes first (null).
 */
function finishing(s: Soldier, target: Soldier | null): Intent | null {
  const busy = s.busy;
  if (!busy) return null;
  if (busy.what === "deploy" && bombOfItem(busy.item)) return target && busy.left > STRIKE_BOTS.finishPlant ? null : keepAt(s, BUTTON.Fire, busy.ref);
  if (busy.what === DEFUSE_BOMB) return target && busy.left > STRIKE_BOTS.finishDefuse ? null : keepAt(s, BUTTON.Use);
  return null;
}

/** How near a planted bomb (m, beyond how unsure the sound was) a sound is its beep. */
const BEEP_NEAR = 2;

/** A sound has gone into its memory (sim/brains.ts `heard`): it goes to look — not at the bomb's beeps, nor far from its post. */
export function strikeHeard(ctx: SimContext, _s: Soldier, b: BotBrain): void {
  if (b.mode === "engage") return;
  const st = strikeOf(ctx.state);
  const m = b.strike;
  const h = lastHeard(b.memory);
  if (st && roundLive(st) && m && m.round === st.round && h) {
    const planted = bombIn(ctx, BOMB_STATE.Planted);
    if (planted && smath.hypot(h.x - planted.x, h.y - planted.y) <= h.r + BEEP_NEAR) return;
    const leash = m.role === ROLE.Anchor ? STRIKE_BOTS.leash : STRIKE_BOTS.leashGo;
    if (m.x >= 0 && smath.hypot(h.x - m.x, h.y - m.y) > leash) return;
  }
  investigate(b);
}
