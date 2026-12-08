/**
 * Deathmatch (foundation P6b; docs/design/foundation.md §4 "Later"): every
 * soldier on their own — one team, `everyone`, hostile to itself (P6a's
 * free-for-all: rounds hit everyone but the shooter, bots fight anyone, no
 * shared sight). A kill scores for the killer (`kills`; nothing for a team),
 * and the first to the score limit wins, or whoever leads when the time
 * limit runs out (a tie: a draw). Soldiers come back quickly (2 s), anywhere
 * on the map: a random place out of every enemy's sight and reach
 * (sim/teams/dm-spawns.ts — no spawn points, as in CS's deathmatch); only
 * where none is found, at one of the map's spawn points far from every living
 * soldier (`spawnAway`). The sandbox's kit; a death flings the gun.
 * Matches end, freeze and begin again as TDM's do (sim/teams/match.ts).
 */
import * as smath from "../../core/smath";
import { SANDBOX_KIT } from "../content/kits";
import type { SimContext } from "../context";
import { kitLoadout } from "../items/inventory";
import { roomFor, spawnInTurn, spawnSpot, teamSpawns, type SpawnSpot } from "../respawn";
import { nextRandom } from "../random";
import type { Soldier } from "../state";
import { randomSpawn } from "./dm-spawns";
import { MATCH_RETUNES } from "./retunes";
import { clearScores, matchOver, playing, startMatch, tickMatch, type MatchState, type Standing, type Standings } from "./match";
import { flingGun, rulesDelay, scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef } from "./mode-registry";
import { hostile, REL } from "./teams";

/**
 * A spawn point counts as far enough from the others when its nearest living enemy is at least this share of the
 * farthest point's (m / m): spawns spread over the good points instead of always the one far corner.
 */
export const SPAWN_AWAY_SHARE = 0.6;

/** The soldier ahead (the first in roster order on a tie) and its kills. */
export function soldierLead(ctx: Pick<SimContext, "state">): Standing {
  let leader = -1;
  let score = 0;
  let tied = false;
  for (const s of ctx.state.soldiers) {
    // (A summon is no player: it is in no standing — sim/summons/summon.ts.)
    if (s.summon) continue;
    if (leader < 0 || s.kills > score) {
      leader = s.id;
      score = s.kills;
      tied = false;
    } else if (s.kills === score) tied = true;
  }
  return { leader, score, tied };
}

const PLAYERS_SCORE: Standings = {
  lead: soldierLead,
  clear: clearScores,
};

/**
 * Where a soldier (re)spawns in a deathmatch: a random one (the gameplay dice) of its team's spawn points (for
 * `everyone`, every point on the map) with room whose nearest living enemy is at least SPAWN_AWAY_SHARE as far as the
 * best point's — with no living enemy, any point with room. With no room at any point, a spare spot beside them.
 */
export function spawnAway(ctx: SimContext, s: Soldier, joining: boolean): SpawnSpot | null {
  const st = ctx.state;
  const foes = st.soldiers.filter((o) => o.alive && o.id !== s.id && hostile(st, s, o));
  const points = teamSpawns(ctx, s.team);
  const away = points.map((p) => {
    if (!roomFor(ctx, p.x, p.y, s.id, s)) return -1;
    return foes.length === 0 ? 1 : Math.min(...foes.map((o) => smath.hypot(o.x - p.x, o.y - p.y)));
  });
  const far = Math.max(-1, ...away);
  if (far < 0) return joining ? spawnInTurn(ctx, s, joining) : spawnSpot(ctx, s.team, s.spawnIndex + 1, s.id, s);
  const good = away.flatMap((d, i) => (d >= 0 && d >= far * SPAWN_AWAY_SHARE ? [i] : []));
  const index = good[Math.min(good.length - 1, Math.floor(nextRandom(st) * good.length))]!;
  return { index, spawn: points[index]! };
}

export const DM: GameModeDef<MatchState> = {
  id: "dm",
  name: "Deathmatch",
  teams: ["everyone"],
  // Six in the yard with the player.
  bots: [5],
  map: "dust-yard",
  relations: () => REL.Enemy,
  rules: { respawnDelay: 2, botRespawnDelay: 2, infiniteAmmo: false },
  options: { scoreLimit: 15, timeLimit: 600, intermission: 10 },
  retunes: MATCH_RETUNES,
  setup: (ctx, options) => startMatch(ctx, options),
  loadout: (_ctx, s) => kitLoadout(SANDBOX_KIT, s.spawnPrimary),
  spawnAt: (ctx, s, _st, joining) => randomSpawn(ctx, s) ?? spawnAway(ctx, s, joining),
  // (Closures, not the functions themselves: the modes' modules import each other through the sim, so nothing here is read before a call.)
  respawnDelay: (ctx, s) => rulesDelay(ctx, s),
  onKill: (ctx, victim, info, st, assist) => {
    if (playing(st)) scoreEnemyKill(ctx, victim, info, assist, false);
  },
  onDeath: (ctx, victim, info) => flingGun(ctx, victim, info),
  frozen: (_ctx, st) => matchOver(st),
  tick: (ctx, st) => tickMatch(ctx, st, PLAYERS_SCORE),
  link: true,
  // A player away: a bot keeps its place and hands it back; gone, its body goes (everyone plays for themselves).
  away: "bot",
  gone: "out",
};
