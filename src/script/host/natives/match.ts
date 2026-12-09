import { contentAllowed, contentEntries } from "../../../sim/script-content";
import { ruleChanges } from "../../../sim/hooks/control-rules";
import { scoreValue } from "../../../sim/hooks/control-values";
import { askMatchEnd } from "../../../sim/hooks/match";
import { resetForRound } from "../../../sim/round-reset";
import { NO_RESPAWN, respawn, spawnInTurn } from "../../../sim/respawn";
/**
 * The match's natives (src/script/guest/match.ts and rules.ts are their face): its mode, teams and scores, its rounds
 * (the round machine of any game of rounds at a script's word: sim/rounds/control.ts) and its end, its rules (written as the
 * `setRules` action writes them, held to their ranges: sim/rules-check.ts), the items' definitions and their tunings
 * (kept in the script's host part; src/script/host/bridge.ts applies them), and words to players (the `scriptSay`
 * event: sim/events-scripts.ts).
 */
import { ITEMS } from "../../../sim/content";
import { SANDBOX_KIT } from "../../../sim/content/kits";
import { kitLoadout } from "../../../sim/items/inventory";
import { setTimeOfDay, withoutEnvRules } from "../../../sim/environment";
import { cleanRules } from "../../../sim/rules-check";
import type { ItemTuning } from "../../../sim/scripts/types";
import { DEFAULT_RULES, type SimRules } from "../../../sim/state";
import { finishMatch, finishRound, nextRound, startRound } from "../../../sim/rounds/control";
import { roundsOf } from "../../../sim/rounds/state";
import { ROUND_PHASE } from "../../../sim/rounds/types";
import { randomSpawn } from "../../../sim/teams/dm-spawns";
import { clearScores, endMatch, matchOf, matchOver } from "../../../sim/teams/match";
import { spawnAway } from "../../../sim/teams/mode-dm";
import { isFrozen } from "../../../sim/teams/mode-registry";
import { scriptedStateOf, type ScriptedHudMode } from "../../../sim/teams/mode-scripted";
import { teamDef, teamRelation, REL } from "../../../sim/teams/teams";
import type { GuestValue, NativeFn } from "../../engine/quickjs";
import type { Bridge } from "../bridge";
import type { HostedScript } from "../script";

const finite = (v: GuestValue): v is number => typeof v === "number" && Number.isFinite(v);
const KINDS = ["chat", "center", "feed"];
const HUD_MODES = new Set<string>(["default", "replace", "overlay", "none"]);
const HUD_HIDE_RE = /^[a-z0-9_-]{1,24}$/;
const HUD_HIDE_MAX = 16;
const MODE_WHAT_RE = /^[a-zA-Z0-9_.:-]{1,32}$/;
/** Key in the script's public data bag storing script-requested Surface HUD configuration. */
export const HUD_CFG_KEY = "$hud_cfg";
/** The longest words a script says at once, and the most lines it says in a tick. */
const SAY_MOST = 240;
const SAYS_A_TICK = 32;
/** Control characters and the marks that turn text round: out of what a script says. */
const UNSAID = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff]", "g");
/** The ranges of an item tuning's fields. */
const TUNING: Readonly<Record<keyof ItemTuning, readonly [number, number]>> = { damage: [0, 100], spread: [0, 100], price: [0, 1_000_000] };

const cleanShortText = (v: unknown, max: number): string | null =>
  typeof v === "string" ? v.replace(UNSAID, " ").trim().slice(0, max) : null;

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
      const c = ctx();
      const st = c.state;
      switch (field) {
        case "mode":
          return st.mode.id;
        case "hour":
          return st.env?.hour;
        case "teams":
          return JSON.stringify(st.teams.map((t, index) => ({ index, id: t.def, name: teamDef(st, index).name, score: t.score })));
        case "round": {
          const sc = scriptedStateOf(st);
          if (sc) return sc.round;
          return roundsOf(st)?.round ?? 0;
        }
        case "phase": {
          const sc = scriptedStateOf(st);
          if (sc) return sc.phase;
          return roundsOf(st)?.phase ?? "";
        }
        case "frozen":
          return isFrozen(c);
        case "over": {
          const sc = scriptedStateOf(st);
          if (sc) return sc.phase === "over" || sc.phase === "end";
          const m = matchOf(st);
          return m ? matchOver(m) : roundsOf(st)?.phase === ROUND_PHASE.End;
        }
        default:
          throw new Error(`the match has no "${String(field)}"`);
      }
    },
    mDo: (op, a, b, d) => {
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
        case "defaultKit":
          return JSON.stringify(kitLoadout(SANDBOX_KIT, "").flatMap((e) => Array<string>(Math.max(1, e.count ?? 1)).fill(e.item)));
        case "state": {
          const sc = scriptedStateOf(st);
          if (sc) return JSON.stringify(sc);
          const m = matchOf(st);
          const rd = roundsOf(st);
          return JSON.stringify({
            phase: m?.phase ?? rd?.phase ?? "play",
            match: m?.match ?? 1,
            round: rd?.round ?? 0,
            startedAt: m?.startedAt ?? 0,
            endedAt: m?.endedAt ?? -1,
            scoreLimit: m?.scoreLimit ?? 0,
            timeLimit: m?.timeLimit ?? 0,
            intermission: m?.intermission ?? 10,
            winner: m?.winner ?? rd?.winner ?? -1,
            endedBy: m?.endedBy ?? "",
            frozen: isFrozen(c),
            botsThink: true,
            dropOnDeath: true,
            hurry: true,
            hudMode: "default",
            hudHide: [],
            crosshair: true,
            title: "",
            goal: "",
            banner: "",
            ffa: st.teams.length === 1 && teamRelation(st, 0, 0) === REL.Enemy,
          });
        }
        case "findDmSpawn": {
          hs.spendNativeWork(24);
          if (!finite(a) || !Number.isInteger(a)) return "";
          const s = st.soldiers.find((o) => o.id === a);
          if (!s) return "";
          const spot = randomSpawn(c, s) ?? spawnAway(c, s, false);
          return spot ? JSON.stringify({ x: spot.spawn.x, y: spot.spawn.y, angle: spot.spawn.angle }) : "";
        }
        case "findTeamSpawn": {
          hs.spendNativeWork(12);
          if (!finite(a) || !Number.isInteger(a)) return "";
          const s = st.soldiers.find((o) => o.id === a);
          if (!s) return "";
          const spot = spawnInTurn(c, s, b === true);
          return spot ? JSON.stringify({ x: spot.spawn.x, y: spot.spawn.y, angle: spot.spawn.angle }) : "";
        }
      }
      hs.must("Moving the match on");
      hs.spendNativeWork(op === "cleanArena" || op === "resetRound" ? 64 : 8);
      switch (op) {
        case "setScore":
          if (team === null || team < 0 || !finite(b)) return false;
          st.teams[team]!.score = scoreValue(c, team, -1, "score", st.teams[team]!.score, Math.round(b));
          return true;
        case "setRelation": {
          if (!finite(a) || !finite(b) || !Number.isInteger(a) || !Number.isInteger(b)) return false;
          const n = st.teams.length;
          if (a < 0 || b < 0 || a >= n || b >= n) return false;
          const rel = d === "ally" ? REL.Ally : d === "enemy" ? REL.Enemy : d === "neutral" ? REL.Neutral : -1;
          if (rel < 0) return false;
          st.relations[a * n + b] = rel;
          return true;
        }
        case "clearScores":
          clearScores(c);
          return true;
        case "cleanArena":
          resetForRound(c, () => {});
          return true;
        case "resetRound": {
          const respawnAll = a !== false;
          resetForRound(c, respawnAll ? (s) => respawn(c, s) : () => {});
          return true;
        }
        case "setFrozen": {
          const sc = scriptedStateOf(st);
          if (!sc || typeof a !== "boolean") return false;
          sc.frozen = a;
          return true;
        }
        case "setBotsThink": {
          const sc = scriptedStateOf(st);
          if (!sc || typeof a !== "boolean") return false;
          sc.botsThink = a;
          return true;
        }
        case "setDropOnDeath": {
          const sc = scriptedStateOf(st);
          if (!sc || typeof a !== "boolean") return false;
          sc.dropOnDeath = a;
          return true;
        }
        case "setHurry": {
          const sc = scriptedStateOf(st);
          if (!sc || typeof a !== "boolean") return false;
          sc.hurry = a;
          return true;
        }
        case "setHud": {
          if (typeof a !== "string" || !HUD_MODES.has(a)) return false;
          const mode = a as ScriptedHudMode;
          let hide: string[] = [];
          let crosshair = true;
          if (typeof b === "string" && b !== "") {
            const parsed = JSON.parse(b) as { hide?: unknown; crosshair?: unknown };
            if (Array.isArray(parsed.hide)) {
              hide = parsed.hide
                .filter((x): x is string => typeof x === "string" && HUD_HIDE_RE.test(x))
                .slice(0, HUD_HIDE_MAX);
            }
            if (typeof parsed.crosshair === "boolean") crosshair = parsed.crosshair;
          }
          const sc = scriptedStateOf(st);
          if (sc) {
            sc.hudMode = mode;
            sc.hudHide = hide;
            sc.crosshair = crosshair;
          }
          hs.api.env.show(HUD_CFG_KEY, "public");
          hs.api.env.set(HUD_CFG_KEY, { mode, hide, crosshair });
          return true;
        }
        case "setState": {
          const sc = scriptedStateOf(st);
          if (!sc || typeof a !== "string") return false;
          const patch = JSON.parse(a) as Record<string, unknown>;
          if (!patch || typeof patch !== "object" || Array.isArray(patch)) return false;
          const str = (k: string, max: number): string | null => cleanShortText(patch[k], max);
          const num = (k: string): number | null => (typeof patch[k] === "number" && Number.isFinite(patch[k]) ? patch[k] : null);
          const p = str("phase", 24);
          if (p !== null && p !== "") sc.phase = p;
          const m = num("match");
          if (m !== null && m >= 1) sc.match = Math.round(m);
          const rd = num("round");
          if (rd !== null && rd >= 0) sc.round = Math.round(rd);
          const sa = num("startedAt");
          if (sa !== null && sa >= 0) sc.startedAt = sa;
          const ea = num("endedAt");
          if (ea !== null) sc.endedAt = ea;
          const sl = num("scoreLimit");
          if (sl !== null && sl >= 0) sc.scoreLimit = Math.round(sl);
          const tl = num("timeLimit");
          if (tl !== null && tl >= 0) sc.timeLimit = tl;
          const im = num("intermission");
          if (im !== null && im >= 0) sc.intermission = im;
          const win = num("winner");
          if (win !== null && Number.isInteger(win)) sc.winner = win;
          const eb = str("endedBy", 32);
          if (eb !== null) sc.endedBy = eb;
          if (typeof patch.frozen === "boolean") sc.frozen = patch.frozen;
          if (typeof patch.botsThink === "boolean") sc.botsThink = patch.botsThink;
          if (typeof patch.dropOnDeath === "boolean") sc.dropOnDeath = patch.dropOnDeath;
          if (typeof patch.hurry === "boolean") sc.hurry = patch.hurry;
          if (typeof patch.ffa === "boolean") sc.ffa = patch.ffa;
          const title = str("title", 48);
          if (title !== null) sc.title = title;
          const goal = str("goal", 64);
          if (goal !== null) sc.goal = goal;
          const banner = str("banner", 96);
          if (banner !== null) sc.banner = banner;
          return true;
        }
        case "emitMode": {
          if (typeof a !== "string" || !MODE_WHAT_RE.test(a)) return false;
          const winner = finite(b) && Number.isInteger(b) ? b : -1;
          const sc = scriptedStateOf(st);
          const matchNum = finite(d) && Number.isInteger(d) && d >= 0 ? d : (sc?.match ?? 1);
          c.emit("mode", { mode: st.mode.id, what: a, winner, match: matchNum });
          return true;
        }
        case "startRound":
          return startRound(c);
        case "endRound":
          // (-1: the round drawn, where its game has draws.)
          return team !== null && finishRound(c, team, typeof b === "string" && b !== "" ? b.slice(0, 40) : "script");
        case "nextRound":
          return nextRound(c);
        case "end": {
          const reason = typeof b === "string" && b !== "" ? b.slice(0, 40) : "script";
          const sc = scriptedStateOf(st);
          if (sc) {
            if (sc.phase === "over" || sc.phase === "end") return false;
            const winId = finite(a) && Number.isInteger(a) ? a : -1;
            const resolved = askMatchEnd(c, c.hooks.matchEnd, winId, reason);
            if (resolved === null) return false;
            sc.phase = "over";
            sc.endedAt = st.time;
            sc.winner = resolved;
            sc.endedBy = reason;
            sc.frozen = true;
            c.emit("mode", { mode: st.mode.id, what: "end", winner: resolved, match: sc.match });
            return true;
          }
          if (team === null) return false;
          const m = matchOf(st);
          if (m) {
            if (matchOver(m)) return false;
            endMatch(c, m, { leader: team, score: team >= 0 ? st.teams[team]!.score : 0, tied: team < 0 }, reason);
            return matchOver(m);
          }
          return finishMatch(c, team, reason);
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
export { NO_RESPAWN };
