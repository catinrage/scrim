/**
 * Game modes (foundation F6, P6b; docs/design/foundation.md §3.9): the rules
 * of a game — the teams in play and how they stand, the rules it plays with,
 * what a soldier (re)spawns with and where, how long the dead wait, what a
 * kill scores, what a death leaves behind, and its own clock, rounds and win
 * conditions — as one `GameModeDef`, looked up by the id the state names
 * (`state.mode.id`; MODES is `modes()`, a code registry).
 *
 * A sim is made with its mode (`new Sim(map, { mode })`, the Sandbox by
 * default: today's rules exactly). The sim asks it:
 *
 * - at construction and on reset: its teams and relations (unless the
 *   options name others), its rules under the options', then `setup` —
 *   its state, `state.mode.state`, plain JSON (hashed, snapshotted); at
 *   construction also its environment (`env`: the hour, the moon, the
 *   weather it is played in — how a mode sets "night": the dark rules follow
 *   the hour, sim/environment.ts);
 * - when a soldier joins or comes back: `loadout` (sim/loadout.ts
 *   `resetLoadout`) and `spawnAt` (sim/respawn.ts);
 * - at a death (sim/death.ts): `onKill` (the score, before the `death`
 *   event), `respawnDelay` (null: it waits for the mode — the next round),
 *   then, after the event, `onDeath` (what the body leaves: the gun flung);
 * - each tick: `frozen` before the soldiers act (nobody moves, fires or
 *   comes back while it holds: a match's end), `thinks` for each bot (a
 *   side a mode leaves without its AI: the heist's guards at their posts),
 *   `brain` for the mind it thinks with (a heist's guards: sim/brains.ts),
 *   and `tick` in the mode's phase (PHASE.Mode, after the world's; its
 *   clocks and win checks, which emit `mode` events).
 *
 * A mode's behaviour is code (this registry); its numbers are data where
 * they can be (content/kits.ts, content/modes.ts). Tests add toy modes under
 * `test-` ids (`addTestMode`) and take them out again (`removeTestMode`,
 * through tests/test-kinds.ts).
 */
import type { Assist } from "../assists";
import type { SimContext, SimRead } from "../context";
import type { DamageInfo } from "../damage/types";
import type { EnvSetup } from "../environment";
import type { LoadoutEntry } from "../items/inventory";
import type { SpawnSpot } from "../respawn";
import type { SimRules, SimState, Soldier } from "../state";
import { versus } from "./teams";
import type { Relation } from "./types";
import { DM } from "./mode-dm";
import { HEIST } from "./mode-heist";
import { DEADWATCH } from "./mode-deadwatch";
import { SANDBOX } from "./mode-sandbox";
import { STRIKE, STRIKE_PRACTICE } from "./mode-strike";
import { TDM } from "./mode-tdm";
import { WILDCARD_MODE } from "./mode-wildcard";
import { SHARDFALL_DEMO_MODE, SHARDFALL_MODE } from "./mode-shardfall";
import { BEACON } from "./mode-beacon";
import { NIGHTFALL } from "./mode-nightfall";
import { CTF } from "./mode-ctf";
import { ELIMINATION } from "./mode-elimination";
import { TUTORIAL } from "./mode-tutorial";
import { BASEWAR } from "./mode-basewar";
import { BATTLE_ROYALE } from "./mode-br";
import type { KnownSoldier } from "../known";
import type { RoundSpec, RoundsState } from "../rounds/types";
import { matchOf } from "./match";

/** Plain JSON: what a mode keeps in the state. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** A mode's own state (`state.mode.state`): plain JSON, every field always present. */
export type ModeState = { [key: string]: JsonValue };

/** A mode's knobs by name — a score limit, a time limit (s) …: its `options`, under `SimOptions.modeOptions`. */
export type ModeOptions = Readonly<Record<string, number>>;

/** The mode in play (`SimState.mode`): its id (MODES) and its state. */
export interface ModeInPlay {
  id: string;
  state: ModeState;
}

/** The mode a sim plays unless it is told otherwise: the sandbox. */
export const DEFAULT_MODE = "sandbox";

/** A game mode (see the header). Methods, so a mode typed by its own state fits the registry. */
export interface GameModeDef<S extends ModeState = ModeState> {
  /** "sandbox", "tdm", "dm" (later "ctf", "defuse", "hostage", "zombies"). */
  readonly id: string;
  /** Shown to players: "Team Deathmatch". */
  readonly name: string;
  /** The teams in play (TEAMS ids), in team-index order. */
  readonly teams: readonly string[];
  /** How team `a` stands toward team `b` (REL); absent: each team allied with itself, hostile to the rest. */
  relations?(a: number, b: number): Relation;
  /** The rules it plays with, over the defaults (`SimOptions.rules` go over these). */
  readonly rules?: Partial<SimRules>;
  /** The construction palette this mode allows. Absent: every registered building; an empty list allows none. */
  readonly buildings?: readonly string[];
  /** Allow planted-bomb objectives during this mode's live match (spawn groups 0 attack, 1 defend). */
  readonly bombs?: boolean;
  /** Its knobs and their defaults (`SimOptions.modeOptions` go over these; `setup` gets both). */
  readonly options?: ModeOptions;
  /**
   * The environment a sim of it has from the start (sim/environment.ts: the hour, the moon's light, the weather) —
   * a heist's night. `SimOptions.env` and a match's options go over it part by part. Absent: none of its own (a bare
   * sim has no environment; a match opens at golden hour in clear weather).
   */
  readonly env?: EnvSetup;
  /**
   * What a match of it opens with when its host says nothing (sim/recipe.ts): the bots per team in play (none
   * otherwise), and the map by its id (the map registry resolves it: src/maps `mapForMode`; the default map otherwise).
   */
  readonly bots?: readonly number[];
  readonly map?: string;
  /** Its state at the start (and after a reset), once the map is populated: flags, sites, zones would be spawned here. */
  setup(ctx: SimContext, options: ModeOptions): S;
  /** What a soldier joins and (re)spawns with, in the order carried. */
  loadout(ctx: SimContext, s: Soldier, st: S): readonly LoadoutEntry[];
  /** Where a soldier joins (`joining`) or comes back (null: nowhere — it stays down). */
  spawnAt(ctx: SimContext, s: Soldier, st: S, joining: boolean): SpawnSpot | null;
  /** Seconds a soldier who just died waits before it comes back (null: until the mode brings it back — the next round). */
  respawnDelay(ctx: SimRead, s: Readonly<KnownSoldier>, st: S): number | null;
  /**
   * A soldier died (it is down, its `deaths` counted): what it scores, and for whom — the killer, its team, the
   * assister who helped (sim/assists.ts; null: nobody). Before the `death` event.
   */
  onKill(ctx: SimContext, victim: Soldier, info: DamageInfo, st: S, assist: Assist | null): void;
  /** After the `death` event and the statuses that end with it: what the body leaves behind (the gun in hand, flung). */
  onDeath?(ctx: SimContext, victim: Soldier, info: DamageInfo, st: S): void;
  /** Play is held this tick (a match's end): nobody moves, fires, thinks or comes back; the world goes on. */
  frozen?(ctx: SimContext, st: S): boolean;
  /** Once a tick, in the mode's phase (after the world's): clocks, win conditions, rounds. */
  tick?(ctx: SimContext, st: S): void;
  // appended (Heist: guards that stand at their posts until their brain comes)
  /**
   * Does bot `s` think this tick (sim/bots.ts; absent: every bot does, while `rules.botsAi` holds)? A mode may leave a
   * side standing where it was put — its flashlights still follow the rules.
   */
  thinks?(ctx: SimContext, s: Soldier, st: S): boolean;
  // appended (Heist: the guards' brain, sim/brains.ts)
  /**
   * The brain bot `s` thinks with (BRAINS: "soldier", "guard"), when the mode gives a side a mind of its own — a
   * heist's guards. Absent, or nothing for this bot: its actor's (`ActorDef.brain`).
   */
  brain?(ctx: SimContext, s: Soldier, st: S): string | undefined;
  // appended (what each client may know: sim/perception/player.ts, sim/interest/)
  // (What its dead watch is the match rules' `spectate` and `freeCamera` now — a mode's default in its `rules`:
  // sim/perception/watch.ts. It was a field of its own here, `dead`.)
  /** Who is dead is a side's own knowledge: everyone else's roster shows its soldiers alive (sim/interest/roster.ts). Absent: everyone knows. */
  readonly hidesDead?: boolean;
  /**
   * Its state as a side may know it (sim/interest/state-for.ts): a copy of `st` without what `viewer` must not learn
   * — the other side's knowledge, the server's own. `viewer.team`: the team it is for (NO_TEAM: nobody's — what
   * everyone may know); `viewer.all`: nothing is hidden from it (a spectator, the fog of war off). Absent: all of its
   * state is public.
   */
  project?(st: S, viewer: { readonly team: number; readonly all: boolean }, teams: Readonly<Pick<SimState, "teams" | "relations">>): S;
  // appended (the console and the sandbox panel: docs/plan D22)
  /**
   * The sandbox's tools — an item given, the rules, the hour and the weather changed, bots put in and taken out, a
   * body taken over, the debug views — are part of it (absent: they are); false: they are not (a competitive mode),
   * and the console and the sandbox panel offer none.
   */
  readonly tools?: boolean;
  // appended (M9: a game hosted for friends — docs/plan D2, D21)
  /**
   * It can be played by more than one person, over a link: a game hosted from the desktop app offers it (the host
   * screen lists the modes that say so). Absent: it cannot yet — its design for more than one human is not made.
   */
  readonly link?: boolean;
  // appended (M8b: people come and go — sim/presence.ts, server/match-server.ts)
  /**
   * What a body does while its player is away — its link down, its seat held: "stands" (nobody takes it: it holds
   * its last command a moment, then stands; absent: this), "bot" (a bot takes it and hands it back), "out" (it is
   * taken out of the match, and put back — the same soldier, its score its own — when its player is).
   */
  readonly away?: "stands" | "bot" | "out";
  /**
   * What becomes of a body whose player left for good: "bot" (a bot has it from now on, under the name of the bot
   * whose place its player took: a team's sides stay even), "out" (it goes; absent: this).
   */
  readonly gone?: "bot" | "out";
  /**
   * One who joins a match that is under way: "plays" at once (absent: this), or "watches" — with the side it will
   * play for — until the mode lets it in (`joinable`: the next round, the next match).
   */
  readonly late?: "plays" | "watches";
  /** For a mode whose late joiners watch: may one who is ready now come into play (a round or a match is about to begin)? Absent: never while it runs — the next match takes it. */
  joinable?(ctx: SimRead, st: S): boolean;
  /**
   * What one who only watches with a side may know (a late joiner — `late` — or one who asked to watch with it): "all"
   * — everything (absent: this) —, or "side": what that side knows, and nothing of the other's (no ghosting). A
   * spectator with no side is sent everything whatever this says, where the match allows spectators (its rules'
   * `allowSpectators`: server/team-change.ts).
   */
  readonly watchers?: "all" | "side";
  // appended (Strike: a mode of rounds with an economy — sim/strike/)
  /**
   * A soldier joined (it is in the roster, dressed and placed; its `spawn` said): what the mode gives it then and
   * holds it to — its first money, a round's freeze. Absent: nothing.
   */
  onJoin?(ctx: SimContext, s: Soldier, st: S): void;
  /**
   * Its shop (the `buy` and `refund` actions: sim/actions.ts): soldier `s` asks to buy entry `item` of its
   * catalogue, or to give its last purchase of it back — "" when it is done, else why not, in a word (the UI's to
   * print). Absent: the mode sells nothing.
   */
  shop?(ctx: SimContext, s: Soldier, what: "buy" | "refund", item: string, st: S): string;
  // appended (Beacon: the dark round the light is the game — sim/teams/mode-beacon.ts)
  /**
   * Do its bots light their flashlights at night (sim/bots.ts: as the rules' `botFlashlights` says)? false: they keep
   * them off whatever the hour — a game whose dark is the point. Absent: they do.
   */
  readonly botLamps?: boolean;
  // appended (Nightfall: sides that change in play — sim/nightfall/)
  /**
   * The side one who comes into the match now plays for (a server's seating: server/seating.ts), whatever side it asked
   * for (`asked`; -1: none) — a night's late joiners are Hollow. Absent: as the seating deals them (the side asked
   * for, else the one with the fewest players).
   */
  seat?(ctx: SimRead, st: S, asked: number): number;
  /**
   * The side soldier `s` began the match on, where sides change in play (a turned survivor began a survivor): what a
   * match played again keeps (client/session/session.ts `restart`). Absent: its team.
   */
  home?(st: S, s: Readonly<Pick<KnownSoldier, "id" | "team">>): number;
  // appended (Capture the Flag: a wait served whole — sim/respawn.ts)
  /**
   * Space brings one who died back before its wait is out (absent: it does, once the fall has played — the sandbox's
   * habit); false: the wait is served whole (Capture the Flag: a defender who falls at its flag is not back on it at once).
   */
  readonly hurry?: false;
  // appended (M9: a server's console — `mp.*` on a mode's knobs: the `setModeOptions` action)
  /**
   * When a knob changed in play takes effect, by knob (its `options` key): "now" — the field of its state that bears
   * the knob's name is set at once (a match's clock re-reads its limit: sim/teams/match.ts); "round" — the mode reads
   * its knobs again as its next round begins (Strike's: sim/strike/round.ts). A knob not named: from the next match
   * (a restart starts from the knobs as they stand).
   */
  readonly retunes?: Readonly<Record<string, "now" | "round">>;
  // appended (spectating: sim/perception/watch.ts)
  /**
   * How its dead watch is fixed: what its own `rules` say of `spectate` and `freeCamera` holds, whatever a match's
   * rules were changed to (a competitive game's: docs/plan D22 — Strike's dead watch their side, with no free camera);
   * the registry offers neither rule in it. Absent: the match's rules.
   */
  readonly fixedWatch?: true;
  /** A script controls the entire NPC roster; ignore menu/recipe bot counts. */
  readonly scriptedRoster?: boolean;
  // appended (a game of rounds: sim/rounds/ — Elimination, and its children Strike and Wildcard)
  /**
   * It is a game of rounds (its state a `RoundsState`): how its round machine turns (sim/rounds/machine.ts) — what a
   * script's round controls move on (sim/rounds/control.ts). Absent: it plays no rounds.
   */
  readonly rounds?: RoundSpec<S & RoundsState>;
  // appended (Shardfall: a scripted game whose heroes' bodies and abilities its match cannot name beforehand)
  /**
   * Its script brings into play content no team, loadout or map of it names (a hero's body, what an ability throws):
   * a client builds the programs of every definition up front (client/shader-needs.ts), as for a match with the
   * sandbox's tools, so nothing is compiled in the middle of play. Absent: what the match names.
   */
  readonly scriptedContent?: true;
  // appended (the base-war mode's units: sim/units/)
  /**
   * A unit died (sim/units/unit.ts; its `unitDown` event said so): which (`unit`, a UNITS id), whose side it was on, and
   * whose blow it was (`killerTeam`, -1: the world; `killerOwner`, the soldier credited, -1: nobody) — what its bounty
   * pays. Absent: nothing.
   */
  onUnitDeath?(ctx: SimContext, d: UnitDeath, st: S): void;
  // appended (base war: a commander's orders — the `order` action, sim/basewar/orders.ts)
  /**
   * Soldier `s`'s player gives it order `order` with `args` (plain JSON): "" — done —, else why not, in a word (the
   * UI's to print). Absent: the mode takes no orders (NO_SHOP's word, "mode").
   */
  order?(ctx: SimContext, s: Soldier, order: string, args: readonly JsonValue[], st: S): string;
}

/** What a mode is told of a unit's death (`GameModeDef.onUnitDeath`). */
export interface UnitDeath {
  readonly unit: string;
  readonly team: number;
  readonly killerTeam: number;
  readonly killerOwner: number;
}

/** A unit died: the mode in play is told (its `onUnitDeath`). */
export const unitDiedFor = (ctx: SimContext, d: UnitDeath): void => modeOf(ctx).onUnitDeath?.(ctx, d, ctx.state.mode.state);

/** When a change of knob `knob` takes effect in a match of mode `m` (`GameModeDef.retunes`): "now", "round", or "match" — the next one. */
export const knobTakes = (m: Pick<GameModeDef, "retunes">, knob: string): "now" | "round" | "match" => (m.retunes && Object.hasOwn(m.retunes, knob) ? m.retunes[knob]! : "match");

/**
 * The knobs `knobs` were changed in play (the `setModeOptions` action, applied): what the mode takes at once of them
 * — each "now" knob whose name is a number field of its state (`retunes`) is that field from here.
 */
export function retuneMode(ctx: { readonly state: Pick<SimState, "mode"> }, knobs: ModeOptions): void {
  const m = modeOf(ctx);
  const st = ctx.state.mode.state;
  for (const [knob, value] of Object.entries(knobs)) if (knobTakes(m, knob) === "now" && typeof st[knob] === "number") st[knob] = value;
}

/** Every mode by id (MODES: filled on first use, since the modes' modules lead back here through the sim). */
let registry: Record<string, GameModeDef> | null = null;

export function modes(): Readonly<Record<string, GameModeDef>> {
  // (An object with no prototype: an id is looked up as it was given — a server's configuration, a hello, a page's
  // request — and a word every object answers to, "constructor", names no mode.)
  registry ??= Object.assign(Object.create(null) as Record<string, GameModeDef>, { [SANDBOX.id]: SANDBOX, [TDM.id]: TDM, [DM.id]: DM, [ELIMINATION.id]: ELIMINATION, [HEIST.id]: HEIST, [STRIKE.id]: STRIKE, [STRIKE_PRACTICE.id]: STRIKE_PRACTICE, [BEACON.id]: BEACON, [NIGHTFALL.id]: NIGHTFALL, [CTF.id]: CTF, [DEADWATCH.id]: DEADWATCH, [WILDCARD_MODE.id]: WILDCARD_MODE, [SHARDFALL_MODE.id]: SHARDFALL_MODE, [SHARDFALL_DEMO_MODE.id]: SHARDFALL_DEMO_MODE, [TUTORIAL.id]: TUTORIAL, [BASEWAR.id]: BASEWAR, [BATTLE_ROYALE.id]: BATTLE_ROYALE });
  return registry;
}

/** A test-only mode (its id starts with "test-"); returns it. Adding one twice keeps the first. */
export function addTestMode<S extends ModeState>(def: GameModeDef<S>): GameModeDef<S> {
  if (!def.id.startsWith("test-")) throw new Error(`A test mode's id starts with "test-" (not "${def.id}")`);
  const all = modes() as Record<string, GameModeDef>;
  all[def.id] ??= def as unknown as GameModeDef;
  return all[def.id] as unknown as GameModeDef<S>;
}

/** Take a test's own mode out again (a mode of the game is never removed: the id must start with "test-"). */
export function removeTestMode(id: string): void {
  if (!id.startsWith("test-")) throw new Error(`Only test modes (ids starting with "test-") are removed, not "${id}"`);
  delete (modes() as Record<string, GameModeDef>)[id];
}

/** Mode `id` (throws for an unknown one, naming the known). */
export function modeById(id: string): GameModeDef {
  const m = modes()[id];
  if (!m) throw new Error(`Unknown game mode "${id}" (known: ${Object.keys(modes()).join(", ")})`);
  return m;
}

/** Does mode `id` have the sandbox's tools (`GameModeDef.tools`: docs/plan D22)? A mode nobody knows has. */
export const modeHasTools = (id: string): boolean => modes()[id]?.tools !== false;

/**
 * Are the sandbox's tools offered in the match `state` holds: its mode has them (`modeHasTools`) and its rules leave them
 * on (`rules.tools`: a host may play a mode that has them without)?
 */
export const toolsOn = (state: Pick<SimState, "mode" | "rules">): boolean => modeHasTools(state.mode.id) && state.rules.tools;

/** May the dead of mode `id` cut their wait short with Space (`GameModeDef.hurry`)? A mode nobody knows lets them. */
export const modeHurries = (id: string): boolean => modes()[id]?.hurry !== false;

/** Can mode `id` be played over a link (`GameModeDef.link`)? A mode nobody knows cannot. */
export const modeLinks = (id: string): boolean => modes()[id]?.link === true;

/** The mode in play. */
export const modeOf = (ctx: { readonly state: Pick<SimState, "mode"> }): GameModeDef => modeById(ctx.state.mode.id);

/** The relations of `n` teams under mode `m`: its own, or each team allied with itself and hostile to the rest. */
export function relationsOf(m: GameModeDef, n: number): Relation[] {
  if (!m.relations) return versus(n);
  const out: Relation[] = [];
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) out.push(m.relations(a, b));
  return out;
}

// ------------------------------------------------------------- what the sim asks

/** What soldier `s` (re)spawns with under the mode in play. */
export const loadoutFor = (ctx: SimContext, s: Soldier): readonly LoadoutEntry[] => modeOf(ctx).loadout(ctx, s, ctx.state.mode.state);

/** Where soldier `s` joins or comes back under the mode in play. */
export const spawnFor = (ctx: SimContext, s: Soldier, joining: boolean): SpawnSpot | null => modeOf(ctx).spawnAt(ctx, s, ctx.state.mode.state, joining);

/** How long soldier `s`, down, waits under the mode in play (null: until the mode brings it back). The HUD's prompt asks it too. */
export const respawnDelayOf = (ctx: SimRead, s: Readonly<KnownSoldier>): number | null => !s.alive && s.respawnTimer !== undefined && s.respawnTimer < 0 ? null : modeOf(ctx).respawnDelay(ctx, s, ctx.state.mode.state);

/** Play is held this tick (sim/sim.ts: soldiers stand, bots wait, the dead stay down). */
export const isFrozen = (ctx: SimContext): boolean => {
  if (ctx.state.rules.playAfterEnd && matchOf(ctx.state)?.phase === "over") return false;
  return modeOf(ctx).frozen?.(ctx, ctx.state.mode.state) ?? false;
};

/** Does bot `s` think under the mode in play (sim/bots.ts: a mode may leave a side without its AI)? */
export const botThinks = (ctx: SimContext, s: Soldier): boolean => modeOf(ctx).thinks?.(ctx, s, ctx.state.mode.state) ?? true;

/** The brain the mode in play names for bot `s` (sim/brains.ts), or undefined: its actor's. */
export const brainFor = (ctx: SimContext, s: Soldier): string | undefined => modeOf(ctx).brain?.(ctx, s, ctx.state.mode.state);

/** Soldier `s` joined under the mode in play (its `onJoin`: sim/sim.ts, once it is in the roster). */
export const joinedMode = (ctx: SimContext, s: Soldier): void => modeOf(ctx).onJoin?.(ctx, s, ctx.state.mode.state);

/** Do bots light their flashlights now: the night says so (`rules.botFlashlights`), and the mode in play lets them (`botLamps`)? */
export const botLampsOn = (ctx: SimContext): boolean => ctx.state.rules.botFlashlights && modeOf(ctx).botLamps !== false;

/** What a mode that sells nothing answers a purchase or a refund. */
export const NO_SHOP = "mode";

/** Soldier `s` asks the shop of the mode in play to sell it `item`, or to take it back: "" — done —, else why not (NO_SHOP: it has none). */
export const shopOf = (ctx: SimContext, s: Soldier, what: "buy" | "refund", item: string): string => modeOf(ctx).shop?.(ctx, s, what, item, ctx.state.mode.state) ?? NO_SHOP;

/** Soldier `s`'s player gives the mode in play an order: "" — done —, else why not (NO_SHOP: it takes none). */
export const orderOf = (ctx: SimContext, s: Soldier, order: string, args: readonly JsonValue[]): string => modeOf(ctx).order?.(ctx, s, order, args, ctx.state.mode.state) ?? NO_SHOP;

/** The mode's phase of the tick (PHASE.Mode). */
export function stepMode(ctx: SimContext): void {
  modeOf(ctx).tick?.(ctx, ctx.state.mode.state);
}

/** The side one who comes in now plays for under the mode in play (`seat`), asked for `asked` (-1: none); null: the mode leaves it to the seating. */
export const seatOf = (ctx: SimRead, asked: number): number | null => modeOf(ctx).seat?.(ctx, ctx.state.mode.state, asked) ?? null;

/** Does one who comes into the match now watch until the mode in play lets it in (`late` "watches", and not `joinable` now)? False: it plays at once. */
export function comesLate(ctx: SimRead): boolean {
  const m = modeOf(ctx);
  return ctx.state.rules.joinInProgress === false || (m.late === "watches" && !(m.joinable?.(ctx, ctx.state.mode.state) ?? false));
}

/** What one who only watches may know under the mode in play (`watchers`): everything, or what the side it watches with knows. */
export const watchersOf = (ctx: { readonly state: Pick<SimState, "mode"> }): "all" | "side" => modeOf(ctx).watchers ?? "all";

/** The side soldier `s` began the match on under the mode in play (`home`; absent: its team). */
export const homeOf = (ctx: { readonly state: Pick<SimState, "mode"> }, s: Readonly<Pick<KnownSoldier, "id" | "team">>): number => modeOf(ctx).home?.(ctx.state.mode.state, s) ?? s.team;
