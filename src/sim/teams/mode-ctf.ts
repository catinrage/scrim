/**
 * Capture the Flag (sim/ctf/): the sandbox's two teams, a flag each at its base (a `flag` region of its spawn group:
 * sim/ctf/map.ts). Touch the enemy's flag at its stand to take it; bring it to your own base while your own flag is
 * home to capture it. First to `scoreLimit` captures (3), or the most when the clock (10 min) runs out; level, overtime
 * until the next capture, or a draw (sim/ctf/match.ts). Its numbers are data (content/ctf.ts).
 *
 * - **The flag** (sim/ctf/flag.ts): carried on its carrier's back — it keeps its weapons and runs a little slower —,
 *   dropped where he falls; touched by its own side it goes home at once, by an enemy it is taken again, untouched it
 *   goes home by itself after 20 s. It cannot be dropped on purpose.
 * - **What each side may know**: both flags — home, carried and by whom, dropped and its clock — are everyone's (the
 *   flag is known everywhere: sim/interest/kinds.ts), as CS shows a planted bomb; the carrier's body is drawn only
 *   where it is seen. The mode's state is all public (no `project`).
 * - **Respawns** after `respawn` s (5), Space does not cut the wait short (`hurry`), at the team's spawn point farthest
 *   from the nearest enemy (sim/ctf/spawn.ts: one who has just taken a flag is not shot by a body that appeared beside
 *   him), with Team Deathmatch's kit (the sandbox's: the primary asked for, a sidearm, a knife, one of each grenade). A
 *   death flings the gun in hand. Kills count for the killer, never for the team: a team's score is its captures.
 * - **The sandbox's tools** stay, as in Team Deathmatch (it has them: docs/plan D22 takes them only from competitive
 *   Strike).
 * - **The bots** (sim/ctf/bot-brain.ts) play the flags: attackers, a carrier's escort, defenders; whoever is near a
 *   dropped flag of its own returns it.
 * - **People come and go** as in Team Deathmatch: a bot keeps the place of one who is away, and has it for good if
 *   it never comes back; one who comes late plays at once.
 */
import { SANDBOX_KIT } from "../content/kits";
import { CTF_OPTIONS } from "../content/ctf";
import { SANDBOX_TEAMS } from "../content/teams";
import { CTF_BRAIN_ID } from "../ctf/bot-types";
import { startCtf, tickCtf } from "../ctf/match";
import { ctfSpawn } from "../ctf/spawn";
import { CTF_MODE, type CtfState } from "../ctf/types";
import { kitLoadout } from "../items/inventory";
import { matchOver, playing } from "./match";
import { MATCH_RETUNES } from "./retunes";
import { flingGun, scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef } from "./mode-registry";

export const CTF: GameModeDef<CtfState> = {
  id: CTF_MODE,
  name: "Capture the Flag",
  teams: SANDBOX_TEAMS,
  // Four a side with the player, on the yard: its three lanes between the two bases.
  bots: [3, 4],
  map: "dust-yard",
  options: CTF_OPTIONS,
  // Ammunition is counted, as in any game: infinite ammunition is the sandbox's (its panel's switch, the rules' default).
  rules: { infiniteAmmo: false },
  // (Its limits and its wait, changed in play: the match reads them again at once — sim/ctf/match.ts.)
  retunes: { ...MATCH_RETUNES, respawn: "now" },
  // (Closures, not the functions themselves: the modes' modules import each other through the sim, so nothing here is read before a call.)
  setup: (ctx, o) => startCtf(ctx, o),
  loadout: (_ctx, s) => kitLoadout(SANDBOX_KIT, s.spawnPrimary),
  spawnAt: (ctx, s, _st, joining) => ctfSpawn(ctx, s, joining),
  respawnDelay: (_ctx, _s, st) => st.respawn,
  onKill: (ctx, victim, info, st, assist) => {
    if (playing(st)) scoreEnemyKill(ctx, victim, info, assist, false);
  },
  onDeath: (ctx, victim, info) => flingGun(ctx, victim, info),
  frozen: (_ctx, st) => matchOver(st),
  tick: (ctx, st) => tickCtf(ctx, st),
  // They play the flags (sim/ctf/bot-brain.ts); something summoned keeps its own mind.
  brain: (_ctx, s) => (s.summon === null ? CTF_BRAIN_ID : undefined),
  link: true,
  // A player away: a bot keeps its place and hands it back; gone, the bot has it for good — the sides stay even.
  away: "bot",
  gone: "bot",
  hurry: false,
};
