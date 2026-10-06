/**
 * The round's bomb is handed out (docs/plan M6.4): at each round's start one attacker carries it — the survivor who
 * carried it through the last round keeps it (a survivor keeps what it carries: sim/strike/reset.ts); else the dice
 * pick one of the living attackers (the gameplay stream: what decides an outcome), and the bomb's item goes into its
 * slot. It is handed out in the freeze, as soon as there is an attacker to carry it (`tickStrike`: a round's first
 * tick, a late joiner), and as the reset ends (`beginRound`). Nothing of it outlives its round: what the last one left
 * lying is cleared as a new one begins (sim/round-reset.ts), and a swap of halves takes everyone's kit.
 */
import { BOMBS } from "../content";
import { MATCH_BOMB } from "../content/strike-bomb";
import type { SimContext, SimWhole } from "../context";
import { newItem } from "../items/inventory";
import { takeItem } from "../pickup";
import { nextRandom } from "../random";
import type { Soldier } from "../state";
import { attacks, bombCarried } from "./bomb-read";
import { bombEvent } from "./bomb-event";
import { BOMB } from "./bomb";
import type { BombEntity } from "./bomb-types";

/** The bombs lying in the world: dropped, planted, defused (a round has one bomb in all, carried or not). */
export const bombsIn = (ctx: Pick<SimWhole, "world">): readonly BombEntity[] => ctx.world.all(BOMB);

/** The soldiers carrying a bomb's item, in roster order (one, in a round). */
export const bombCarriers = (ctx: Pick<SimWhole, "state">): Soldier[] => ctx.state.soldiers.filter((s) => bombCarried(s) !== undefined);

/** The soldier carrying the round's bomb now, if one does and he lives (-1: none). */
export function bombCarrier(ctx: Pick<SimWhole, "state">): number {
  return bombCarriers(ctx).find((s) => s.alive)?.id ?? -1;
}

/** How many bombs are in play: carried, and lying in the world. */
export const bombCount = (ctx: Pick<SimWhole, "state" | "world">): number => bombCarriers(ctx).length + bombsIn(ctx).length;

/** Who may carry the bomb: the living players of the attacking side, in roster order. */
function carriers(ctx: SimContext): Soldier[] {
  return ctx.state.soldiers.filter((s) => s.alive && s.summon === null && attacks(ctx, s));
}

/**
 * The round's bomb, if it has none yet: into the slot of one of the living attackers, at random. A survivor who
 * carries it still is said to have kept it (`issued` "kept"). False: it had one already, or no attacker lives to carry it.
 */
export function issueBomb(ctx: SimContext, announce = false): boolean {
  if (bombCount(ctx) > 0) {
    const kept = announce ? bombCarriers(ctx).find((s) => s.alive) : undefined;
    if (kept) bombEvent(ctx, "issued", { id: -1, x: kept.x, y: kept.y, team: kept.team }, kept.id, "kept");
    return false;
  }
  const crew = carriers(ctx);
  if (crew.length === 0) return false;
  const who = crew[Math.min(crew.length - 1, Math.floor(nextRandom(ctx.state) * crew.length))]!;
  takeItem(ctx, who, newItem(ctx.state, BOMBS.get(MATCH_BOMB).item), false);
  bombEvent(ctx, "issued", { id: -1, x: who.x, y: who.y, team: who.team }, who.id, "chosen");
  return true;
}

/** The match is over: its bomb goes with its last round — lying or carried (the frozen world holds none). */
export function clearBombs(ctx: SimContext): void {
  for (const e of [...bombsIn(ctx)]) ctx.world.remove(e, "match");
  for (const s of bombCarriers(ctx)) {
    const it = bombCarried(s);
    if (it) s.items = s.items.filter((x) => x !== it);
    if (it && s.hand === it.uid) s.hand = -1;
  }
}
