/**
 * Pure leaf registry for game modes (`sim/teams/modes.ts` registers all built-in modes here).
 * Kept dependency-free of any concrete mode implementation so engine/sim subsystems (`respawn`,
 * `death`, `round-reset`, `bots`, etc.) never create runtime import cycles with mode files (M4.1/M4.5).
 */
import type { Assist } from "../assists";
import type { SimContext, SimRead } from "../context";
import type { DamageInfo } from "../damage/types";
import type { EnvSetup } from "../environment";
import type { LoadoutEntry } from "../items/inventory";
import type { KnownSoldier } from "../known";
import type { SpawnSpot } from "../respawn";
import type { RoundSpec, RoundsState } from "../rounds/types";
import type { SimRules, SimState, Soldier } from "../state";
import { versus } from "./teams";
import type { Relation } from "./types";

/** Plain JSON: what a mode keeps in the state. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** A mode's own state (`state.mode.state`): plain JSON, every field always present. */
export type ModeState = { [key: string]: JsonValue };

/** A mode's knobs by name — a score limit, a time limit (s) …: its `options`, under `SimOptions.modeOptions`. */
export type ModeOptions = Readonly<Record<string, number>>;

/** The mode in play (`SimState.mode`): its id (`MODES`) and its state. */
export interface ModeInPlay {
  id: string;
  state: ModeState;
}

/** The mode a sim plays unless it is told otherwise: the sandbox. */
export const DEFAULT_MODE = "sandbox";

/** A game mode. Methods, so a mode typed by its own state fits the registry. */
export interface GameModeDef<S extends ModeState = ModeState> {
  readonly id: string;
  readonly name: string;
  readonly teams: readonly string[];
  relations?(a: number, b: number): Relation;
  readonly rules?: Partial<SimRules>;
  readonly buildings?: readonly string[];
  readonly bombs?: boolean;
  readonly options?: ModeOptions;
  readonly env?: EnvSetup;
  readonly bots?: readonly number[];
  readonly map?: string;
  setup(ctx: SimContext, options: ModeOptions): S;
  loadout(ctx: SimContext, s: Soldier, st: S): readonly LoadoutEntry[];
  spawnAt(ctx: SimContext, s: Soldier, st: S, joining: boolean): SpawnSpot | null;
  respawnDelay(ctx: SimRead, s: Readonly<KnownSoldier>, st: S): number | null;
  onKill(ctx: SimContext, victim: Soldier, info: DamageInfo, st: S, assist: Assist | null): void;
  onDeath?(ctx: SimContext, victim: Soldier, info: DamageInfo, st: S): void;
  frozen?(ctx: SimContext, st: S): boolean;
  tick?(ctx: SimContext, st: S): void;
  thinks?(ctx: SimContext, s: Soldier, st: S): boolean;
  brain?(ctx: SimContext, s: Soldier, st: S): string | undefined;
  readonly hidesDead?: boolean;
  project?(st: S, viewer: { readonly team: number; readonly all: boolean }, teams: Readonly<Pick<SimState, "teams" | "relations">>): S;
  readonly tools?: boolean;
  readonly link?: boolean;
  readonly away?: "stands" | "bot" | "out";
  readonly gone?: "bot" | "out";
  readonly late?: "plays" | "watches";
  joinable?(ctx: SimRead, st: S): boolean;
  readonly watchers?: "all" | "side";
  onJoin?(ctx: SimContext, s: Soldier, st: S): void;
  shop?(ctx: SimContext, s: Soldier, what: "buy" | "refund", item: string, st: S): string;
  readonly botLamps?: boolean;
  seat?(ctx: SimRead, st: S, asked: number): number;
  home?(st: S, s: Readonly<Pick<KnownSoldier, "id" | "team">>): number;
  readonly hurry?: false;
  readonly retunes?: Readonly<Record<string, "now" | "round">>;
  readonly fixedWatch?: true;
  readonly scriptedRoster?: boolean;
  readonly rounds?: RoundSpec<S & RoundsState>;
  readonly scriptedContent?: true;
  onUnitDeath?(ctx: SimContext, d: UnitDeath, st: S): void;
  order?(ctx: SimContext, s: Soldier, order: string, args: readonly JsonValue[], st: S): string;
}

/** What a mode is told of a unit's death (`GameModeDef.onUnitDeath`). */
export interface UnitDeath {
  readonly unit: string;
  readonly team: number;
  readonly killerTeam: number;
  readonly killerOwner: number;
}

const REGISTRY: Record<string, GameModeDef> = Object.create(null) as Record<string, GameModeDef>;
let loader: (() => void) | null = null;
let loaded = false;

/** Register a game mode definition into the mode registry. */
export function registerMode<S extends ModeState>(def: GameModeDef<S>): void {
  REGISTRY[def.id] = def as unknown as GameModeDef;
}

/** Register the lazy built-in game modes loader (called by `sim/teams/modes.ts`). */
export function setModesLoader(fn: () => void): void {
  loader = fn;
  loaded = false;
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  loader?.();
}

/** Every registered mode by id. */
export function modes(): Readonly<Record<string, GameModeDef>> {
  ensureLoaded();
  return REGISTRY;
}

/** A test-only mode (its id starts with "test-"); returns it. Adding one twice keeps the first. */
export function addTestMode<S extends ModeState>(def: GameModeDef<S>): GameModeDef<S> {
  if (!def.id.startsWith("test-")) throw new Error(`A test mode's id starts with "test-" (not "${def.id}")`);
  ensureLoaded();
  REGISTRY[def.id] ??= def as unknown as GameModeDef;
  return REGISTRY[def.id] as unknown as GameModeDef<S>;
}

/** Take a test's own mode out again (a mode of the game is never removed: the id must start with "test-"). */
export function removeTestMode(id: string): void {
  if (!id.startsWith("test-")) throw new Error(`Only test modes (ids starting with "test-") are removed, not "${id}"`);
  delete REGISTRY[id];
}

/** Mode `id` (throws for an unknown one, naming the known). */
export function modeById(id: string): GameModeDef {
  const m = modes()[id];
  if (!m) throw new Error(`Unknown game mode "${id}" (known: ${Object.keys(modes()).join(", ")})`);
  return m;
}

/** Does mode `id` have the sandbox's tools (`GameModeDef.tools`)? A mode nobody knows has. */
export const modeHasTools = (id: string): boolean => modes()[id]?.tools !== false;

/** Are the sandbox's tools offered in the match `state` holds? */
export const toolsOn = (state: Pick<SimState, "mode" | "rules">): boolean => modeHasTools(state.mode.id) && state.rules.tools;

/** May the dead of mode `id` cut their wait short with Space (`GameModeDef.hurry` or scripted `state.hurry`)? A mode nobody knows lets them. */
export const modeHurries = (id: string, modeState?: Readonly<ModeState>): boolean =>
  modes()[id]?.hurry !== false && modeState?.hurry !== false;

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

/** A unit died: the mode in play is told (its `onUnitDeath`). */
export const unitDiedFor = (ctx: SimContext, d: UnitDeath): void => modeOf(ctx).onUnitDeath?.(ctx, d, ctx.state.mode.state);

/** When a change of knob `knob` takes effect in a match of mode `m` (`GameModeDef.retunes`): "now", "round", or "match". */
export const knobTakes = (m: Pick<GameModeDef, "retunes">, knob: string): "now" | "round" | "match" => (m.retunes && Object.hasOwn(m.retunes, knob) ? m.retunes[knob]! : "match");

/** The knobs `knobs` were changed in play (`setModeOptions` action). */
export function retuneMode(ctx: { readonly state: Pick<SimState, "mode"> }, knobs: ModeOptions): void {
  const m = modeOf(ctx);
  const st = ctx.state.mode.state;
  for (const [knob, value] of Object.entries(knobs)) if (knobTakes(m, knob) === "now" && typeof st[knob] === "number") st[knob] = value;
}

/** What soldier `s` (re)spawns with under the mode in play. */
export const loadoutFor = (ctx: SimContext, s: Soldier): readonly LoadoutEntry[] => modeOf(ctx).loadout(ctx, s, ctx.state.mode.state);

/** Where soldier `s` joins or comes back under the mode in play. */
export const spawnFor = (ctx: SimContext, s: Soldier, joining: boolean): SpawnSpot | null => modeOf(ctx).spawnAt(ctx, s, ctx.state.mode.state, joining);

/** How long soldier `s`, down, waits under the mode in play (null: until the mode brings it back). */
export const respawnDelayOf = (ctx: SimRead, s: Readonly<KnownSoldier>): number | null => (!s.alive && s.respawnTimer !== undefined && s.respawnTimer < 0 ? null : modeOf(ctx).respawnDelay(ctx, s, ctx.state.mode.state));

/** Play is held this tick (`sim/sim.ts`). */
export const isFrozen = (ctx: SimContext): boolean => {
  const st = ctx.state.mode.state;
  if (ctx.state.rules.playAfterEnd && typeof st.phase === "string" && typeof st.match === "number" && typeof st.scoreLimit === "number" && st.phase === "over") return false;
  return modeOf(ctx).frozen?.(ctx, ctx.state.mode.state) ?? false;
};

/** Does bot `s` think under the mode in play? */
export const botThinks = (ctx: SimContext, s: Soldier): boolean => modeOf(ctx).thinks?.(ctx, s, ctx.state.mode.state) ?? true;

/** The brain the mode in play names for bot `s` (`sim/brains.ts`), or undefined: its actor's. */
export const brainFor = (ctx: SimContext, s: Soldier): string | undefined => modeOf(ctx).brain?.(ctx, s, ctx.state.mode.state);

/** Soldier `s` joined under the mode in play (`onJoin`). */
export const joinedMode = (ctx: SimContext, s: Soldier): void => modeOf(ctx).onJoin?.(ctx, s, ctx.state.mode.state);

/** Do bots light their flashlights now? */
export const botLampsOn = (ctx: SimContext): boolean => ctx.state.rules.botFlashlights && modeOf(ctx).botLamps !== false;

/** What a mode that sells nothing answers a purchase or a refund. */
export const NO_SHOP = "mode";

/** Soldier `s` asks the shop of the mode in play to sell it `item`, or to take it back. */
export const shopOf = (ctx: SimContext, s: Soldier, what: "buy" | "refund", item: string): string => modeOf(ctx).shop?.(ctx, s, what, item, ctx.state.mode.state) ?? NO_SHOP;

/** Soldier `s`'s player gives the mode in play an order. */
export const orderOf = (ctx: SimContext, s: Soldier, order: string, args: readonly JsonValue[]): string => modeOf(ctx).order?.(ctx, s, order, args, ctx.state.mode.state) ?? NO_SHOP;

/** The mode's phase of the tick (`PHASE.Mode`). */
export function stepMode(ctx: SimContext): void {
  modeOf(ctx).tick?.(ctx, ctx.state.mode.state);
}

/** The side one who comes in now plays for under the mode in play (`seat`). */
export const seatOf = (ctx: SimRead, asked: number): number | null => modeOf(ctx).seat?.(ctx, ctx.state.mode.state, asked) ?? null;

/** Does one who comes into the match now watch until the mode in play lets it in? */
export function comesLate(ctx: SimRead): boolean {
  const m = modeOf(ctx);
  return ctx.state.rules.joinInProgress === false || (m.late === "watches" && !(m.joinable?.(ctx, ctx.state.mode.state) ?? false));
}

/** What one who only watches may know under the mode in play (`watchers`). */
export const watchersOf = (ctx: { readonly state: Pick<SimState, "mode"> }): "all" | "side" => modeOf(ctx).watchers ?? "all";

/** The side soldier `s` began the match on under the mode in play (`home`). */
export const homeOf = (ctx: { readonly state: Pick<SimState, "mode"> }, s: Readonly<Pick<KnownSoldier, "id" | "team">>): number => modeOf(ctx).home?.(ctx.state.mode.state, s) ?? s.team;
