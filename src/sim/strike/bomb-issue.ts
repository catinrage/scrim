/**
 * The round's bomb is handed out (docs/plan M6.4): at each round's start one attacker carries it — the survivor who
 * carried it through the last round keeps it; else the dice pick one of the living attackers (the gameplay stream:
 * what decides an outcome). It is made once a round: in the freeze, as soon as there is an attacker to carry it
 * (`tickStrike`: a round's first tick, a late joiner), and by the reset for a survivor to keep it (`beginRound`).
 * Nothing of it outlives its round: what the last one left is cleared as a new one begins (sim/round-reset.ts).
 */
import { BOMBS } from "../content";
import { MATCH_BOMB } from "../content/strike-bomb";
import type { SimContext, SimWhole } from "../context";
import { nextRandom } from "../random";
import type { Soldier } from "../state";
import { attacks } from "./bomb-read";
import { bombEvent } from "./bomb-event";
import { BOMB, spawnBomb } from "./bomb";
import { BOMB_STATE, type BombEntity } from "./bomb-types";

/** The bombs in the world (a round has one; a test may make more). */
export const bombsIn = (ctx: Pick<SimWhole, "world">): readonly BombEntity[] => ctx.world.all(BOMB);

/** The soldier carrying the round's bomb now, if one does and he lives (-1: none). */
export function bombCarrier(ctx: Pick<SimWhole, "world">): number {
  for (const e of bombsIn(ctx)) {
    if (e.state !== BOMB_STATE.Carried) continue;
    if (ctx.world.soldier(e.carrier)?.alive) return e.carrier;
  }
  return -1;
}

/** Who may carry the bomb: the living players of the attacking side, in roster order. */
function carriers(ctx: SimContext): Soldier[] {
  return ctx.state.soldiers.filter((s) => s.alive && s.summon === null && attacks(ctx, s));
}

/**
 * The round's bomb, if it has none yet: carried by `keeper` when he is a living attacker, else by one of them at
 * random. Null: it had one already, or no attacker lives to carry it.
 */
export function issueBomb(ctx: SimContext, keeper = -1): BombEntity | null {
  if (bombsIn(ctx).length > 0) return null;
  const crew = carriers(ctx);
  if (crew.length === 0) return null;
  const kept = crew.find((s) => s.id === keeper);
  const who = kept ?? crew[Math.min(crew.length - 1, Math.floor(nextRandom(ctx.state) * crew.length))]!;
  const e = spawnBomb(ctx, BOMBS.get(MATCH_BOMB).id, who);
  bombEvent(ctx, "issued", e, who.id, kept ? "kept" : "chosen");
  return e;
}

/** The match is over: its bomb goes with its last round (the frozen world holds none). */
export function clearBombs(ctx: SimContext): void {
  for (const e of [...bombsIn(ctx)]) ctx.world.remove(e, "match");
}
