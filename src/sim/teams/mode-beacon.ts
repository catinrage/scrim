/**
 * Beacon — hold the light (sim/beacon/): two teams, respawning, fight over one strong light that moves every minute.
 *
 * - **Teams**: the sandbox's two (or any number: `?teams=`), each allied with itself, hostile to the rest.
 * - **The light**: a lantern on a tripod burns on one of the map's beacon spots; its pool is the ring. Each second one
 *   team alone has living soldiers in it scores a point (two with three or more there); both in, it is contested and
 *   nobody scores. Every minute it goes out and lights on another spot, announced ten seconds before (sim/beacon/
 *   cycle.ts, score.ts).
 * - **What wins**: first to the score limit (200), or the most when the clock (10 min) runs out; level, sudden death
 *   (sim/beacon/rules.ts). Kills score nothing for the team (the killer's own tally counts them).
 * - **The hour**: dusk by default (its `env`): the beacon's light is what shows its holders from afar, and what does
 *   not stand in it is lost in the dusk past eight or nine metres — the dark rule's, as for every light (sim/dark-sight.ts).
 * - **Kit and respawn**: Team Deathmatch's kit; the dead come back in 5 s at their team's spawns.
 * - **The bots** play the light (`brain`: sim/beacon/bot-brain.ts): race to it and to the next spot, hold it from its
 *   edge in cover, push into it to contest, flank, retake. Their torches stay off (`botLamps`): the dark round the
 *   light is the game.
 * - **Everyone knows** where the light burns, where it goes next and who holds it (its state is public: no `project`);
 *   bodies are drawn only where seen.
 * - **People come and go** as in Team Deathmatch: a bot keeps the place of one who is away, and has it for good.
 */
import { BEACON_HOURS, BEACON_OPTIONS, BEACON_RESPAWN } from "../content/beacon";
import { SANDBOX_KIT } from "../content/kits";
import { SANDBOX_TEAMS } from "../content/teams";
import { BEACON_BRAIN_ID } from "../beacon/bot-types";
import { startBeacon, tickBeacon } from "../beacon/rules";
import { BEACON_MODE, type BeaconState } from "../beacon/types";
import { kitLoadout } from "../items/inventory";
import { spawnInTurn } from "../respawn";
import { matchOver, playing } from "./match";
import { MATCH_RETUNES } from "./retunes";
import { flingGun, scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef } from "./mode-registry";

export const BEACON: GameModeDef<BeaconState> = {
  id: BEACON_MODE,
  name: "Beacon",
  teams: SANDBOX_TEAMS,
  options: BEACON_OPTIONS,
  // Ammunition is counted, as in any game: infinite ammunition is the sandbox's (its panel's switch, the rules' default).
  rules: { infiniteAmmo: false },
  retunes: MATCH_RETUNES,
  env: BEACON_HOURS.dusk,
  // Five a side with the player, on the yard.
  bots: [4, 5],
  map: "dust-yard",
  // (Closures, not the functions themselves: the modes' modules import each other through the sim, so nothing here is read before a call.)
  setup: (ctx, o) => startBeacon(ctx, o),
  loadout: (_ctx, s) => kitLoadout(SANDBOX_KIT, s.spawnPrimary),
  spawnAt: (ctx, s, _st, joining) => spawnInTurn(ctx, s, joining),
  respawnDelay: () => BEACON_RESPAWN,
  // A kill is the killer's to count; the team scores by the light alone.
  onKill: (ctx, victim, info, st, assist) => {
    if (playing(st)) scoreEnemyKill(ctx, victim, info, assist, false);
  },
  onDeath: (ctx, victim, info) => flingGun(ctx, victim, info),
  frozen: (_ctx, st) => matchOver(st),
  tick: (ctx, st) => tickBeacon(ctx, st),
  // They play the light (sim/beacon/bot-brain.ts); something summoned keeps its own mind.
  brain: (_ctx, s) => (s.summon === null ? BEACON_BRAIN_ID : undefined),
  // The dark round the light is the game: the bots' torches stay off, as a player's does unless it is switched on.
  botLamps: false,
  link: true,
  // A player away: a bot keeps its place and hands it back; gone, the bot has it for good — the sides stay even.
  away: "bot",
  gone: "bot",
};
