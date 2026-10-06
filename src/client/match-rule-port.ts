/**
 * A game's match rules as the page's settings reach them (client/config/apply.ts `MatchRulePort`: the console's
 * `mp.*`): a rule as the match plays it now — its field of the sim's rules, or its mode's knob (sim/match-rules/
 * `ruleNow`) — and the way to ask for another: a `setRules` action, a tick-stamped input (docs/plan principle 2), for a
 * rule that changes in play (`liveIn`). A knob, or a rule read only as a match is made, is fixed until the next match:
 * the setup, Host a game and the server's flags set it.
 *
 * What was asked is what is shown until the match says otherwise or a moment has passed (an action's answer comes with
 * a later state): so the console prints what it was told, not the value it is about to leave.
 */
import type { Dispatch } from "../sim/actions";
import { liveIn, offered, ruleById, ruleNow, type RuleValue } from "../sim/match-rules";
import type { SimRules } from "../sim/state";
import type { ModeOptions } from "../sim/teams/modes";
import type { MatchRulePort } from "./config/apply";

/** What the port reads of the match: its mode, its rules, its knobs, its tick. */
export interface RuledMatch {
  readonly state: { readonly tick: number; readonly mode: { readonly id: string } };
  readonly rules: Readonly<SimRules>;
  readonly modeOptions: ModeOptions;
}

/** How long a value asked for is shown before the match's own is again (ticks: 2 s). */
const ASKED_FOR = 128;

/** The port of the match `sim()` is, asking through `dispatch`; nothing is asked where `guest()` (a server's match elsewhere). */
export function matchRulePort(sim: () => RuledMatch, dispatch: Dispatch, guest: () => boolean): MatchRulePort {
  const asked = new Map<string, { readonly value: RuleValue; readonly tick: number }>();
  return {
    get(id) {
      const def = ruleById(id);
      const s = sim();
      if (!def || !offered(def, s.state.mode.id)) return undefined;
      const now = ruleNow(def, s.state.mode.id, s.rules, s.modeOptions);
      const ask = asked.get(id);
      if (ask && ask.value !== now && s.state.tick - ask.tick < ASKED_FOR) return ask.value;
      asked.delete(id);
      return now;
    },
    set(id, value) {
      const def = ruleById(id);
      const s = sim();
      if (guest() || !def || def.rule === undefined || !liveIn(def, s.state.mode.id) || typeof value === "string") return false;
      asked.set(id, { value, tick: s.state.tick });
      dispatch({ type: "setRules", rules: { [def.rule]: value } });
      return true;
    },
  };
}
