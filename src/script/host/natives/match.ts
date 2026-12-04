import { contentAllowed, contentEntries } from "../../../sim/script-content";
import { ruleChanges } from "../../../sim/hooks/control-rules";
import { scoreValue } from "../../../sim/hooks/control-values";
import { resetForRound } from "../../../sim/round-reset";
/**
 * The match's natives (src/script/guest/match.ts and rules.ts are their face): its mode, teams and scores, its rounds
 * (the round machine of any game of rounds at a script's word: sim/rounds/control.ts) and its end, its rules (written as the
 * `setRules` action writes them, held to their ranges: sim/rules-check.ts), the items' definitions and their tunings
 * (kept in the script's host part; src/script/host/bridge.ts applies them), and words to players (the `scriptSay`
 * event: sim/events-scripts.ts).
 */
import { ITEMS } from "../../../sim/content";
import { setTimeOfDay, withoutEnvRules } from "../../../sim/environment";
import { cleanRules } from "../../../sim/rules-check";
import type { ItemTuning } from "../../../sim/scripts/types";
import { DEFAULT_RULES, type SimRules } from "../../../sim/state";
import { finishMatch, finishRound, nextRound, startRound } from "../../../sim/rounds/control";
import { roundsOf } from "../../../sim/rounds/state";
import { ROUND_PHASE } from "../../../sim/rounds/types";
import { endMatch, matchOf, matchOver } from "../../../sim/teams/match";
import { teamDef, teamRelation, REL } from "../../../sim/teams/teams";
import type { GuestValue, NativeFn } from "../../engine/quickjs";
import type { Bridge } from "../bridge";
import type { HostedScript } from "../script";

const finite = (v: GuestValue): v is number => typeof v === "number" && Number.isFinite(v);
const KINDS = ["chat", "center", "feed"];
/** The longest words a script says at once, and the most lines it says in a tick. */
const SAY_MOST = 240;
const SAYS_A_TICK = 32;
/** Control characters and the marks that turn text round: out of what a script says. */
const UNSAID = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff]", "g");
/** The ranges of an item tuning's fields. */
const TUNING: Readonly<Record<keyof ItemTuning, readonly [number, number]>> = { damage: [0, 100], spread: [0, 100], price: [0, 1_000_000] };

/** `raw` (a tuning as the guest gives it) over `had`: each field held to its range, null taking it back. */
function tuned(had: ItemTuning | undefined, raw: Record<string, unknown>): ItemTuning {
  const out: ItemTuning = { ...had };
  for (const [k, v] of Object.entries(raw)) {
    const range = TUNING[k as keyof ItemTuning];
    if (!range) throw new Error(`an item's tuning has no "${k}"`);
    if (v === null) delete out[k as keyof ItemTuning];
    else if (typeof v === "number" && Number.isFinite(v)) out[k as keyof ItemTuning] = Math.min(range[1], Math.max(range[0], k === "price" ? Math.round(v) : v));
    else throw new Error(`an item's "${k}" is a number, or null`);
  }
  return out;
}

export function matchNatives(hs: HostedScript, bridge: Bridge): Record<string, NativeFn> {
  const ctx = () => hs.api.sim;
  let saidAt = -1;
  let said = 0;
  return {
    mGet: (field) => {
      const st = ctx().state;
      switch (field) {
        case "mode":
          return st.mode.id;
        case "hour":
          return st.env?.hour;
        case "teams":
          return JSON.stringify(st.teams.map((t, index) => ({ index, id: t.def, name: teamDef(st, index).name, score: t.score })));
        case "round":
          return roundsOf(st)?.round ?? 0;
        case "phase":
          return roundsOf(st)?.phase ?? "";
        case "over": {
          const m = matchOf(st);
          return m ? matchOver(m) : roundsOf(st)?.phase === ROUND_PHASE.End;
        }
        default:
          throw new Error(`the match has no "${String(field)}"`);
      }
    },
    mDo: (op, a, b) => {
      const c = ctx();
      const st = c.state;
      const team = finite(a) && Number.isInteger(a) && a >= -1 && a < st.teams.length ? a : null;
      switch (op) {
        case "timeOfDay":
          hs.must("Changing the time of day");
          hs.spendNativeWork(8);
          if (!finite(a) || (b !== undefined && !finite(b))) return false;
          setTimeOfDay(st, a, typeof b === "number" ? b : undefined);
          return true;
        case "score":
          return team !== null && team >= 0 ? st.teams[team]!.score : 0;
        case "enemies":
          return finite(a) && finite(b) && teamRelation(st, a, b) === REL.Enemy;
        case "option": {
          const v = typeof a === "string" ? c.modeOptions?.[a] : undefined;
          return typeof v === "number" ? v : undefined;
        }
      }
      hs.must("Moving the match on");
      hs.spendNativeWork(op === "cleanArena" ? 64 : 8);
      switch (op) {
        case "setScore":
          if (team === null || team < 0 || !finite(b)) return false;
          st.teams[team]!.score = scoreValue(c, team, -1, "score", st.teams[team]!.score, Math.round(b));
          return true;
        case "cleanArena":
          resetForRound(c, () => {});
          return true;
        case "startRound":
          return startRound(c);
        case "endRound":
          // (-1: the round drawn, where its game has draws.)
          return team !== null && finishRound(c, team, typeof b === "string" && b !== "" ? b.slice(0, 40) : "script");
        case "nextRound":
          return nextRound(c);
        case "end": {
          if (team === null) return false;
          const m = matchOf(st);
          if (m) {
            if (matchOver(m)) return false;
            endMatch(c, m, { leader: team, score: team >= 0 ? st.teams[team]!.score : 0, tied: team < 0 }, "script");
            return matchOver(m);
          }
          return finishMatch(c, team);
        }
        default:
          throw new Error(`the match cannot "${String(op)}"`);
      }
    },
    rGet: (name) => (typeof name === "string" && Object.hasOwn(DEFAULT_RULES, name) ? JSON.stringify(ctx().state.rules[name as keyof SimRules]) : ""),
    rSet: (name, text) => {
      hs.must("Setting a rule");
      hs.spendNativeWork(4);
      if (typeof name !== "string" || !Object.hasOwn(DEFAULT_RULES, name)) return false;
      const clean = cleanRules({ [name]: JSON.parse(String(text)) });
      if (!Object.hasOwn(clean, name)) return false;
      const st = ctx().state;
      // (As the `setRules` action writes them: with an environment, the rules that follow from it are its own.)
      const applied = ruleChanges(ctx(), st.env ? withoutEnvRules(clean) : clean);
      Object.assign(st.rules, applied);
      return Object.hasOwn(applied, name);
    },
    rAll: () => JSON.stringify(ctx().state.rules),
    iDef: (id) => {
      const def = typeof id === "string" && contentAllowed(ctx().state,id,"item") ? ITEMS.find(id) : undefined;
      return def ? JSON.stringify(def) : undefined;
    },
    iList: () => JSON.stringify([...ITEMS.all.map((d) => d.id),...contentEntries(ctx().state).filter(e=>e.kind==="item").map(e=>e.id)]),
    iTune: (soldier, item, text) => {
      hs.must("Tuning an item");
      hs.spendNativeWork(4);
      if (typeof item !== "string" || !ITEMS.find(item) || !contentAllowed(ctx().state,item,"item")) throw new Error(`there is no item "${String(item)}"`);
      const part = hs.part();
      const raw = JSON.parse(String(text)) as Record<string, unknown>;
      if (finite(soldier) && soldier >= 0) {
        const key = String(soldier);
        const kit = (part.kits[key] ??= {});
        kit[item] = tuned(kit[item], raw);
        if (Object.keys(kit[item]).length === 0) delete kit[item];
        if (Object.keys(kit).length === 0) delete part.kits[key];
      } else {
        part.items[item] = tuned(part.items[item], raw);
        if (Object.keys(part.items[item]).length === 0) delete part.items[item];
      }
      bridge.tune();
    },
    iTuned: (soldier, item) => {
      const part = ctx().state.scripts?.bags[hs.id]?.host;
      if (!part || typeof item !== "string") return "{}";
      const own = finite(soldier) && soldier >= 0 ? part.kits[String(soldier)]?.[item] : undefined;
      return JSON.stringify({ ...part.items[item], ...own });
    },
    say: (kind, to, team, text) => {
      hs.must("Saying something");
      hs.spendNativeWork(4);
      if (typeof kind !== "string" || !KINDS.includes(kind)) throw new Error(`words are said in "chat", "center" or "feed"`);
      const tick = ctx().state.tick;
      if (tick !== saidAt) {
        saidAt = tick;
        said = 0;
      }
      if (++said > SAYS_A_TICK) return;
      const words = String(text).replace(UNSAID, " ").trim().slice(0, SAY_MOST);
      if (words === "") return;
      ctx().emit("scriptSay", { script: hs.id, kind, text: words, to: finite(to) && to >= 0 ? to : -1, team: finite(team) && team >= 0 ? team : -1 });
    },
  };
}
