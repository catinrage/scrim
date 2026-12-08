/**
 * Strike (docs/plan M6): a bomb-defusal game's spine, a child of the base game
 * of rounds (sim/rounds/: Elimination's round machine) — five attackers (the
 * Raiders) against five defenders (the Task Force) in rounds with no respawn,
 * the sides swapping at the half, money earned by kills and rounds and spent
 * in a buy zone. Its rules are sim/strike/ (the round machine, the reset,
 * the economy, the buying, the objective's hooks, the bots' buying); its
 * numbers content/strike.ts and content/strike-catalogue.ts. The bomb, the
 * bots' tactics and the finished HUD are built on it by others.
 *
 * - **Sides**: a team's side is the map's spawn group it starts at — 0 the
 *   attackers, 1 the defenders (sim/strike/sides.ts: the two teams exchange
 *   what they are at the half; who is on a team never changes).
 * - **A match**: first to `scoreLimit` rounds of at most `rounds` (13 of 24;
 *   level at the end: a draw). Rounds won are the teams' scores.
 * - **A round**: a freeze (everyone stands by, and may buy), the round
 *   itself, its end — sim/strike/round.ts. Nobody comes back inside one: the
 *   dead watch their side (the rule `spectate`: a living team mate's eyes).
 * - **Kits**: a pistol and a knife (content/strike.ts STRIKE_KITS); what else
 *   is carried is bought, picked up, or kept from the round before. A death
 *   flings the gun in hand. The map's racks hand out nothing.
 * - **No sandbox tools** (docs/plan D22) — but in **Practice**, the same game
 *   under its own id: the tools on, money that does not run out, buying all
 *   round and anywhere, no clock on the round.
 * - **The bots** fight as they do in a deathmatch, inside rounds: they stand
 *   in the freeze (`thinks`), buy by a simple rule (sim/strike/bots.ts), and
 *   play the bomb (`brain`: sim/strike/bot-brain.ts) — the attackers take it
 *   to a site and plant it, the defenders hold the sites, retake and defuse.
 * - **People come and go** (sim/presence.ts) as the mode says in data: a bot
 *   keeps the place of one who is away, and has it for good if it never
 *   comes back; one who comes while a round is played watches with its side
 *   until the next freeze.
 */
import { STRIKE_KITS, STRIKE_OPTIONS, STRIKE_PRACTICE_OPTIONS, STRIKE_TEAMS } from "../content/strike";
import { spawnInTurn, spawnSpot } from "../respawn";
import { buy, refund } from "../strike/buy";
import { payKill } from "../strike/economy";
import { joinStrike, startStrike, STRIKE_ROUNDS, tickStrike } from "../strike/round";
import { STRIKE_RETUNES } from "./retunes";
import { strikeFor } from "../strike/secrets";
import { STRIKE_BRAIN_ID } from "../strike/bot-types";
import { roundLive, sideOf } from "../strike/state";
import { STRIKE_MODE, STRIKE_PHASE, STRIKE_PRACTICE_MODE, type StrikeState } from "../strike/types";
import { SPECTATE } from "../perception/spectate-values";
import { flingGun, scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef, ModeOptions } from "./mode-registry";

/** Five a side with the player: four friends, five enemies. */
const STRIKE_BOTS: readonly number[] = [4, 5];

/** Strike under `id`, with `options` as its knobs; `tools`: the sandbox's tools are part of it (practice). */
function strike(id: string, name: string, options: ModeOptions, tools: boolean): GameModeDef<StrikeState> {
  return {
    id,
    name,
    teams: STRIKE_TEAMS,
    // What is carried is counted, and nobody is protected at a spawn: the freeze holds everyone. The dead watch their
    // side (sim/perception/watch.ts: Team only, no free camera) — fixed in the competitive game, where spectators are
    // off by default so nobody can drop out of a side for omniscient sight; practice loosens both.
    rules: { infiniteAmmo: false, spawnProtection: 0, spectate: SPECTATE.Team, freeCamera: false, ...(tools ? {} : { allowSpectators: false }) },
    options,
    retunes: STRIKE_RETUNES,
    bots: STRIKE_BOTS,
    // Its own map: two sites, three lanes (src/maps/dust-strike/).
    map: "dust-strike",
    // (Closures, not the functions themselves: the modes' modules import each other through the sim, so nothing here is read before a call.)
    setup: (ctx, o) => startStrike(ctx, o),
    loadout: (ctx, s) => STRIKE_KITS[sideOf(ctx.state, s.team)] ?? STRIKE_KITS[0]!,
    // Joining, its team's points in turn; back for a round, the point it had (the first free from there).
    spawnAt: (ctx, s, _st, joining) => (joining ? spawnInTurn(ctx, s, true) : spawnSpot(ctx, s.team, s.spawnIndex, s.id, s)),
    // Nobody comes back inside a round: the next one brings everyone back.
    respawnDelay: () => null,
    onKill: (ctx, victim, info, st, assist) => {
      // (Only while the round is live: once it is won, play goes on and nothing scores.)
      if (!roundLive(st)) return;
      scoreEnemyKill(ctx, victim, info, assist, false);
      payKill(ctx, st, info.attackerId, victim, info.source);
    },
    onDeath: (ctx, victim, info) => flingGun(ctx, victim, info),
    frozen: (_ctx, st) => st.phase === STRIKE_PHASE.End,
    tick: (ctx, st) => tickStrike(ctx, st),
    // A game of rounds (sim/rounds/): its machine turns by what Strike adds to it. (Read when asked, as the closures are.)
    get rounds() {
      return STRIKE_ROUNDS;
    },
    // In the freeze the bots stand: there is nowhere to go and nothing to shoot.
    thinks: (_ctx, _s, st) => st.phase !== STRIKE_PHASE.Freeze,
    // They play the bomb (sim/strike/bot-brain.ts); something summoned keeps its own mind.
    brain: (_ctx, s) => (s.summon === null ? STRIKE_BRAIN_ID : undefined),
    project: (st, viewer, teams) => strikeFor(st, viewer, teams),
    ...(tools ? {} : { tools: false, fixedWatch: true as const }),
    // Five against five over a link: a game hosted for friends offers it, practice too.
    link: true,
    // A player away: a bot keeps its place and hands it back; gone for good, the bot has it — the sides stay five.
    away: "bot",
    gone: "bot",
    // Whoever comes while a round is played watches, with its side, until the next round's freeze lets it in; and
    // whoever only watches knows what its side knows, and nothing of the other's.
    late: "watches",
    joinable: (_ctx, st) => st.phase === STRIKE_PHASE.Freeze,
    watchers: tools ? "all" : "side",
    onJoin: (ctx, s, st) => joinStrike(ctx, s, st),
    shop: (ctx, s, what, item, st) => (what === "buy" ? buy(ctx, st, s, item) : refund(ctx, st, s, item)),
  };
}

export const STRIKE: GameModeDef<StrikeState> = strike(STRIKE_MODE, "Strike", STRIKE_OPTIONS, false);
export const STRIKE_PRACTICE: GameModeDef<StrikeState> = strike(STRIKE_PRACTICE_MODE, "Strike: Practice", STRIKE_PRACTICE_OPTIONS, true);
