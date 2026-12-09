/**
 * Promote Main Menu Play & Host launches for migrated first-party games (`tdm`, `dm`, `elimination`, `sandbox`,
 * `ctf`, `beacon`) onto the blank `"scripted"` runtime + 100% Scrim Surface Standard HUD.
 *
 * Keeps `setupPlan()` pure for existing menu/URL contracts while making clicking Play or Host run the exact
 * same public SDK packages (`games/<id>/`) as community custom games.
 */
import { FIRST_PARTY_PREFIX } from "../../client/addons";
import type { HostSetup } from "../../client/desktop-api";
import type { MatchPlan } from "../../client/session/spec";
import { firstPartyGame } from "../../custom-games/catalog";
import { mapById } from "../../maps";
import { ruleParts } from "../../sim/match-rules";
import { capRoster } from "../../sim/recipe";
import { SCRIPTED_MODE } from "../../sim/teams/mode-scripted";
import type { GameEntry } from "./games";
import type { MatchSetup } from "./setup";

/**
 * Upgrade a Play `MatchPlan` to run its first-party pure-scripted package on `"scripted"`, preserving every
 * map, bot count, rule toggle, variant limit, weather, hour, and extra addon script chosen by the player.
 */
export function promotePlayPlan(plan: MatchPlan, game: GameEntry, setup: MatchSetup): MatchPlan {
  if (game.isPackage || game.script || game.baseMode !== undefined) return plan;
  const sourceMode = plan.mode ?? game.id;
  const fp = firstPartyGame(sourceMode);
  if (!fp) return plan;
  const mf = fp.manifest;
  const resolved = plan.rules ? ruleParts(sourceMode, plan.rules) : { rules: {}, modeOptions: {} };
  const packageRules = {
    ...(mf.rules ?? {}),
    ...(plan.packageRules ?? {}),
    ...resolved.rules,
  };
  const modeOptions = {
    ...(mf.modeOptions ?? {}),
    ...(plan.modeOptions ?? {}),
    ...resolved.modeOptions,
  };
  const tag = `${FIRST_PARTY_PREFIX}${fp.id}`;
  const scripts = [tag, ...(plan.scripts ?? []).filter((s) => s !== tag)];
  return {
    ...plan,
    mode: SCRIPTED_MODE,
    map: plan.map ?? mapById(setup.map),
    bots: plan.bots ?? capRoster(setup.bots),
    ...(mf.teams && mf.teams.length > 0 ? { teams: [...mf.teams] } : {}),
    ...(mf.relations === "ffa" ? { freeForAll: true } : {}),
    ...(Object.keys(packageRules).length > 0 ? { packageRules } : {}),
    ...(Object.keys(modeOptions).length > 0 ? { modeOptions } : {}),
    scripts,
  };
}

/**
 * Upgrade a desktop Host `HostSetup` to pass `--game=<id>` to `scrim-server` for migrated first-party games.
 */
export function promoteHostSetup(setup: HostSetup, game: GameEntry): HostSetup {
  if (setup.addon || game.isPackage || game.script || game.baseMode !== undefined) return setup;
  const fp = firstPartyGame(setup.mode);
  if (!fp) return setup;
  return { ...setup, game: fp.id };
}
