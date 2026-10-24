/**
 * Elimination: the base game of rounds — the standard round a game of teams is
 * played in, and the base the games of rounds are built on (Strike adds its
 * money, its sides and its bomb; Wildcard a new kit and arena every round).
 *
 * - **Teams**: the sandbox's two (or any number, `?teams=`), each hostile to
 *   the rest, at their team's spawns.
 * - **A round** (sim/rounds/): a freeze — everyone back at its spawns with a
 *   fresh kit, standing by —, then the round itself: the last team with
 *   anyone alive wins it; the clock out, the team with more alive does (level:
 *   a draw), and a round every team loses on the same tick is drawn. Nobody
 *   comes back inside a round: the dead watch their team, and the next round
 *   brings everyone back. Its end shows the result while play goes on.
 * - **A match**: first to `scoreLimit` rounds of at most `rounds`
 *   (content/elimination.ts); rounds won are the teams' scores, and kills
 *   are the soldiers' own.
 * - **Kits**: the sandbox's (content/kits.ts SANDBOX_KIT); a death flings
 *   the gun in hand.
 * - **People come and go**: a bot keeps the place of one who is away, and has
 *   it for good if it never comes back; one who comes while a round is played
 *   watches with its team until the next freeze.
 *
 * A game built on it is `elimination({ … })`: the base with what it changes.
 */
import { ELIMINATION_OPTIONS } from "../content/elimination";
import { SANDBOX_KIT } from "../content/kits";
import { SANDBOX_TEAMS } from "../content/teams";
import { kitLoadout } from "../items/inventory";
import { SPECTATE } from "../perception/spectate-values";
import { spawnInTurn, spawnSpot } from "../respawn";
import { baseRounds, roundKnobs, startRounds } from "../rounds/base";
import { tickRounds } from "../rounds/machine";
import { standBy } from "../rounds/standby";
import { roundOn } from "../rounds/state";
import { ROUND_PHASE, type RoundSpec, type RoundsMode, type RoundsState } from "../rounds/types";
import { ROUNDS_RETUNES } from "./retunes";
import { flingGun, scoreEnemyKill } from "./mode-sandbox";

/** Three a side with the player, on the yard. */
const ELIMINATION_BOTS: readonly number[] = [2, 3];

/** The base game of rounds with `over` over it: a game built on it (its id, its name, its knobs, its rounds' spec …). */
export function elimination(over: Partial<RoundsMode> = {}): RoundsMode {
  const options = over.options ?? ELIMINATION_OPTIONS;
  // (Made when first asked: the modes' modules import each other through the sim, so nothing here is read before a call.)
  let spec: RoundSpec | null = null;
  const rounds = (): RoundSpec => (spec ??= over.rounds ?? baseRounds(roundKnobs(options, ELIMINATION_OPTIONS)));
  const base: Omit<RoundsMode, "rounds"> = {
    id: "elimination",
    name: "Elimination",
    teams: SANDBOX_TEAMS,
    // A map's bomb may be played in its live rounds (a script's game: Doghouse), as in Team Deathmatch.
    bombs: true,
    // The dead watch their team; ammunition is counted (infinite ammunition is the sandbox's).
    rules: { spectate: SPECTATE.Team, infiniteAmmo: false },
    options,
    retunes: ROUNDS_RETUNES,
    bots: ELIMINATION_BOTS,
    map: "dust-yard",
    // (Closures, not the functions themselves: the modes' modules import each other through the sim, so nothing here is read before a call.)
    setup: (ctx, o) => startRounds(ctx.state.time, rounds().knobs(o) as ReturnType<typeof roundKnobs>),
    loadout: (_ctx, s) => kitLoadout(SANDBOX_KIT, s.spawnPrimary),
    // Joining, its team's points in turn; back for a round, the point it had (the first free from there).
    spawnAt: (ctx, s, _st, joining) => (joining ? spawnInTurn(ctx, s, true) : spawnSpot(ctx, s.team, s.spawnIndex, s.id, s)),
    // Nobody comes back inside a round: the next one brings everyone back.
    respawnDelay: () => null,
    // A kill is the killer's own (and its assister's); a team scores the rounds it wins. Only while a round is live.
    onKill: (ctx, victim, info, st, assist) => {
      if (roundOn(st)) scoreEnemyKill(ctx, victim, info, assist, false);
    },
    onDeath: (ctx, victim, info) => flingGun(ctx, victim, info),
    frozen: (_ctx, st) => st.phase === ROUND_PHASE.End,
    tick: (ctx, st) => tickRounds(ctx, st, rounds()),
    // In the freeze the bots stand: there is nowhere to go and nothing to shoot.
    thinks: (_ctx, _s, st) => st.phase !== ROUND_PHASE.Freeze,
    // A soldier who joins in a freeze stands by with the rest.
    onJoin: (ctx, s, st) => standBy(ctx, st, s),
    link: true,
    away: "bot",
    gone: "bot",
    // Whoever comes while a round is played watches, with its team, until the next round's freeze lets it in.
    late: "watches",
    joinable: (_ctx, st) => st.phase === ROUND_PHASE.Freeze,
  };
  const { rounds: _given, ...rest } = over;
  return {
    ...base,
    ...rest,
    options,
    get rounds() {
      return rounds();
    },
  };
}

export const ELIMINATION: RoundsMode = elimination();

/** The base game's state in play, for its children's own reading. */
export type EliminationState = RoundsState;
