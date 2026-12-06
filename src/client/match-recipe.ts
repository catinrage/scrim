/**
 * The match a game opens (sim/recipe.ts), from what its page asks for: the
 * mode's teams unless the page names others, the settings' rules, hour and
 * weather, the player in its picked kit, then the mode's own roster unless
 * the page asks for one (the sandbox's: Viper), and the mode options it draws
 * afresh for each match (a heist's shuffle). A replay brings its match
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
import { recipeRules } from "./match-rules";
import { matchOptions } from "./match-settings";
import type { SandboxSettings } from "./settings";

/** A fresh draw for a mode option the page draws itself: 1 .. 2³¹ − 1 (0 is the level as drawn). Outside the sim: the page's own dice, recorded in the match's recipe. */
export const freshDraw = (): number => 1 + Math.floor(Math.random() * 0x7ffffffe);

export function recipeOf(opts: GameOptions, mode: string, map: MapData, settings: Readonly<SandboxSettings>, backdrop: boolean): MatchRecipe & { map: MapData } {
  if (opts.match) return { ...opts.match, map };
  const teams = opts.teams ?? modeById(mode).teams;
  const skin = pickedSkin(settings, teamLook({ teams: teamStates(teams), relations: [] }, 0));
  const fromSettings = matchOptions(settings);
  // The match rules it is played with (client/match-rules.ts): the sim's rules over the settings', the mode's knobs over the page's.
  const ruled = recipeRules(mode, opts.rules);
  const modeOptions: Record<string, number> = { ...opts.modeOptions, ...ruled.modeOptions };
  // What the mode draws afresh for each match (a heist's shuffle: client/looks/mode-huds.ts `fresh`), unless the page names it.
  for (const k of modeHudOf(mode).fresh ?? []) if (modeOptions[k] === undefined) modeOptions[k] = freshDraw();
  return {
    mode,
    map,
    bots: opts.bots ?? modeHudOf(mode).bots,
    seed: opts.seed,
    options: {
      ...fromSettings,
      rules: { ...fromSettings.rules, ...(opts.packageRules ?? {}), ...ruled.rules },
      ...(opts.teams ? { teams: opts.teams } : {}),
      ...(opts.freeForAll ? { freeForAll: true } : {}),
      ...(Object.keys(modeOptions).length > 0 ? { modeOptions } : {}),
      ...(opts.spawnProtection !== undefined ? { spawnProtection: opts.spawnProtection } : {}),
      players: backdrop ? [] : [{ name: "Player", team: 0, skin }],
    },
  };
}
