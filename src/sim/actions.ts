/**
 * Actions: every input of the sim besides the soldiers' commands (docs/plan
 * principle 2: the sim's only inputs are tick-stamped, logged inputs). A rule
 * changed, the hour or the weather set, an item given, a soldier or a vehicle
 * put in or taken out, a body handed over, a restart, the debug harness's
 * pokes: each is a plain-JSON `SimAction` handed to `Sim.dispatch` (or to
 * `Sim.step` with that tick's commands), which
 *
 *  1. checks it (`cleanAction`: the sim never trusts its input — a malformed
 *     one is dropped, its numbers are held to their ranges);
 *  2. logs it with the tick it takes effect on (`Sim.actionLog`: with each
 *     tick's commands, the whole of a session's input — a replay);
 *  3. applies it as that tick starts, before anyone moves. Dispatched between
 *     two ticks, it is applied at once: the same thing, since nothing happens
 *     in between; dispatched while a tick runs (an event handler), it waits
 *     for the next one.
 *
 * Nothing else writes the sim from outside: the client, the UI and the debug
 * API dispatch (`ClientContext.dispatch`), and a server will take the same
 * actions off the wire.
 *
 * APPEND-ONLY: a new action is a new member of the union and a new case in
 * `cleanAction` and `Sim.apply`; a scenario's poke that is not worth one is a
 * `debug` operation (sim/debug-ops.ts).
 */
import { ACTORS, ITEMS, VEHICLES } from "./content";
import type { SimRules, SoldierInit } from "./state";
import { cleanGround, cleanMix, type GroundState, type WeatherMix } from "./weather-mix";
import { cleanRules } from "./rules-check";
import type { JsonValue } from "./teams/mode-registry";

/** A soldier joining: `Sim.addSoldier`'s (where it stands is its mode's unless given). */
export type JoinInit = Omit<SoldierInit, "x" | "y"> & {
  x?: number;
  y?: number;
  waitForRound?: boolean;
  /** Preserved score row when switching sides without resetting the player's match stats. */
  kills?: number;
  deaths?: number;
  assists?: number;
};

export type SimAction =
  /** Change rules: the keys given, each checked and held to its range (sim/rules-check.ts). */
  | { readonly type: "setRules"; readonly rules: Partial<SimRules> }
  /**
   * The hour (0..24, wrapped) and, when given, the moon's light (0..1): sim/environment.ts. With `ease` (> 0: the
   * share of what is left that it covers a second) the hour is headed for, the short way round the clock, by the
   * ticks to come — one action for a sky that turns; without, it is the hour at once.
   */
  | { readonly type: "setTimeOfDay"; readonly hour: number; readonly moonlight?: number; readonly ease?: number }
  /** The weather to head for: the mix eases toward it tick by tick (sim/environment.ts). */
  | { readonly type: "setWeatherTarget"; readonly target: WeatherMix }
  /** Debug: the weather is at its target now, and the ground as given. */
  | { readonly type: "settleWeather"; readonly ground?: Partial<GroundState> }
  /** A soldier joins a team in play. Result: its id (-1: refused). */
  | { readonly type: "addSoldier"; readonly init: JoinInit }
  | { readonly type: "removeSoldier"; readonly id: number }
  /** The player in body `from` takes body `to`; the one left is its team's bot. */
  | { readonly type: "takeControl"; readonly from: number; readonly to: number }
  | { readonly type: "setSkin"; readonly id: number; readonly skin: number }
  /** A fresh item into living soldier `id`'s hands. */
  | { readonly type: "give"; readonly id: number; readonly item: string }
  /** Living soldier `id`'s magazines, reserves and belts full again. */
  | { readonly type: "refill"; readonly id: number }
  /** A vehicle put down (`roomy`: only where there is room for its hull). Result: its id (-1: refused). */
  | { readonly type: "spawnVehicle"; readonly def: string; readonly x: number; readonly y: number; readonly angle: number; readonly roomy?: boolean }
  /** Every vehicle and wreck off the map. Result: how many went. */
  | { readonly type: "removeVehicles" }
  /** Back to the first tick: same seed, rules, roster and environment. */
  | { readonly type: "reset" }
  /** Debug: soldier `id` stands at (x, y), at rest. */
  | { readonly type: "teleport"; readonly id: number; readonly x: number; readonly y: number }
  /** Debug: an operation of DEBUG_OPS (sim/debug-ops.ts) with plain-JSON arguments. Result: what it returns. */
  | { readonly type: "debug"; readonly op: string; readonly args: readonly JsonValue[] }
  // appended (M8b: players come and go — sim/presence.ts; a match's server says each: nobody else may)
  /** The player of soldier `id` is away, its seat held: its body does what its mode says (`GameModeDef.away`). */
  | { readonly type: "away"; readonly id: number }
  /** The player of soldier `id` is back: its body is its own again, as it stands (or put back in, if it was taken out). */
  | { readonly type: "back"; readonly id: number }
  /**
   * The player of soldier `id` has left for good: its body is a bot's — under the name `as`, the bot whose place it
   * had taken — or it goes, as its mode says (`GameModeDef.gone`); what it owned follows each thing's own rule.
   */
  | { readonly type: "quit"; readonly id: number; readonly as?: string; readonly clearScore?: boolean }
  /** A watcher comes: a row on the roster (`id` below 0: a watcher is no soldier), of side `team` (-1: none). */
  | { readonly type: "watch"; readonly id: number; readonly name: string; readonly team: number }
  /** Watcher `id` goes. */
  | { readonly type: "unwatch"; readonly id: number }
  // appended (Strike: a mode with a shop — sim/strike/buy.ts)
  /**
   * Soldier `id` buys entry `item` of the catalogue of the mode in play (a mode with a shop: Strike — sim/strike/buy.ts
   * judges it: in a buy zone, in buy time, the money, the room, the side). Result: "" — done —, else why not, in a
   * word ("zone", "time", "money", "room", "side" …; "mode": the mode sells nothing).
   */
  | { readonly type: "buy"; readonly id: number; readonly item: string }
  /** Soldier `id` gives back its last purchase of `item` this round, unused, while buying lasts. Result: as `buy` ("unbought", "used"). */
  | { readonly type: "refund"; readonly id: number; readonly item: string }
  // appended (M9: a server's console — `mp.*` on a mode's knobs, server/admin/)
  /**
   * The knobs of the mode in play, changed in play (a score limit, a round's time …: its `options`): those it has, over
   * the match's own (`Sim.modeOptions`: what a restart and the next match start from), and taken by the mode as it
   * says (`GameModeDef.retunes`: "now" — a clock that re-reads its limit; "round" — at its next round). Result: whether
   * the mode has any of them.
   */
  | { readonly type: "setModeOptions"; readonly options: Readonly<Record<string, number>> }
  // appended (choosing to spectate: a team change — server/team-change.ts; a match's server says it: nobody else may)
  /**
   * The player of soldier `id` leaves its side for another (CS's team change): its soldier, alive, falls where it stands
   * — nobody's kill, nothing scored (sim/presence.ts `leaveSide`) —, and what it carried is let go of as a death lets
   * go of it. Its body is then its mode's as a leaver's is (`quit`). False for nobody, one down already, or a summon.
   */
  | { readonly type: "leaveSide"; readonly id: number }
  // appended (M10 SC3: a script's turn as an input — sim/scripts/host.ts `ScriptSet.act`; a match's server says it)
  /**
   * Script `id` (its content's `hash`): `attach` — staged by its host (a replay stages it from its `scripts`), it is
   * attached as this tick starts —; `detach` — taken off (`note`: why; its data stays); `call` — its handler `name`
   * called with `args` (plain JSON: a chat command, a console line, a rule of its own set). Result: whether it was done.
   */
  | { readonly type: "script"; readonly op: ScriptOp; readonly id: string; readonly hash?: string; readonly name?: string; readonly args?: readonly JsonValue[]; readonly note?: string }
  // appended (CS's `god` under sv_cheats — sim/soldier-tools.ts; one of the sandbox's tools: server/policy.ts)
  /**
   * Soldier `id`'s own god mode (nothing hurts it; nobody else's changes): `on` sets it, absent flips it. A bot's is
   * never set. Result: "on" or "off" as it is now — "refused" for nobody, or a bot.
   */
  | { readonly type: "god"; readonly id: number; readonly on?: boolean }
  // appended (player-requested death, cancellable by a custom game)
  | { readonly type: "suicide"; readonly id: number }
  // appended (base war: a commander's orders — sim/teams/modes.ts `order`, sim/basewar/orders.ts)
  /**
   * The player of soldier `id` gives the mode in play order `order` with `args` (plain JSON: base war's "build",
   * "upgrade", "age", "lane", "rally", "stance"). Result: "" — done —, else why not, in a word ("money", "room",
   * "age" …; "mode": the mode takes no orders).
   */
  | { readonly type: "order"; readonly id: number; readonly order: string; readonly args: readonly JsonValue[] };

/** What a `script` action does. */
export type ScriptOp = "attach" | "detach" | "call";

export type ActionType = SimAction["type"];

/** What each action answers once applied. */
export interface ActionResults {
  setRules: boolean;
  setTimeOfDay: boolean;
  setWeatherTarget: boolean;
  settleWeather: boolean;
  addSoldier: number;
  removeSoldier: boolean;
  takeControl: boolean;
  setSkin: boolean;
  give: boolean;
  refill: boolean;
  spawnVehicle: number;
  removeVehicles: number;
  reset: boolean;
  teleport: boolean;
  debug: JsonValue | undefined;
  away: boolean;
  back: boolean;
  quit: boolean;
  watch: boolean;
  unwatch: boolean;
  buy: string;
  refund: string;
  setModeOptions: boolean;
  leaveSide: boolean;
  script: boolean;
  god: GodAnswer;
  suicide: string;
  order: string;
}

/** What a `god` action answers: the soldier's god mode as it is now, or "refused" (nobody, or a bot). */
export type GodAnswer = "on" | "off" | "refused";

/** What action `A` answers. `Sim.dispatch` gives it, or `undefined` for one that waits for the next tick. */
export type ActionResult<A extends SimAction = SimAction> = ActionResults[A["type"]];

/** The way to hand the sim an action: `Sim.dispatch`, and the client's `ctx.dispatch` (what it answers: `ActionResults`; `undefined`: not known yet). */
export type Dispatch = <A extends SimAction>(action: A) => ActionResult<A> | undefined;

/**
 * What an action did, told when it is known (`Request`): its answer (`undefined`: none to give — it waits for the
 * next tick), or why it could not be taken at all (`error`: a debug operation that threw).
 */
export type Answer<A extends SimAction = SimAction> = (result: ActionResult<A> | undefined, error?: string) => void;

/**
 * The way to ask for an action and hear what it did once that is known (the client's `ctx.request`): before the call
 * returns from a sim in this process, with its server's word from one elsewhere — never in the same call there, so
 * whoever needs the answer takes it here and not from `Dispatch`'s return.
 */
export type Request = <A extends SimAction>(action: A, answer?: Answer<A>) => void;

/** A `Request` over a plain `Dispatch` (a sim in this process: a test's, a tool's): answered at once. */
export const requestBy =
  (dispatch: Dispatch): Request =>
  (action, answer) => {
    const result = dispatch(action);
    answer?.(result);
  };

/** An action in the log: the tick it took effect on (it was applied as that tick started). */
export interface LoggedAction {
  readonly tick: number;
  readonly action: SimAction;
}

/** What a refused action answers: nothing joined, nothing done. */
const REFUSED: { readonly [K in ActionType]: ActionResults[K] } = {
  setRules: false,
  setTimeOfDay: false,
  setWeatherTarget: false,
  settleWeather: false,
  addSoldier: -1,
  removeSoldier: false,
  takeControl: false,
  setSkin: false,
  give: false,
  refill: false,
  spawnVehicle: -1,
  removeVehicles: 0,
  reset: false,
  teleport: false,
  debug: undefined,
  away: false,
  back: false,
  quit: false,
  watch: false,
  unwatch: false,
  buy: "refused",
  refund: "refused",
  setModeOptions: false,
  leaveSide: false,
  script: false,
  god: "refused",
  suicide: "Suicide was refused.",
  order: "refused",
};

/**
 * The answer of an action that was refused (malformed, or naming what is not there). What is no action's type answers
 * nothing — a word every object answers to as well (`constructor`, `toString`: a client's message names the type, and
 * the answer travels back to it as plain data).
 */
export const refused = <A extends SimAction>(action: A): ActionResult<A> | undefined => {
  const type = (action as { type?: unknown } | null | undefined)?.type;
  return typeof type === "string" && Object.hasOwn(REFUSED, type) ? ((REFUSED as Record<string, unknown>)[type] as ActionResult<A>) : undefined;
};

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const id = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
/** A watcher's number: below every soldier's (a watcher is no soldier, and -1 is "nobody"). */
const watcherId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v < -1;

/** The longest name a soldier joins under. */
export const NAME_MAX = 48;
/** The longest id a purchase may name (a catalogue entry's: no content's is longer). */
const BUY_ID_MAX = 64;
/** The most knobs one `setModeOptions` names, and the shape of a knob's name (a mode's `options` key: camelCase). */
const KNOBS_MOST = 32;
const KNOB_NAME = /^[a-z][A-Za-z0-9]{0,31}$/;

/** A mode's knobs as an action names them: names of their shape, finite numbers (null: none of that, or too many). */
function cleanKnobs(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0 || entries.length > KNOBS_MOST) return null;
  const out: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (!KNOB_NAME.test(key) || !finite(value)) return null;
    out[key] = value;
  }
  return out;
}

/**
 * The actions a player may ask of its own soldier (their `id`) where it does not run the match (a guest of a server:
 * server/acting.ts): what is its own and harms nobody — the kit it wears, what it buys with its own money.
 */
export const OWN_ACTIONS: ReadonlySet<ActionType> = new Set<ActionType>(["setSkin", "buy", "refund", "suicide", "order"]);

/**
 * The sandbox's tools, as actions (appended, M9): what a server's `sv.cheats` lets a guest ask too, where the mode in
 * play has the tools (server/acting.ts) — of its own soldier, where one is named. Nobody else's body, the roster, the
 * rules and the match itself stay the operator's.
 */
export const TOOL_ACTIONS: ReadonlySet<ActionType> = new Set<ActionType>(["give", "refill", "teleport", "spawnVehicle", "removeVehicles", "setTimeOfDay", "setWeatherTarget", "settleWeather", "god"]);

/** The shape of an order's name (a mode's: "build", "upgrade"), and the most its arguments hold (characters of JSON). */
const ORDER_NAME = /^[a-z][a-z-]{0,31}$/;
const ORDER_ARGS_MOST = 1024;

/** The ops of a `script` action, the shape of a script's id and of a handler's name, and the most its arguments hold (characters of JSON). */
const SCRIPT_OPS: readonly string[] = ["attach", "detach", "call"];
const SCRIPT_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const SCRIPT_NAME = /^[a-z][\w:.-]{0,79}$/i;
const SCRIPT_ARGS_MOST = 4096;

/** A `script` action checked (null: not one). */
function cleanScript(a: Extract<SimAction, { type: "script" }>): SimAction | null {
  if (!SCRIPT_OPS.includes(a.op) || typeof a.id !== "string" || !SCRIPT_ID.test(a.id)) return null;
  if (a.hash !== undefined && (typeof a.hash !== "string" || !/^[0-9a-f]{8}$/.test(a.hash))) return null;
  if (a.op === "attach" && a.hash === undefined) return null;
  if (a.op === "call" && (typeof a.name !== "string" || !SCRIPT_NAME.test(a.name))) return null;
  if (a.args !== undefined && (!Array.isArray(a.args) || JSON.stringify(a.args).length > SCRIPT_ARGS_MOST)) return null;
  const note = typeof a.note === "string" ? a.note.slice(0, 200) : undefined;
  return { type: "script", op: a.op, id: a.id, ...(a.hash !== undefined ? { hash: a.hash } : {}), ...(a.op === "call" ? { name: a.name!, args: jsonCopy(a.args ?? []) as JsonValue[] } : {}), ...(note !== undefined ? { note } : {}) };
}

/** Non-negative integer within scoreboard bounds (for carried-over score rows). */
const scoreCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000;

/** A joining soldier's fields, checked (null: not a soldier that can join). */
function cleanJoin(raw: unknown): JoinInit | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== "string" || !id(r.team)) return null;
  if (r.x !== undefined && !finite(r.x)) return null;
  if (r.y !== undefined && !finite(r.y)) return null;
  if (r.aim !== undefined && !finite(r.aim)) return null;
  if (r.primary !== undefined && r.primary !== null && (typeof r.primary !== "string" || !ITEMS.has(r.primary))) return null;
  if (r.actor !== undefined && (typeof r.actor !== "string" || !ACTORS.has(r.actor))) return null;
  if (r.skin !== undefined && !finite(r.skin)) return null;
  if (r.kills !== undefined && !scoreCount(r.kills)) return null;
  if (r.deaths !== undefined && !scoreCount(r.deaths)) return null;
  if (r.assists !== undefined && !scoreCount(r.assists)) return null;
  return {
    name: r.name.slice(0, NAME_MAX),
    team: r.team,
    ...(r.isBot === true ? { isBot: true } : {}),
    ...(r.x !== undefined ? { x: r.x } : {}),
    ...(r.y !== undefined ? { y: r.y } : {}),
    ...(r.aim !== undefined ? { aim: r.aim } : {}),
    ...(r.primary !== undefined ? { primary: r.primary } : {}),
    ...(r.skin !== undefined ? { skin: r.skin } : {}),
    ...(r.actor !== undefined ? { actor: r.actor } : {}),
    ...(r.waitForRound === true ? { waitForRound: true } : {}),
    ...(r.kills !== undefined && r.kills > 0 ? { kills: r.kills } : {}),
    ...(r.deaths !== undefined && r.deaths > 0 ? { deaths: r.deaths } : {}),
    ...(r.assists !== undefined && r.assists > 0 ? { assists: r.assists } : {}),
  };
}

/** Plain JSON, copied (the log keeps its own; what is not JSON — a function, NaN, undefined — goes or becomes null). */
function jsonCopy(v: unknown): JsonValue {
  const text = JSON.stringify(v);
  return text === undefined ? null : (JSON.parse(text) as JsonValue);
}

/**
 * An action checked and copied: the sim's own, in its ranges, sharing nothing with what was handed in (so the log
 * cannot be changed from outside). Null for one that is malformed — an unknown type, a field that is not what it must
 * be, a definition the content does not have. What depends on the state (a soldier that is there, a team in play, room
 * for a hull) is checked as it is applied.
 */
export function cleanAction(raw: SimAction): SimAction | null {
  const a = raw as SimAction | null | undefined;
  if (!a || typeof a !== "object") return null;
  switch (a.type) {
    case "setRules":
      return a.rules && typeof a.rules === "object" ? { type: a.type, rules: cleanRules(a.rules) } : null;
    case "setTimeOfDay": {
      if (!finite(a.hour) || (a.moonlight !== undefined && !finite(a.moonlight))) return null;
      if (a.ease !== undefined && !(finite(a.ease) && a.ease > 0)) return null;
      return { type: a.type, hour: a.hour, ...(a.moonlight !== undefined ? { moonlight: a.moonlight } : {}), ...(a.ease !== undefined ? { ease: a.ease } : {}) };
    }
    case "setWeatherTarget": {
      const target = cleanMix(a.target);
      return target ? { type: a.type, target } : null;
    }
    case "settleWeather": {
      if (a.ground === undefined) return { type: a.type };
      const ground = cleanGround(a.ground);
      return ground ? { type: a.type, ground } : null;
    }
    case "addSoldier": {
      const init = cleanJoin(a.init);
      return init ? { type: a.type, init } : null;
    }
    case "removeSoldier":
    case "refill":
      return id(a.id) ? { type: a.type, id: a.id } : null;
    case "takeControl":
      return id(a.from) && id(a.to) ? { type: a.type, from: a.from, to: a.to } : null;
    case "setSkin":
      return id(a.id) && finite(a.skin) ? { type: a.type, id: a.id, skin: a.skin } : null;
    case "give":
      return id(a.id) && typeof a.item === "string" && ITEMS.has(a.item) ? { type: a.type, id: a.id, item: a.item } : null;
    case "spawnVehicle":
      if (typeof a.def !== "string" || !VEHICLES.has(a.def) || !finite(a.x) || !finite(a.y) || !finite(a.angle)) return null;
      return { type: a.type, def: a.def, x: a.x, y: a.y, angle: a.angle, ...(a.roomy === true ? { roomy: true } : {}) };
    case "removeVehicles":
    case "reset":
      return { type: a.type };
    case "teleport":
      return id(a.id) && finite(a.x) && finite(a.y) ? { type: a.type, id: a.id, x: a.x, y: a.y } : null;
    case "debug":
      return typeof a.op === "string" && Array.isArray(a.args) ? { type: a.type, op: a.op, args: jsonCopy(a.args) as JsonValue[] } : null;
    case "away":
    case "back":
    case "leaveSide":
    case "suicide":
      return id(a.id) ? { type: a.type, id: a.id } : null;
    case "quit":
      if (!id(a.id) || (a.as !== undefined && typeof a.as !== "string") || (a.clearScore !== undefined && typeof a.clearScore !== "boolean")) return null;
      return { type: a.type, id: a.id, ...(a.as !== undefined ? { as: a.as.slice(0, NAME_MAX) } : {}), ...(a.clearScore === true ? { clearScore: true } : {}) };
    case "watch":
      if (!watcherId(a.id) || typeof a.name !== "string" || !Number.isInteger(a.team) || a.team < -1) return null;
      return { type: a.type, id: a.id, name: a.name.slice(0, NAME_MAX), team: a.team };
    case "unwatch":
      return watcherId(a.id) ? { type: a.type, id: a.id } : null;
    case "buy":
    case "refund":
      // (Which entries there are is the mode's to say, as it is applied.)
      return id(a.id) && typeof a.item === "string" && a.item.length <= BUY_ID_MAX ? { type: a.type, id: a.id, item: a.item } : null;
    case "order":
      if (!id(a.id) || typeof a.order !== "string" || !ORDER_NAME.test(a.order) || !Array.isArray(a.args) || JSON.stringify(a.args).length > ORDER_ARGS_MOST) return null;
      return { type: a.type, id: a.id, order: a.order, args: jsonCopy(a.args) as JsonValue[] };
    case "setModeOptions": {
      const options = cleanKnobs(a.options);
      return options ? { type: a.type, options } : null;
    }
    case "script":
      return cleanScript(a);
    case "god":
      if (!id(a.id) || (a.on !== undefined && typeof a.on !== "boolean")) return null;
      return { type: a.type, id: a.id, ...(a.on !== undefined ? { on: a.on } : {}) };
    default:
      return null;
  }
}

/**
 * An action log played back: before each step, `due(sim.state.tick + 1)` gives the actions that took effect on that
 * tick, in the order they were taken — hand them to `Sim.step` with the tick's commands. A `reset` starts the ticks
 * again, so what was taken after it and before the next step comes with it.
 */
export class ActionPlayback {
  private at = 0;

  constructor(private readonly log: readonly LoggedAction[]) {}

  due(nextTick: number): SimAction[] {
    const out: SimAction[] = [];
    let tick = nextTick;
    while (this.at < this.log.length && this.log[this.at]!.tick === tick) {
      const action = this.log[this.at++]!.action;
      out.push(action);
      if (action.type === "reset") tick = 1;
    }
    return out;
  }

  /** Every action has been handed out. */
  get done(): boolean {
    return this.at >= this.log.length;
  }
}
