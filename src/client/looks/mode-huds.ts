/**
 * Mode HUDs (docs/design/foundation.md §3.10 "HUD and icons": `MODE_HUDS`;
 * P6b): what the HUD shows of the game mode in play, by its id — a small,
 * generic model every mode's HUD fills and one view prints (ui/mode-hud.ts):
 * a bar at the top centre (the mode's name and goal, score tiles for its
 * sides, a clock, a short leaderboard) and a banner at the centre (a match's
 * end: who won, how, the podium, the next match's countdown). Capture the
 * flag's flags, zombies' waves, defusal's rounds and bomb and the hostages
 * plug in the same way: a mode HUD reading its own state
 * (`state.mode.state`), filling this model.
 *
 * A code registry (a HUD is a function of the state), keyed by the sim's
 * mode ids; the sandbox shows nothing (its HUD is null). Each mode HUD also
 * says how many bots a page opens with in it (`?bots=` overrides).
 */
import type { SimState } from "../../sim/state";
import { DEFAULT_MODE, modes } from "../../sim/teams/modes";
import type { BotRoster } from "../game";
import type { NightEye } from "../night-eye";
import { HEIST_NIGHT_EYE } from "./heist/night";
import { heistHud } from "./mode-hud-heist";
import { dmHud, tdmHud } from "./mode-hud-match";

/** What a mode HUD reads: the sim's state. */
export type ModeView = Readonly<Pick<SimState, "mode" | "teams" | "relations" | "soldiers" | "time">>;

/** A score on the bar, the leaderboard or the podium: a team's or a soldier's. */
export interface ModeScore {
  /** "Raiders", "Viper", "You". */
  readonly label: string;
  readonly value: number;
  /** Its colour (its team look's CSS); null: plain bone. */
  readonly color: string | null;
  /** The local player's side (its team, or itself). */
  readonly mine: boolean;
  /** Ahead of everyone else (not level with anyone). */
  readonly lead: boolean;
  /** Its place (1: first; ties share one); 0: not ranked. */
  readonly rank: number;
  /** A small word beside its label, in the plain face: a deathmatch player's place ("5th"). */
  readonly note?: string;
}

/** The banner at a match's end. */
export interface ModeBanner {
  /** Small caps over the title: "Match over". */
  readonly eyebrow: string;
  /** "Raiders win", "Viper wins", "You win", "Draw". */
  readonly title: string;
  /** The winner's colour (its team look's); null: bone (a draw). */
  readonly color: string | null;
  /** How it went for the local player: its tone. */
  readonly outcome: "win" | "loss" | "draw";
  /** How it was won: "25 – 19 · the score limit". */
  readonly detail: string;
  /** Seconds until the next match (null: none comes). */
  readonly next: number | null;
  /** The match's best (up to three), first first. */
  readonly podium: readonly ModeScore[];
  // appended (Heist: a result that is a rating and its facts, not a podium)
  /** Its stars: `earned` of `of` (a heist's three for a clean job). Absent: none. */
  readonly rating?: { readonly earned: number; readonly of: number };
  /** What it was worth, line by line under the rating: "Time" "1:52", "Alarms" "none" … Absent: none. */
  readonly facts?: readonly ModeFact[];
  /** What to do now, where no next match comes by itself ("Esc · Restart"). Absent: nothing. */
  readonly hint?: string;
}

/** One line of a result: what was counted, and what it came to (as it is printed). */
export interface ModeFact {
  readonly label: string;
  readonly value: string;
}

/** The HUD of a mode now (generic: every mode's HUD fills one). */
export interface ModeHudModel {
  /** The mode's name: "Team Deathmatch". */
  readonly title: string;
  /** What wins: "First to 25". */
  readonly goal: string;
  /** Time left (s) and whether it is running out; null: no clock. */
  readonly clock: { readonly seconds: number; readonly urgent: boolean } | null;
  /** The bar's tiles, left to right (the clock sits in their middle). */
  readonly scores: readonly ModeScore[];
  /** A short leaderboard under the bar (a deathmatch's top and the local player); empty: none. */
  readonly board: readonly ModeScore[];
  /** The banner at the centre (a match's end); null while it plays. */
  readonly banner: ModeBanner | null;
}

/** How the main menu lists a game (ui/shell/games.ts): the shell reads it, never a list of its own. */
export interface ModeMenu {
  /** Its title in the list of games: "Team Deathmatch". */
  readonly title: string;
  /** One line under it. */
  readonly blurb: string;
  /** The view behind the menu while it is picked (a BACKDROPS id: client/looks/backdrops.ts). */
  readonly backdrop: string;
  // appended (Heist: not two sides playing to a score)
  /** Its short facts in the list, in place of those read off the mode (its teams, what wins it): "Stealth", "No weapons". The map is added after them. */
  readonly facts?: readonly string[];
}

/** A mode's HUD: its model now, for local soldier `localId` (null: nothing to show), and the bots a page opens with. */
export interface ModeHud {
  /** The mode it shows (the sim's MODES id). */
  readonly id: string;
  /** The bots a page opens with in this mode, per team in play (?bots= overrides; client/game.ts). */
  readonly bots: BotRoster;
  /** The map a page opens with in this mode (?map= overrides; absent: the default map): an arena for the deathmatches. */
  readonly map?: string;
  // appended (the shell: the main menu's list of games, ui/shell/games.ts)
  /** Its entry in the main menu; absent: the menu does not offer it. */
  readonly menu?: ModeMenu;
  // appended (Heist: a night played in the dark has to be read)
  /** How its night is drawn for an eye used to the dark (client/night-eye.ts): the picture only. Absent: as the sky has it. */
  readonly nightEye?: NightEye;
  model(view: ModeView, localId: number): ModeHudModel | null;
}

/** The sandbox: nothing of its own on the HUD, the sandbox's one enemy (Viper). */
const SANDBOX_HUD: ModeHud = {
  id: DEFAULT_MODE,
  bots: [0, 1],
  menu: { title: "Sandbox", blurb: "Every weapon, vehicle and tool, and a panel to bend the rules. No clock, no score.", backdrop: "yard-square" },
  model: () => null,
};

/** Every mode's HUD, by mode id. */
export const MODE_HUDS: Readonly<Record<string, ModeHud>> = {
  [SANDBOX_HUD.id]: SANDBOX_HUD,
  tdm: {
    id: "tdm",
    bots: [2, 3],
    map: "dust-yard",
    menu: { title: "Team Deathmatch", blurb: "Two sides and one yard. Every kill scores for your team; the first to the limit takes it.", backdrop: "yard-east" },
    model: tdmHud,
  },
  dm: {
    id: "dm",
    bots: [5],
    map: "dust-yard",
    menu: { title: "Deathmatch", blurb: "Everyone for themselves. No friends, no shared sight, and a spawn far from the guns.", backdrop: "yard-arcade" },
    model: dmHud,
  },
  // appended (Heist, sim/teams/mode-heist.ts): one thief — the player — against five guards on their rounds, on its
  // level, the Depot (the mode's own roster and map; its night is its environment's, its one smoke its rules'; the
  // picture of that night is its night eye's).
  heist: {
    id: "heist",
    bots: [0, 5],
    map: "depot",
    menu: {
      title: "Heist",
      blurb: "A depot at night, five guards on their rounds, one safe. Get in, crack it, carry the loot out unseen.",
      backdrop: "depot-yard",
      facts: ["Stealth", "No weapons"],
    },
    nightEye: HEIST_NIGHT_EYE,
    model: heistHud,
  },
};

/** The HUD of mode `id` (a mode without one shows nothing, as the sandbox). */
export const modeHudOf = (id: string): ModeHud => MODE_HUDS[id] ?? { id, bots: SANDBOX_HUD.bots, model: SANDBOX_HUD.model };

/** The modes a page can play, in the order a picker lists them: id and name (the sim's). */
export const modeChoices = (): readonly { readonly id: string; readonly name: string }[] =>
  Object.keys(MODE_HUDS)
    .filter((id) => modes()[id])
    .map((id) => ({ id, name: modes()[id]!.name }));
