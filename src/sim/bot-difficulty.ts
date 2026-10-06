/**
 * Bot difficulty (the playtest round, 2026-09-29): how bots perceive and
 * fight, as data — BOT_DIFFICULTIES (content/difficulties.ts: Easy, Normal,
 * Hard, Expert), read through `difficultyOf`, never a branch on a name.
 *
 * A definition sets a bot's reaction, its aim (error, how fast it settles,
 * turning, tracking a moving target), its spray control (bursts, pauses,
 * pulling against the kick, firing only once slow, taps at range), its
 * awareness (hearing reach, pre-aiming where it lost sight of someone, looking
 * round corners), its utility (grenades) and how it moves in a fight (strafing,
 * crouching). Normal is exactly the bots from before the table (the golden
 * master holds them to it). Every difficulty stays under the fair-vision
 * rules (sim/bot-senses.ts): a bot sees only what is on its screen, through
 * smoke, flash and fog as they are — and fires only at what it saw, never at
 * a sound (sim/bot-memory.ts).
 *
 * Where it is set: `rules.botDifficulty`, every bot's (the sandbox's F1 ›
 * Bots, `?difficulty=`), under a team's own (`rules.teamBotDifficulty`, by
 * team index: what a game mode may set). `difficultyOf` is the one place a
 * bot's difficulty is read, so a per-bot one later is one more line there.
 */
import { BOT_DIFFICULTIES } from "./content";
import type { SimRules } from "./state";
import type { KnownSoldier } from "./known";

type Span = readonly [number, number];

export interface BotDifficultyDef {
  readonly id: string;
  /** What the sandbox panel and the status line call it. */
  readonly name: string;

  // ------------------------------------------------------------ reaction
  /** Seconds before the first shot at an enemy it has just spotted (drawn from the span). */
  readonly react: Span;
  /** The same enemy seen again soon after it hid (BOT.reacquire): a quicker span. */
  readonly reactAgain: Span;

  // ----------------------------------------------------------------- aim
  /** Turn rate (rad/s). */
  readonly turnRate: number;
  /** Aim error (rad): on first sight, on a quick re-sight, its floor, and how fast it settles (1/s) while the target stays in sight. */
  readonly aimErrorStart: number;
  readonly aimErrorReacquire: number;
  readonly aimErrorMin: number;
  readonly aimSettle: number;
  /** How fast the error sways from side to side (rad/s). */
  readonly aimSway: number;
  /** Tracking: it aims where a moving target was this many seconds ago (0: where it is). */
  readonly trackLag: number;

  // ------------------------------------------------------- spray control
  /** Rounds per burst: its gun's (ItemDef.bot.burst) times this, at least one. */
  readonly burst: number;
  /** Seconds between bursts (drawn from the span). */
  readonly pause: Span;
  /** Share of its gun's kick (the recoil pattern) it pulls against (0: none). */
  readonly recoilControl: number;
  /** It shoots only below this share of its gun's run speed (0.55 and slower: moving costs no accuracy; 1: at any speed). */
  readonly fireSpeed: number;
  /** Trigger discipline: beyond this share of the range its gun likes (ItemDef.bot.range), single taps (0: bursts at any range). */
  readonly tapBeyond: number;

  // ----------------------------------------------------------- awareness
  /** Share of the hearing ranges (SENSES: gunfire, footsteps, blasts). */
  readonly hearing: number;
  /** Going to look where it last SAW someone, it aims at the spot as it goes (pre-aims), not where it walks (after a mere sound it looks where it walks: sim/bots.ts `search`). */
  readonly preAim: boolean;
  /** Patrolling, it looks round the next corner of its path before it gets there. */
  readonly checkCorners: boolean;

  // ------------------------------------------------------------- utility
  /** Grenades it throws where it lost an enemy (item ids on its belt, first carried first; none: never). */
  readonly grenades: readonly string[];
  /** Seconds between two of its throws, at least. */
  readonly grenadeCooldown: number;

  // --------------------------------------------------- moving in a fight
  /** Share of its strafe choices that move, half each way (the rest stand). */
  readonly strafe: number;
  /** It crouches, when `rules.botsCrouch` lets bots (sim/bot-stance.ts): behind low cover to reload, to shoot far. */
  readonly crouch: boolean;

  // ---------------------------------------------------- an objective (appended: Strike's bomb, sim/strike/bot-*.ts)
  readonly objective: BotObjectiveDef;
}

/** How a bot plays an objective (Strike's bomb: sim/strike/bot-team.ts). (Looking round corners on the way is `checkCorners`.) */
export interface BotObjectiveDef {
  /** Seconds before it acts on news — the bomb planted or seen, the attack turned (drawn from the span). */
  readonly decide: Span;
  /** Seconds more before a defender leaves its post for another site (a rotation; drawn from the span). */
  readonly rotate: Span;
  /** How much the attackers' pick of a site leans to the one they reach well ahead of the defenders (0: none). */
  readonly siteSense: number;
  /** The attack turns to another site when its team has seen this many defenders at its own before it gets there (0: never). */
  readonly switchSeen: number;
}

/** Every bot's difficulty unless told otherwise: the bots from before the table. */
export const DEFAULT_DIFFICULTY = "normal";

/** A difficulty by id; an unknown one is Normal. */
export const difficultyById = (id: string): BotDifficultyDef => BOT_DIFFICULTIES.find(id) ?? BOT_DIFFICULTIES.get(DEFAULT_DIFFICULTY);

/** The difficulty bot `s` plays at: its team's (`rules.teamBotDifficulty`), else every bot's (`rules.botDifficulty`). */
export function difficultyOf(rules: Pick<SimRules, "botDifficulty" | "teamBotDifficulty">, s: Pick<KnownSoldier, "team">): BotDifficultyDef {
  // (A rules object from before the per-team entry, a snapshot say, has none: every bot's then.)
  const own = rules.teamBotDifficulty?.[s.team];
  return difficultyById(own !== undefined && own !== "" ? own : rules.botDifficulty);
}
