/**
 * Auto team balance (CS's mp_autoteambalance; the `autoTeamBalance` rule, off by default): where one side of a team
 * match has two players or more than another, one of them is moved to the side with fewest — by the team menu's own
 * path (server/team-change.ts, `ServerOptions.switched`), so it leaves its place as one who changes sides does and the
 * server's hooks may refuse it as they may refuse any change.
 *
 * - **Who counts**: the people — every seat that plays (its soldier on a side, away or not) or watches until its
 *   mode lets it play for one. Bots are not counted: they keep the sides as many as the match was made with, whoever
 *   plays.
 * - **When**: only where moving loses nothing — the mode would let a newcomer in now (not Strike's mid-round) and the
 *   player's soldier would not fall for it (server/team-change.ts `fallsOnChange`): dead in a respawning mode, anyone
 *   in a round's freeze. Until then the match waits, as CS waits for the round's end.
 * - **Whom**: of those that may move on the largest side, the newest to come; never one whose link is away.
 * - **Which side**: the one with fewest people (the first of those).
 *
 * A match with no sides to pick (a free-for-all, a mode that seats whoever comes itself) is never balanced.
 *
 * Pure: it says who to move, and the server moves it (server/people.ts).
 */
import type { Sim } from "../sim/sim";
import { comesLate } from "../sim/teams/modes";
import type { SidesInfo } from "../net/protocol";
import type { Seat } from "./seat";
import { fallsOnChange } from "./team-change";

/** A side is balanced against another while it has fewer than this many players more. */
export const BALANCE_GAP = 2;

/** A move that would balance the sides: seat `seat`'s player to side `team`. */
export interface BalanceMove {
  readonly seat: Seat;
  readonly team: number;
}

/** The side seat `seat`'s player counts for: the side its soldier plays for, or that it waits to play for; -1: none. */
function sideOf(sim: Sim, seat: Seat): number {
  if (seat.waiting) return -1;
  if (seat.soldier >= 0) return sim.soldier(seat.soldier)?.team ?? -1;
  return seat.waitsToPlay ? seat.side : -1;
}

/** The move the rule makes now (see the header), or null: the sides are even enough, or nobody may move yet. */
export function balanceMove(sim: Sim, seats: Iterable<Seat>, sides: SidesInfo | undefined): BalanceMove | null {
  const teams = sim.state.teams.length;
  if (!sim.state.rules.autoTeamBalance || teams < 2 || !sides?.pick || comesLate(sim)) return null;
  const count = new Array<number>(teams).fill(0);
  const all = [...seats];
  for (const seat of all) {
    const side = sideOf(sim, seat);
    if (side >= 0 && side < teams) count[side]!++;
  }
  let big = 0;
  let small = 0;
  for (let t = 1; t < teams; t++) {
    if (count[t]! > count[big]!) big = t;
    if (count[t]! < count[small]!) small = t;
  }
  if (count[big]! - count[small]! < BALANCE_GAP) return null;
  for (let i = all.length - 1; i >= 0; i--) {
    const seat = all[i]!;
    if (seat.away || seat.waiting || seat.soldier < 0) continue;
    const s = sim.soldier(seat.soldier);
    if (s && s.team === big && !fallsOnChange(sim, s)) return { seat, team: small };
  }
  return null;
}
