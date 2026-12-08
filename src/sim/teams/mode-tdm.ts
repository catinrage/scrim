/**
 * Team Deathmatch (foundation P6b; docs/design/foundation.md §4 "Later"):
 * the sandbox's two teams — or any number (`?teams=`), each allied with
 * itself and hostile to the rest — play to a score: every kill of an enemy
 * scores a point for the killer's team (`TeamState.score`, P6a's), and the
 * first team to the score limit wins, or the one ahead when the time limit
 * runs out (a tie: a draw). Soldiers respawn as in the sandbox, at their
 * team's spawn points, with the sandbox's kit; a death flings the gun.
 * Then the match is over — play frozen, the banner up — and after the
 * intermission the next one begins (sim/teams/match.ts).
 */
import { SANDBOX_KIT } from "../content/kits";
import { SANDBOX_TEAMS } from "../content/teams";
import type { SimContext } from "../context";
import { kitLoadout } from "../items/inventory";
import { spawnInTurn } from "../respawn";
import { MATCH_RETUNES } from "./retunes";
import { clearScores, matchOver, playing, startMatch, tickMatch, type MatchState, type Standing, type Standings } from "./match";
import { flingGun, rulesDelay, scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef } from "./mode-registry";

/** The team ahead (the first of them on a tie) and its score. */
export function teamLead(ctx: Pick<SimContext, "state">): Standing {
  let leader = -1;
  let score = 0;
  let tied = false;
  ctx.state.teams.forEach((t, i) => {
    if (leader < 0 || t.score > score) {
      leader = i;
      score = t.score;
      tied = false;
    } else if (t.score === score) tied = true;
  });
  return { leader, score, tied };
}

const TEAMS_SCORE: Standings = {
  lead: teamLead,
  clear: clearScores,
};

export const TDM: GameModeDef<MatchState> = {
  id: "tdm",
  name: "Team Deathmatch",
  teams: SANDBOX_TEAMS,
  bombs: true,
  // Three a side with the player, on the yard: an arena.
  bots: [2, 3],
  map: "dust-yard",
  options: { scoreLimit: 25, timeLimit: 600, intermission: 10 },
  // Ammunition is counted, as in any game: infinite ammunition is the sandbox's (its panel's switch, the rules' default).
  rules: { infiniteAmmo: false },
  // (Changed in play — a server's `mp.*` —, the match's clock reads its limits again at once: sim/teams/match.ts.)
  retunes: MATCH_RETUNES,
  setup: (ctx, options) => startMatch(ctx, options),
  loadout: (_ctx, s) => kitLoadout(SANDBOX_KIT, s.spawnPrimary),
  spawnAt: (ctx, s, _st, joining) => spawnInTurn(ctx, s, joining),
  // (Closures, not the functions themselves: the modes' modules import each other through the sim, so nothing here is read before a call.)
  respawnDelay: (ctx, s) => rulesDelay(ctx, s),
  onKill: (ctx, victim, info, st, assist) => {
    if (playing(st)) scoreEnemyKill(ctx, victim, info, assist);
  },
  onDeath: (ctx, victim, info) => flingGun(ctx, victim, info),
  frozen: (_ctx, st) => matchOver(st),
  tick: (ctx, st) => tickMatch(ctx, st, TEAMS_SCORE),
  link: true,
  // A player away: a bot keeps its place and hands it back; gone, the bot has it for good — the sides stay even.
  away: "bot",
  gone: "bot",
};
