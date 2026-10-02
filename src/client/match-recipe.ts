/**
 * The match a game opens (sim/recipe.ts), from what its page asks for: the
 * mode's teams unless the page names others, the settings' rules, hour and
 * weather, the player in its picked kit, then the mode's own roster unless
 * the page asks for one (the sandbox's: Viper). A replay brings its match
 * whole — `GameOptions.match`, the recorded recipe —: nothing of the settings
 * goes into it. A backdrop has no player.
 *
 * (What the server makes of it is the server's: client/listen.ts in the page,
 * server/dedicated.ts elsewhere — a match joined there is told to the client,
 * which opens on `GameOptions.match` as a replay does: client/session/spec.ts.)
 */
import type { MapData } from "../sim/map-types";
import type { MatchRecipe } from "../sim/recipe";
import { modeById } from "../sim/teams/modes";
import { teamStates } from "../sim/teams/teams";
import type { GameOptions } from "./game-options";
import { modeHudOf } from "./looks/mode-huds";
import { pickedSkin, teamLook } from "./looks/team-looks";
import { matchOptions } from "./match-settings";
import type { SandboxSettings } from "./settings";

export function recipeOf(opts: GameOptions, mode: string, map: MapData, settings: Readonly<SandboxSettings>, backdrop: boolean): MatchRecipe & { map: MapData } {
  if (opts.match) return { ...opts.match, map };
  const teams = opts.teams ?? modeById(mode).teams;
  const skin = pickedSkin(settings, teamLook({ teams: teamStates(teams), relations: [] }, 0));
  return {
    mode,
    map,
    bots: opts.bots ?? modeHudOf(mode).bots,
    seed: opts.seed,
    options: {
      ...matchOptions(settings),
      ...(opts.teams ? { teams: opts.teams } : {}),
      ...(opts.freeForAll ? { freeForAll: true } : {}),
      ...(opts.modeOptions ? { modeOptions: opts.modeOptions } : {}),
      ...(opts.spawnProtection !== undefined ? { spawnProtection: opts.spawnProtection } : {}),
      players: backdrop ? [] : [{ name: "Player", team: 0, skin }],
    },
  };
}
