/**
 * A bot in a blast vest (sim/armour/vest.ts) sets it off by its definition's `bot` hints: once it has reacted to the
 * one it fights (its difficulty's reaction: sim/bot-difficulty.ts — a slow bot is slow to it too), with its side's
 * fire on (`rules.botsFire`), when it sees `group` enemies or more within `radius` m — or one, with its own health
 * under `hurt` of its whole. It sees them by the one rule (sim/perception/sight.ts: a cloaked one only close by, as a
 * player would). Once it has begun it holds the key to the end: no second thoughts. Nothing for a bot without a vest
 * — no dice drawn, nothing asked.
 */
import * as smath from "../core/smath";
import { BUTTON } from "./command";
import type { SimContext } from "./context";
import { canSee } from "./perception/sight";
import { guarded } from "./spawn-guard";
import type { BotBrain, Soldier } from "./state";
import { actorOf } from "./teams/actors";
import { hostile } from "./teams/teams";
import { vestOf } from "./armour/vest";

/** The Detonate key, when bot `s` (its mind `b`) holds it this tick (0: not). */
export function vestPress(ctx: SimContext, s: Soldier, b: BotBrain): number {
  if (s.items.length === 0) return 0;
  const vest = vestOf(s);
  if (!vest) return 0;
  if (s.arming >= 0) return BUTTON.Detonate;
  const st = ctx.state;
  if (!st.rules.botsFire || b.mode !== "engage" || b.reactTimer > 0) return 0;
  const hint = vest.def.bot;
  let near = 0;
  for (const o of st.soldiers) {
    if (!o.alive || o.id === s.id || guarded(o) || !hostile(st, s, o)) continue;
    if (smath.hypot(o.x - s.x, o.y - s.y) > hint.radius || !canSee(ctx, s, o)) continue;
    near++;
  }
  const hurt = s.hp < hint.hurt * actorOf(s).hp;
  return near >= hint.group || (near >= 1 && hurt) ? BUTTON.Detonate : 0;
}
