/**
 * What a match is made of, as the session keeps it (client/session/session.ts):
 * the options its game is built with, and how the next match follows from it —
 * the same again (a restart), or another mode or another map in its place
 * (the sandbox panel's pickers). Pure: no game, no page.
 */
import { DEFAULT_MAP_ID, mapById, mapSuits } from "../../maps";
import { capRoster } from "../../sim/recipe";
import { DEFAULT_MODE, modeById } from "../../sim/teams/modes";
import type { GameOptions } from "../game-options";
import type { JoinedMatch } from "../join/join";
import { modeHudOf } from "../looks/mode-huds";
import type { SandboxSettings } from "../settings";
import type { MatchChange } from "../system";

/**
 * A match's plan: the game's options, without what the session adds as it builds one (its host, its audio, the
 * boot's timer). (The main menu's own "setup" — ui/shell/setup.ts — becomes one as the player presses Start.)
 */
export type MatchPlan = Omit<GameOptions, "host" | "audio" | "timeline" | "deferLevel" | "backdrop">;

/** A match to make: what this one is built with (`options`), and the plan the next change or restart starts from. */
export interface MatchSpec {
  readonly options: MatchPlan;
  readonly plan: MatchPlan;
}

/** A plan as it is: the match is built with it, and the next starts from it. */
export const specOf = (plan: MatchPlan): MatchSpec => ({ options: plan, plan });

/**
 * A server's match, joined (client/join/join.ts): the game is built on the server's own map and mode, opened by the
 * way the join hands over; the plan — whom to join — is what a retry starts from.
 */
export const joinedSpec = (plan: MatchPlan, match: Pick<JoinedMatch, "map" | "mode" | "open" | "pack">): MatchSpec => ({
  options: { ...plan, map: match.map, mode: match.mode, open: match.open, ...(match.pack ? { pack: match.pack, ...(match.pack.data ? { packageData: match.pack.data } : {}) } : {}) },
  plan,
});

/** A match as it stands, for the one that takes its place on a restart. */
export interface MatchNow {
  /** The settings as the player has them now (the sandbox's toggles, the hour, the weather). */
  readonly settings: Readonly<SandboxSettings>;
  /** Bots per team in play now (the player's own soldier is not one). */
  readonly bots: readonly number[];
}

/**
 * The match again: the same plan, built with the roster and the settings as they stand — what the player changed in
 * the panel stays changed, as it does through the sandbox's own restart. The plan itself is left as it was: a mode
 * picked later starts from what the page opened, not from this match's toggles.
 */
export function restartSpec(plan: MatchPlan, now: MatchNow): MatchSpec {
  const bots = capRoster(now.bots);
  return { options: { ...plan, bots, settings: { ...now.settings }, prefs: {} }, plan };
}

/**
 * Another match in this one's place (ui/mode-picker.ts): another mode brings its own teams, roster and knobs — the
 * plan's are dropped, as the page's address dropped them when it reloaded for this —, a map named stays when the
 * mode is played on it (a heist does not move to a yard: the mode's own map opens); another map changes the map
 * alone. An unknown mode or map throws (the registries').
 */
export function changedSpec(plan: MatchPlan, to: MatchChange): MatchSpec {
  let next: MatchPlan = plan;
  if (to.mode !== undefined && to.mode !== (plan.mode ?? DEFAULT_MODE)) {
    const { bots: _bots, teams: _teams, freeForAll: _ffa, modeOptions: _knobs, map, ...rest } = plan;
    const mode = modeById(to.mode).id;
    // (A map the mode is not played on goes with them: its own opens instead — `MapDef.modes`.)
    next = { ...rest, mode, ...(map && mapSuits(map, mode) ? { map } : {}) };
  }
  if (to.map !== undefined) next = { ...next, map: mapById(to.map) };
  return specOf(next);
}

/** What the curtain says while a match is made: its map, and its game. */
export interface WorldLabel {
  /** Large: where ("Dust Yard"). */
  readonly title: string;
  /** Small, over it: what ("Team Deathmatch"). */
  readonly note: string;
  /** The mode being made, whose tips show meanwhile (ui/tips); none: the general ones (the menu). */
  readonly mode?: string;
}

/** The label of the match `plan` makes: its map's name (the mode's own map when it names none) and its mode's. */
export function matchLabel(plan: MatchPlan): WorldLabel {
  const mode = plan.mode ?? DEFAULT_MODE;
  const map = plan.map ?? mapById(modeHudOf(mode).map ?? DEFAULT_MAP_ID);
  return { title: map.name, note: modeById(mode).name, mode };
}
