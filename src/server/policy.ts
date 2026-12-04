/**
 * What a client may ask of its match (docs/plan principle 7 "fail closed", D22; track S.2): the server's own judgement
 * of every action a client sends, whatever the client's own screens offered — a client is never trusted to have hidden
 * what it may not ask for. Pure: the seat, the action and the match's mode and rules in, a verdict out
 * (server/acting.ts takes the action, or answers it refused).
 *
 * - **Nobody** asks for what only a match's server says (`SERVER_ACTIONS`: who is away, back, gone, watching, who changes
 *   sides, server scripts), nor for a debug operation (`debug`: the poke of a harness in its own page, never a client's over a link).
 * - **The mode's tools** (`MODE_TOOLS`: an item given, a soldier moved, the hour and the weather, a hull put down, bots
 *   put in and taken out, a body taken over) exist only where the mode has them and its rules leave them on
 *   (sim/teams/modes.ts `toolsOn`): in competitive Strike (D22) they are refused from anyone, the operator too. An
 *   item the mode leaves out (`ItemDef.notIn`: body armour in Strike's practice) is given to nobody there.
 * - **The rules** are the operator's, and only those the mode offers (sim/match-rules/ `offered`: competitive Strike's
 *   are fixed — no infinite ammunition, no fog of war off, no free camera). A field of the rules no match rule stands
 *   for (god mode, the bots' switches) is one of the sandbox's tools, and judged as one. The mode's knobs alike.
 * - **A guest** asks for what is its own and harms nobody (sim/actions.ts OWN_ACTIONS), of its own soldier — and, under
 *   the server's cheats (`sv.cheats`), for the tools (TOOL_ACTIONS), of its own soldier where one is named.
 * - **The harness** (`harness`: the operator is the debug harness of a page that steps its own match — a dev or check
 *   build: src/core/debug-gate.ts; never a release, never a server elsewhere) may ask for anything: a scenario pokes
 *   competitive matches too.
 * - Nothing at all while a replay is played (`playing`): its inputs are the recorded ones.
 */
import { OWN_ACTIONS, TOOL_ACTIONS, type ActionType, type SimAction } from "../sim/actions";
import { knobIn, MATCH_RULES, offered } from "../sim/match-rules";
import type { SimState } from "../sim/state";
import { toolsOn } from "../sim/teams/modes";
import { itemOffered } from "../sim/items/offered";
import { isRecord } from "./checks";

/** The actions a match's server alone says (sim/presence.ts, spectating, scripts): no client's, the operator's neither. */
export const SERVER_ACTIONS: ReadonlySet<string> = new Set<ActionType>(["away", "back", "quit", "watch", "unwatch", "leaveSide", "script"]);

/** The sandbox's tools as actions (docs/plan D22; `GameModeDef.tools`): none where the mode has none, whoever asks. */
export const MODE_TOOLS: ReadonlySet<string> = new Set<string>([...TOOL_ACTIONS, "addSoldier", "removeSoldier", "takeControl"]);

/** The match a verdict is given in: its mode and its rules (`toolsOn` reads both). */
export type MatchOf = Pick<SimState, "mode" | "rules">;

/** How the server judges whoever asks. */
export interface Judging {
  /** A replay is played: nobody acts. */
  readonly playing: boolean;
  /** The server's cheats (`sv.cheats`): a guest may use the tools too, where the mode has them. */
  readonly cheats?: boolean;
  /** The operator is the debug harness of a page that steps its own match (dev and check builds alone). */
  readonly harness?: boolean;
}

/** Who asks: whether it runs the match, and its player's soldier (-1: none). */
export interface Asker {
  readonly operator: boolean;
  readonly soldier: number;
}

/** May a change of the rules' field `key` be asked for in `match` (by its operator)? See the header. */
export function ruleFieldMay(key: string, match: MatchOf): boolean {
  let any = false;
  for (const def of MATCH_RULES.all) {
    if (def.rule !== key) continue;
    any = true;
    if (offered(def, match.mode.id)) return true;
  }
  // (A field no match rule stands for is one of the sandbox's switches.)
  return !any && toolsOn(match);
}

/** May the mode's knob `key` be changed in play in `match` (by its operator)? See the header. */
export function knobMay(key: string, match: MatchOf): boolean {
  for (const def of MATCH_RULES.all) if (knobIn(def, match.mode.id) === key && offered(def, match.mode.id)) return true;
  return toolsOn(match);
}

/** Every key of `raw` passes `may` (and there is one at least): a record it is not passes nothing. */
function every(raw: unknown, may: (key: string) => boolean): boolean {
  if (!isRecord(raw)) return false;
  const keys = Object.keys(raw);
  return keys.length > 0 && keys.every(may);
}

/** May `who` ask for `action` in `match` (see the header)? */
export function mayAct(who: Asker, action: SimAction, match: MatchOf, o: Judging): boolean {
  if (o.playing) return false;
  if (!isRecord(action) || typeof action.type !== "string") return false;
  if (who.operator && o.harness === true) return true;
  const type = action.type;
  if (SERVER_ACTIONS.has(type) || type === "debug") return false;
  if (MODE_TOOLS.has(type) && !toolsOn(match)) return false;
  // An item the mode leaves out (body armour in Strike's practice: sim/items/offered.ts) is given to nobody there.
  if (type === "give" && !itemOffered(String((action as { item?: unknown }).item), match.mode.id)) return false;
  if (type === "setRules") return who.operator && every((action as { rules?: unknown }).rules, (k) => ruleFieldMay(k, match));
  if (type === "setModeOptions") return who.operator && every((action as { options?: unknown }).options, (k) => knobMay(k, match));
  if (who.operator) return true;
  const tool = o.cheats === true && TOOL_ACTIONS.has(type as ActionType);
  if (!OWN_ACTIONS.has(type as ActionType) && !tool) return false;
  const id = (action as { id?: unknown }).id;
  if (tool && id === undefined) return true;
  return who.soldier >= 0 && id === who.soldier;
}

/** Is `action` one of the sandbox's tools a guest may ask for under the server's cheats (TOOL_ACTIONS)? */
export const isGuestTool = (action: unknown): boolean => isRecord(action) && typeof action.type === "string" && TOOL_ACTIONS.has(action.type as ActionType);
