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
import { STRIKE_SHORT } from "../../sim/content/strike";
import { STRIKE_MODE, STRIKE_PRACTICE_MODE } from "../../sim/strike/types";
import { NIGHTFALL_MODE } from "../../sim/nightfall/types";
import { DEFAULT_MODE, modes, type ModeOptions } from "../../sim/teams/modes";
import type { BotRoster } from "../game";
import type { NightEye } from "../night-eye";
import { HEIST_NIGHT_EYE } from "./heist/night";
import { HEIST_REMEMBERS, heistHud } from "./mode-hud-heist";
import { dmHud, tdmHud } from "./mode-hud-match";
import { wildcardHud } from "./mode-hud-wildcard";
import { tutorialHud, type ModeLesson } from "./mode-hud-tutorial";
import { TUTORIAL_MODE } from "../../sim/tutorial/types";
import { eliminationHud, roundsHud } from "./mode-hud-rounds";
import { ELIMINATION_SHORT } from "../../sim/content/elimination";
import { strikeHud } from "./mode-hud-strike";
import { BEACON_HUD } from "./mode-hud-beacon";
import { NIGHTFALL_HUD } from "./nightfall/hud";
import { ctfHud } from "./mode-hud-ctf";
import { brHud } from "./mode-hud-br";
import { BR_MODE } from "../../sim/br/types";
import { SCRIPTED_MODE } from "../../sim/teams/mode-scripted";
import { scriptedHud } from "./mode-hud-scripted";
import { CTF_LONG, CTF_QUICK } from "../../sim/content/ctf";
import { CTF_MODE } from "../../sim/ctf/types";
import type { ModeAlert, ModeCameraLock, ModeCarry, ModeEye, ModeGem, ModeObjective, ModeWatcher } from "./mode-stealth";
import type { KnownState } from "../../sim/known";

/**
 * What a mode HUD reads: the sim's state (its `entities` too, appended: a heist's safe, its loot, its ways out). Who
 * is in the match, by name and score, is its roster (sim/interest/roster.ts `rosterOf`: a state a server sent holds
 * only the bodies its player may know).
 */
export type ModeView = Readonly<Pick<KnownState, "mode" | "teams" | "relations" | "soldiers" | "time" | "entities" | "roster">> & { readonly rules?: Readonly<Pick<KnownState["rules"], "playAfterEnd">> } & {
  // appended (Wildcard: a scripted game's HUD reads what its script shows everyone — sim/scripts/shown.ts)
  readonly scripts?: Readonly<Pick<NonNullable<KnownState["scripts"]>, "bags">>;
};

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
  // appended (Wildcard: who of a side still stands, at a glance)
  /** A pip for each of its players, `lit` of them alive (lit first). Absent: none. */
  readonly pips?: { readonly lit: number; readonly of: number };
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
  // appended (Heist's result in the kit's print, and the picture a loss is; the way on from it is the page's session's:
  // ui/mode-hud.ts `offer`)
  /**
   * How it is set: `kit` — the UI kit's print (ui/kit: its display face, its gold, hairline rules) at the centre;
   * `caption` — the same print as a caption under the scene, which is left to be seen (a thief in cuffs). Absent:
   * `announcement` — a compact winner above a playable arena, leaving the rest of the HUD visible. Absent: the
   * HUD's own.
   */
  readonly look?: "kit" | "caption" | "announcement";
  /** An optional bundled announcer clip, selected by the result's look. */
  readonly sound?: string;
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
  /** Seconds left (Infinity: a clock that never runs out — no time limit, the bar's ∞); null: no clock at all. */
  readonly clock: { readonly seconds: number; readonly urgent: boolean } | null;
  /** The bar's tiles, left to right (the clock sits in their middle). */
  readonly scores: readonly ModeScore[];
  /** A short leaderboard under the bar (a deathmatch's top and the local player); empty: none. */
  readonly board: readonly ModeScore[];
  /** The banner at the centre (a match's end); null while it plays. */
  readonly banner: ModeBanner | null;
  // appended (Heist: the stealth instruments, client/looks/mode-stealth.ts — each absent: not shown)
  /** The job in hand, at the top centre instead of the bar (the bar is not shown while this is). */
  readonly objective?: ModeObjective;
  /** The strip across the top while the guards are roused. */
  readonly alert?: ModeAlert;
  /** The light gem. */
  readonly gem?: ModeGem;
  /** What the local player carries that the job is about. */
  readonly carry?: ModeCarry;
  /** The guards' attention: a mark for each the local eye sees that has one. */
  readonly watch?: readonly ModeWatcher[];
  /** Compact security camera lock / spotted warning while a thief stands in a live beam. Absent: clear. */
  readonly cameraLock?: ModeCameraLock;
  // appended (Wildcard: a new game dealt every round, ui/mode-hud.ts `dealHtml`)
  /** The game in play, as a card dealt under the bar. Absent: none. */
  readonly deal?: ModeDeal;
  /** The bar's own dress, by name (css `.mode-bar[data-dress]`). Absent: the HUD's own. */
  readonly dress?: string;
  // appended (the Tutorial: ui/lesson-card.ts)
  /** The lesson in hand, as the step card prints it (the bar is not shown while this is). Absent: none. */
  readonly lesson?: ModeLesson;
  // appended (Strike polish: round history / win-reason strip under the score tiles)
  /** Played rounds in order, each with winning team colour and win-reason mark. Absent: none. */
  readonly history?: readonly ModeRoundMark[];
}

/** One played round on the mode bar's round-history strip (Strike). */
export interface ModeRoundMark {
  readonly round: number;
  readonly color: string | null;
  readonly mine: boolean;
  readonly reason: string;
  /** Compact cue for why the round ended ("×" eliminated, "◷" time, "✹" exploded, "✓" defused). */
  readonly mark: string;
  /** Readable label for tooltips and assistive tech. */
  readonly label: string;
  /** True after the last round of the first half (renders a halftime divider). */
  readonly halfBreak?: boolean;
}

/** A game dealt for a round (Wildcard's): a card under the bar, and a line under it while it matters. */
export interface ModeDeal {
  /** Its corner index, rank then suit: "Q", "♠". */
  readonly rank: string;
  readonly suit: string;
  /** Its suit is red (hearts, diamonds). */
  readonly red: boolean;
  /** "Shield Clash", and where: "Checkpoint". */
  readonly name: string;
  readonly place: string;
  /** What to read under it ("Riot shields and USP-S pistols …"); empty: nothing (once the fight is on). */
  readonly rule: string;
  /** A short word on what happens now ("Get ready", "Overtime · get to the centre"); empty: none. */
  readonly status: string;
  /** How the status reads: calm, urgent (red), or the local player's own ("You play next round"). */
  readonly tone: "calm" | "urgent" | "own";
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
  /** Its short facts in the list, in place of those read off the mode (its teams, what wins it): "Stealth", "Takedowns". The map is added after them. */
  readonly facts?: readonly string[];
  // appended (Strike: a game played in more than one form)
  /** The forms its setup offers, the first its own (ui/shell/setup.ts: the "Match" row); absent: it has one form. */
  readonly variants?: readonly ModeVariant[];
  /** Which Play tab lists this entry: `"mode"` (core tactical modes, default) or `"scenario"` (shipped official scenarios). */
  readonly category?: "mode" | "scenario";
  /** Experimental dev-only game (core/dev-gate.ts): hidden in Main public releases, shown in Dev builds. */
  readonly devOnly?: true;
  /** Shown as a top-level Main Menu entry instead of inside Play's mode/scenario tabs (Tutorial). */
  readonly mainMenu?: true;
  // appended (the Tutorial: where a new player begins)
  /** A short word beside its title in the list ("Start here"); absent: none. */
  readonly mark?: string;
  /** Picked, it starts at once, as it is set up by default (no setup screen: nothing in it to choose). */
  readonly direct?: boolean;
}

/** A form a game is played in, as its setup offers it: the same game with other knobs, or another mode of the registry in its place. */
export interface ModeVariant {
  /** Its id among the game's forms, and what the setup's row prints. */
  readonly id: string;
  readonly name: string;
  /** The mode it is played as, when that is another (a practice mode: its own id in MODES); absent: the game's own. */
  readonly mode?: string;
  /** The mode's knobs it is played with, over the mode's own (`modeOptions`); absent: none. */
  readonly options?: ModeOptions;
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
  // appended (Heist: what the HUD remembers and rings for the local player)
  /**
   * The kinds of entity whose place the local eye remembers once it has seen one (client/seen-things.ts: `ModeEye.seen`
   * answers from it) — a heist's safe and its loot. Absent: none.
   */
  readonly remembers?: readonly string[];
  /**
   * The local player's own noise is drawn at its true reach — every loud step it takes too — so it learns how far a
   * sound carries (ui/ui-events.ts, client/systems/own-noise.ts). Absent: only what its doors, switches and thrown
   * things make, as a plain ring.
   */
  readonly ownNoise?: boolean;
  // appended (Heist: each run its own — sim/heist/shuffle.ts)
  /**
   * Mode options a page draws afresh for each match it opens unless it names them (client/match-recipe.ts): a heist's
   * `shuffle`, so that each run lays out the safe and the loot its own way. Absent: none.
   */
  readonly fresh?: readonly string[];
  /** Its model now; `eye`: what the local player sees and has seen (absent: nothing — it marks nobody). */
  model(view: ModeView, localId: number, eye?: ModeEye): ModeHudModel | null;
}

/** The sandbox: nothing of its own on the HUD, the sandbox's one enemy (Viper). */
const SANDBOX_HUD: ModeHud = {
  id: DEFAULT_MODE,
  bots: [0, 1],
  menu: { title: "Sandbox", blurb: "Every weapon, vehicle and tool, and a panel to bend the rules. No clock, no score.", backdrop: "yard-square", category: "mode" },
  model: () => null,
};

/** Every mode's HUD, by mode id. */
export const MODE_HUDS: Readonly<Record<string, ModeHud>> = {
  [SANDBOX_HUD.id]: SANDBOX_HUD,
  tdm: {
    id: "tdm",
    bots: [2, 3],
    map: "dust-yard",
    menu: { title: "Team Deathmatch", blurb: "Two sides and one yard. Every kill scores for your team; the first to the limit takes it.", backdrop: "yard-east", category: "mode" },
    model: tdmHud,
  },
  dm: {
    id: "dm",
    bots: [5],
    map: "dust-yard",
    menu: { title: "Deathmatch", blurb: "Everyone for themselves. No friends, no shared sight, and a spawn far from the guns.", backdrop: "yard-arcade" },
    model: dmHud,
  },
  // Elimination (sim/teams/mode-elimination.ts): the base game of rounds — three a side with the player, on
  // the yard; one life a round. Its setup offers the match and a short one (content/elimination.ts).
  elimination: {
    id: "elimination",
    bots: [2, 3],
    map: "dust-yard",
    menu: {
      title: "Elimination",
      blurb: "Rounds, one life each. Wipe out the other team to take the round; the fallen are back for the next.",
      backdrop: "yard-east",
      facts: ["Rounds", "No respawn", "First to 8"],
      variants: [
        { id: "match", name: "Standard · first to 8" },
        { id: "short", name: "Short · first to 4", options: ELIMINATION_SHORT },
      ],
    },
    model: eliminationHud,
  },
  // appended (Heist, sim/teams/mode-heist.ts): one thief — the player — against nine guards on their rounds, on its
  // level, the Depot (the mode's own roster and map; its night is its environment's, its one smoke its rules'; the
  // picture of that night is its night eye's). Its HUD remembers where the safe and the loot were seen, and draws
  // the thief's own noise at its true reach.
  heist: {
    id: "heist",
    bots: [0, 9],
    map: "depot",
    menu: {
      title: "Heist",
      blurb: "A depot at night, nine guards, a safe that moves each run. Sap them from behind, get out before the police.",
      backdrop: "depot-yard",
      facts: ["Stealth", "Takedowns"],
      category: "scenario",
    },
    nightEye: HEIST_NIGHT_EYE,
    remembers: HEIST_REMEMBERS,
    fresh: ["shuffle"],
    model: heistHud,
  },
  // appended (Strike, sim/teams/mode-strike.ts): five against five in rounds, on the yard until its own map lands.
  // Its setup offers the match, the short match and practice — practice is a mode of its own in the registry (the
  // sandbox's tools are its alone: docs/plan D22), listed here so a page can open it, and not in the menu's games.
  [STRIKE_MODE]: {
    id: STRIKE_MODE,
    bots: [4, 5],
    map: "dust-strike",
    menu: {
      title: "Strike",
      blurb: "Five against five, in rounds. No coming back until the next one: buy well, hold your side, take the half.",
      backdrop: "yard-east",
      facts: ["5 v 5", "First to 13", "Rounds · money"],
      variants: [
        { id: "match", name: "Competitive · first to 13" },
        { id: "short", name: "Short · first to 7", options: STRIKE_SHORT },
        { id: "practice", name: "Practice · tools, free money, no clock", mode: STRIKE_PRACTICE_MODE },
      ],
      category: "mode",
    },
    model: strikeHud,
  },
  [STRIKE_PRACTICE_MODE]: { id: STRIKE_PRACTICE_MODE, bots: [4, 5], map: "dust-strike", model: strikeHud },
  // appended (Beacon, sim/teams/mode-beacon.ts: client/looks/mode-hud-beacon.ts)
  [BEACON_HUD.id]: BEACON_HUD,
  // appended (Nightfall, sim/teams/mode-nightfall.ts): survive until dawn — seven survivors with the player on the Depot,
  // the night's length the setup's "Match" row; its night drawn for an eye used to the dark (client/looks/nightfall/night.ts).
  [NIGHTFALL_MODE]: NIGHTFALL_HUD,
  // appended (Capture the Flag, sim/teams/mode-ctf.ts): four a side on the yard, a flag in each spawn room. Its setup
  // offers the match, a quick one and a long one (the captures that win and the clock: content/ctf.ts).
  [CTF_MODE]: {
    id: CTF_MODE,
    bots: [3, 4],
    map: "dust-yard",
    menu: {
      title: "Capture the Flag",
      blurb: "Take their flag, bring it home while yours is still there. Fall with it, and it lies where you fell.",
      backdrop: "yard-arcade",
      variants: [
        { id: "match", name: "Standard · first to 3 · 10 min" },
        { id: "quick", name: "Quick · first to 1 · 5 min", options: CTF_QUICK },
        { id: "long", name: "Long · first to 5 · 20 min", options: CTF_LONG },
      ],
    },
    model: ctfHud,
  },
  deadwatch: {
    id: "deadwatch", bots: [0, 0], map: "quarantine", model: () => null,
    menu: { title: "Deadwatch", blurb: "Endless infected waves. Scavenge, earn salvage and build your arsenal between breaches.", backdrop: "yard-square", facts: ["Solo survival", "Endless waves", "Salvage shop"], category: "scenario" },
  },
  wildcard: {
    id: "wildcard", bots: [7, 8], map: "wildcard", model: wildcardHud,
    menu: { title: "Wildcard", blurb: "A new game every round. Twelve kits, twelve arenas. Your team gets one life each.", backdrop: "yard-square", facts: ["8v8 teams", "12 games", "Random rotation"], category: "scenario" },
  },
  // appended (Shardfall, sim/teams/mode-shardfall.ts, played by examples/shardfall): ten heroes, a shop, rounds over a
  // falling shard on Meridian. The round bar is Elimination's; the heroes' own instruments are client/systems/shardfall.
  shardfall: {
    id: "shardfall", bots: [4, 5], map: "meridian", model: (v, id) => roundsHud(v, id, "Shardfall"),
    menu: { title: "Shardfall", blurb: "Ten heroes, each a kit of their own. Buy between rounds, fight over the shard when it falls.", backdrop: "yard-square", facts: ["5 v 5 heroes", "Abilities · items", "First to 7"],
      category: "scenario",
      devOnly: true,
      variants: [
        { id: "match", name: "Match · 5 v 5 · first to 7" },
        { id: "demo", name: "Demo · any hero, bots on call, no cooldowns", mode: "shardfall-demo" },
      ],
    },
  },
  // Its demo: a mode of its own (the script's panel; listed here so a page can open it), not in the menu's games.
  "shardfall-demo": { id: "shardfall-demo", bots: [0, 0], map: "meridian", model: (v, id) => roundsHud(v, id, "Shardfall · Demo") },
  // appended (the Tutorial, sim/teams/mode-tutorial.ts): a course of lessons on Dust Yard, the step card its HUD.
  // Lives on the Main Menu directly (not inside Play's mode tabs) and starts at once when picked.
  [TUTORIAL_MODE]: {
    id: TUTORIAL_MODE, bots: [0, 0], map: "dust-yard", model: (v) => tutorialHud(v),
    menu: {
      title: "Tutorial",
      blurb: "Learn the game a step at a time, then try a portal gun and a few stranger things.",
      backdrop: "yard-square",
      facts: ["Solo", "14 lessons", "About 10 min"],
      mainMenu: true,
      mark: "Start here",
      direct: true,
    },
  },
  // appended (Base war, sim/teams/mode-basewar.ts): two bases on Old Town, spawners that send squads down three lanes,
  // an HQ behind a shield. Its instruments are the commander view's (client/commander/), not a bar of its own.
  basewar: {
    id: "basewar", bots: [0, 0], map: "old-town", model: () => null,
    menu: {
      title: "Base War",
      blurb: "Build spawners, send squads down three lanes, take the pads and break the enemy HQ's shield.",
      backdrop: "yard-square",
      facts: ["You vs a bot commander", "200 units a side", "Old Town"],
      category: "scenario",
      devOnly: true,
    },
  },
  // appended (Battle Royale, sim/teams/mode-br.ts): 64-player drop on Riverbend (768 × 768 m).
  [BR_MODE]: {
    id: BR_MODE,
    bots: [23],
    map: "riverbend",
    menu: {
      title: "Battle Royale",
      blurb: "Drop over Riverbend, scavenge weapons and armour, outrun the closing storm, last survivor wins.",
      backdrop: "yard-square",
      facts: ["Solo FFA", "Plane drop", "Shrinking zone"],
      category: "mode",
      variants: [
        { id: "standard", name: "Standard · normal zone" },
        { id: "blitz", name: "Blitz · 2× faster zone", options: { pace: 2 } },
      ],
    },
    model: brHud,
  },

};

/** The HUD of mode `id` (a mode without one shows nothing, as the sandbox). */
export const modeHudOf = (id: string): ModeHud =>
  MODE_HUDS[id] ?? (id === SCRIPTED_MODE ? { id: SCRIPTED_MODE, bots: [3, 3], model: scriptedHud } : { id, bots: SANDBOX_HUD.bots, model: SANDBOX_HUD.model });

/** The modes a page can play, in the order a picker lists them: id and name (the sim's). */
export const modeChoices = (): readonly { readonly id: string; readonly name: string }[] =>
  Object.keys(MODE_HUDS)
    .filter((id) => modes()[id])
    .map((id) => ({ id, name: modes()[id]!.name }));
