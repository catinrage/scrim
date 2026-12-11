/**
 * The server's variables as its console reads and sets them (src/server/admin/defs.ts: the registry):
 *
 * - **`sv.*`**, the server's own settings (`AdminHost.settings`): its name, its password, the most players, its
 *   cheats, whether an empty match waits, how long a match that stands waits, how long a dropped player's seat is
 *   kept — each live, told to the clients where
 *   they show it; and those set only as it starts (its token, its ports, its pages …), printed and refused.
 * - **`bot.*`**: how many soldiers the match keeps (`bot.quota`: bots come and go) and how well they fight.
 * - **`rules.*`, `bots.think`, `bots.fire`**: the sandbox's switches no match rule stands for (god mode for everyone,
 *   no reloads …), as the page's console names them — set as the sandbox panel sets them, where the mode has the
 *   sandbox's tools.
 * - **`mp.*`**, a match rule each (sim/match-rules/): a field of the rules changes at once (`setRules`); a knob of the
 *   mode's as the mode says (`setModeOptions`: at once where its clock re-reads it, at Strike's next round) — and
 *   each set says when it takes effect.
 *
 * What changes the match is an action on the server's sim (tick-stamped, logged: a replay plays it); what changes the
 * server is said in its log, with who changed it. A secret's value (the password, the token) is never printed.
 */
import { isSha256Hex } from "../../src/core/integrity";
import type { AdminAlias, AdminVarDef } from "../../src/server/admin/defs";
import { numberOf } from "../../src/server/admin/words";
import { BOT_DIFFICULTIES } from "../../src/sim/content";
import { formatRule, knobIn, offered, parseRule, ruleById, ruleNow, ruleTakes, ruleText, ruleValue, takesOf, type MatchRuleDef, type RuleValue } from "../../src/sim/match-rules";
import { modeById, toolsOn } from "../../src/sim/teams/modes";
import { MAX_RECONNECT_S } from "../config";
import type { AdminContext } from "./console";
import type { AdminHost } from "./host";
import { MAX_PLAYERS } from "../../src/sim/recipe";
import { fitBots, quotaSeats } from "./players";

const YES = new Set(["1", "on", "true", "yes"]);
const NO = new Set(["0", "off", "false", "no"]);
const onOff = (v: boolean): string => (v ? "1 (on)" : "0 (off)");
/** A switch's word as it was written: true, false, or undefined — none. */
const switchOf = (text: string): boolean | undefined => (YES.has(text.trim().toLowerCase()) ? true : NO.has(text.trim().toLowerCase()) ? false : undefined);
/** What was written, its quotes taken off already: "" for a word that clears ("", none). */
const cleared = (text: string): string => (["none", '""', "''"].includes(text.trim().toLowerCase()) ? "" : text.trim());

/** A variable of the server's own: how it reads, and how it is set (absent: only as the server starts). */
interface Own {
  get(host: AdminHost): string;
  set?(c: AdminContext, text: string): void;
}

/** Set a setting and say so: in the console, in the log — and to the clients, where they show it. */
function settled(c: AdminContext, id: string, shown: string, note: string): void {
  c.host.settingsChanged();
  c.row(id, `${shown}  ·  ${note}`);
  c.changed(`${id} is ${shown}`);
}

const startup = (get: (host: AdminHost) => string): Own => ({ get });

const OWN: Readonly<Record<string, Own>> = {
  "sv.name": {
    get: (h) => JSON.stringify(h.settings.name),
    set(c, text) {
      const name = text.trim().slice(0, 64);
      if (name === "") return c.fail("sv.name takes a name: an empty one is none.");
      c.host.settings.name = name;
      settled(c, "sv.name", JSON.stringify(name), "shown to whoever joins from now on");
    },
  },
  "sv.password": {
    get: (h) => (h.settings.password === "" ? "none" : "set"),
    set(c, text) {
      const word = cleared(text).slice(0, 64);
      c.host.settings.password = word;
      settled(c, "sv.password", word === "" ? "none" : "set", word === "" ? "anyone may join" : "whoever joins from now on must give it");
    },
  },
  "sv.max_players": {
    get: (h) => String(h.settings.maxPlayers),
    set(c, text) {
      const n = numberOf(text);
      if (n === null || !Number.isInteger(n) || n < 1 || n > MAX_PLAYERS) return c.fail(`sv.max_players takes 1 to ${MAX_PLAYERS}: "${text}" is none.`);
      c.host.settings.maxPlayers = n;
      const over = c.host.match.clients - n;
      settled(c, "sv.max_players", String(n), over > 0 ? `nobody more joins until ${over} of those in have left` : "from now on");
    },
  },
  "sv.cheats": {
    get: (h) => onOff(h.settings.cheats),
    set(c, text) {
      const on = switchOf(text);
      if (on === undefined) return c.fail(`sv.cheats is on or off, not "${text}".`);
      const mode = modeById(c.host.mode);
      // (A competitive game has no sandbox tools, for anyone: docs/plan D22.)
      if (on && mode.tools === false) return c.fail(`sv.cheats: ${mode.name} has no sandbox tools — not for its operator, not for anyone.`);
      c.host.settings.cheats = on;
      settled(c, "sv.cheats", onOff(on), on ? "everyone may use the sandbox's tools" : "only the operator may use the sandbox's tools");
    },
  },
  "sv.pause_empty": {
    get: (h) => onOff(h.settings.idle === "pause"),
    set(c, text) {
      const on = switchOf(text);
      if (on === undefined) return c.fail(`sv.pause_empty is on or off, not "${text}".`);
      c.host.settings.idle = on ? "pause" : "run";
      settled(c, "sv.pause_empty", onOff(on), on ? "with nobody playing, the match waits" : "with nobody playing, the bots play on");
    },
  },
  "sv.restart_after": {
    get: (h) => `${h.settings.restartAfter} s`,
    set(c, text) {
      const n = numberOf(text);
      if (n === null || n < 0 || n > 3600) return c.fail(`sv.restart_after takes seconds, 0 to 3600: "${text}" is none.`);
      c.host.settings.restartAfter = n;
      settled(c, "sv.restart_after", `${n} s`, "a match that ends and stands starts over after it");
    },
  },
  "sv.reconnect_time": {
    get: (h) => `${h.settings.reconnectTime} s`,
    set(c, text) {
      const n = numberOf(text);
      if (n === null || n < 0 || n > MAX_RECONNECT_S) return c.fail(`sv.reconnect_time takes seconds, 0 to ${MAX_RECONNECT_S}: "${text}" is none.`);
      c.host.settings.reconnectTime = n;
      settled(c, "sv.reconnect_time", `${n} s`, n > 0 ? "a player whose connection drops keeps its place that long" : "a player whose connection drops has left");
    },
  },
  "sv.replays_keep": {
    get: (h) => String(h.settings.replaysKeep),
    set(c, text) {
      const n = numberOf(text);
      if (n === null || !Number.isInteger(n) || n < 0 || n > 1000) return c.fail(`sv.replays_keep takes 0 to 1000: "${text}" is none.`);
      c.host.settings.replaysKeep = n;
      settled(c, "sv.replays_keep", String(n), n === 0 ? "no replay is written from now on" : `the newest ${n} are kept, as the next one is written`);
    },
  },
  "sv.replays_public": {
    get: (h) => onOff(h.settings.replaysPublic),
    set(c, text) {
      const on = switchOf(text);
      if (on === undefined) return c.fail(`sv.replays_public is on or off, not "${text}".`);
      c.host.settings.replaysPublic = on;
      settled(c, "sv.replays_public", onOff(on), on ? "anyone may fetch any replay" : "a player may fetch only those it played in");
    },
  },
  "sv.map_vote": {
    get: (h) => onOff(h.settings.mapVote),
    set(c, text) {
      const on = switchOf(text);
      if (on === undefined) return c.fail(`sv.map_vote is on or off, not "${text}".`);
      c.host.settings.mapVote = on;
      settled(c, "sv.map_vote", onOff(on), on ? "an end-of-match map & mode vote opens when a match ends" : "matches continue without a map vote");
    },
  },
  "sv.pure": {
    get: (h) => onOff(h.settings.pure),
    set(c, text) {
      const on = switchOf(text);
      if (on === undefined) return c.fail(`sv.pure is on or off, not "${text}".`);
      c.host.settings.pure = on;
      settled(c, "sv.pure", onOff(on), on ? "joining clients must have a verified Scrim desktop install" : "any client (desktop or browser) may join");
    },
  },
  "sv.pure_hash": {
    get: (h) => (h.settings.pureHash === "" ? "any verified build" : h.settings.pureHash),
    set(c, text) {
      const clean = text.trim().toLowerCase();
      if (clean !== "" && !isSha256Hex(clean)) return c.fail(`sv.pure_hash takes a 64-char SHA-256 hex digest or "" (empty).`);
      c.host.settings.pureHash = clean;
      settled(c, "sv.pure_hash", clean === "" ? "any verified build" : clean, clean === "" ? "any verified desktop install passes sv.pure" : "only clients matching this exact bundle hash pass sv.pure");
    },
  },
  "sv.admin_token": startup((h) => (h.config.adminToken === "" ? "none (nobody is the operator; no rcon)" : "set")),
  "sv.port": startup((h) => String(h.config.port)),
  "sv.udp": startup((h) => (h.config.udp === null ? "off" : h.config.udp === 0 ? `${h.config.port} (as sv.port)` : String(h.config.udp))),
  "sv.host": startup((h) => h.config.host),
  "sv.origins": startup((h) => h.config.origins.join(" ")),
  "sv.compress": startup((h) => onOff(h.config.compress)),
  "sv.exact": startup((h) => onOff(h.config.exact)),
  "sv.log_every": startup((h) => `${h.config.logEvery} s`),
  "sv.ban_file": startup((h) => (h.config.bans === "" ? "off (memory only)" : h.config.bans)),
  "bot.quota": {
    get: (h) => String(h.seats.reduce((a, b) => a + b, 0)),
    set(c, text) {
      const n = numberOf(text);
      if (n === null || !Number.isInteger(n) || n < 0 || n > MAX_PLAYERS) return c.fail(`bot.quota takes 0 to ${MAX_PLAYERS}: "${text}" is none.`);
      const host = c.host;
      host.setSeats(quotaSeats(n, host.match.sim.state.teams.length));
      const { added, removed } = fitBots(host);
      host.match.sync();
      c.row("bot.quota", `${n}  ·  ${host.seats.join(" v ")} a side${added + removed > 0 ? `: ${added} bots in, ${removed} out` : ""}`);
      c.changed(`bot.quota is ${n} (${host.seats.join("v")})`);
    },
  },
  "bot.difficulty": {
    get: (h) => h.match.sim.rules.botDifficulty,
    set(c, text) {
      const t = text.trim().toLowerCase();
      const all = BOT_DIFFICULTIES.all.filter((d) => !d.id.startsWith("test-"));
      // (CS2's 0 to 3: easy, normal, hard, expert.)
      const def = /^\d$/.test(t) ? all[Number(t)] : all.find((d) => d.id === t || d.name.toLowerCase() === t);
      if (!def) return c.fail(`bot.difficulty is ${all.map((d) => d.id).join(", ")} (0 to ${all.length - 1}), not "${text}".`);
      c.host.match.sim.dispatch({ type: "setRules", rules: { botDifficulty: def.id } });
      c.host.match.sync();
      c.row("bot.difficulty", `${def.id}  ·  from now on`);
      c.changed(`bot.difficulty is ${def.id}`);
    },
  },
};

/** The flag that sets a variable set only as the server starts ("sv.log_every": --log-every). */
const flagOf = (id: string): string => `--${id.slice(id.indexOf(".") + 1).replace(/_/g, "-")}`;

/** What `def` reads now, as the console prints it ("" where it has nothing to say). */
export function variableValue(host: AdminHost, def: AdminVarDef, alias?: AdminAlias): string {
  if (def.rule !== undefined) {
    const rule = ruleById(def.rule);
    if (!rule || !offered(rule, host.mode)) return `not a rule of ${modeById(host.mode).name}`;
    const v = ruleNow(rule, host.mode, host.match.sim.rules, host.match.sim.modeOptions);
    return alias?.factor ? `${Number(v) / alias.factor}  (${formatRule(rule, v)})` : `${ruleText(rule, v)}  (${formatRule(rule, v)})`;
  }
  if (def.field !== undefined) return onOff((host.match.sim.rules as unknown as Record<string, unknown>)[def.field] === true);
  return OWN[def.id]?.get(host) ?? "";
}

/** Print `def` (named by `alias`, when it was): its value, what it takes, its help. */
export function printVariable(c: AdminContext, def: AdminVarDef, alias?: AdminAlias): void {
  const name = alias?.name ?? def.id;
  const facts = [variableValue(c.host, def, alias), alias?.factor ? `${def.takes} (here: ÷${alias.factor})` : def.takes];
  if (alias) facts.push(`= ${def.id}`);
  c.row(name, facts.join("  ·  "));
  c.row("", def.help);
}

/** Set `def` (named by `alias`, when it was) to what `text` writes (see the header). */
export function setVariable(c: AdminContext, def: AdminVarDef, text: string, alias?: AdminAlias): void {
  if (def.rule !== undefined) {
    const rule = ruleById(def.rule);
    if (!rule) return c.fail(`${def.id} names no rule.`);
    return setRule(c, def, rule, text, alias);
  }
  if (def.field !== undefined) return setSwitch(c, def, def.field, text);
  const own = OWN[def.id];
  if (!own?.set) return c.fail(`${def.id} is set only as the server starts (${def.id === "sv.admin_token" ? "--admin-token, or SCRIM_ADMIN_TOKEN" : flagOf(def.id)}, or its configuration file).`);
  own.set(c, text);
}

/**
 * Set the sandbox's switch `def` (the rules' field `field`: `rules.god`, `bots.think` …) to what `text` writes: by
 * action, as the sandbox panel sets it — where the mode has the sandbox's tools (competitive Strike has none: D22).
 */
function setSwitch(c: AdminContext, def: AdminVarDef, field: string, text: string): void {
  const sim = c.host.match.sim;
  if (!toolsOn(sim.state)) return c.fail(`${def.id} is one of the sandbox's tools: ${modeById(c.host.mode).name} has none.`);
  const on = switchOf(text);
  if (on === undefined) return c.fail(`${def.id} is on or off, not "${text}".`);
  if (sim.dispatch({ type: "setRules", rules: { [field]: on } }) !== true) return c.fail(`${def.id}: the match did not take it.`);
  c.host.match.sync();
  c.row(def.id, `${onOff(on)}  ·  from now on`);
  c.changed(`${def.id} is ${on ? "on" : "off"}`);
}

/** When a change takes effect, in words. */
const WHEN: Readonly<Record<"now" | "round" | "match", string>> = { now: "from now on", round: "from the next round", match: "from the next match (mp.restartgame starts one)" };

/** Set match rule `rule` (variable `def`) to what `text` writes: by action, saying when it takes effect. */
function setRule(c: AdminContext, def: AdminVarDef, rule: MatchRuleDef, text: string, alias?: AdminAlias): void {
  const host = c.host;
  const mode = modeById(host.mode);
  // (A rule the mode does not offer — a competitive game's fog, ammunition, armour: docs/plan D22 — is no rule of it.)
  if (!offered(rule, mode)) return c.fail(`${def.id} is not a rule of ${mode.name}.`);
  const n = alias?.factor ? numberOf(text) : null;
  const value: RuleValue | undefined = alias?.factor && rule.type === "number" ? (n === null ? undefined : ruleValue(rule, n * alias.factor)) : parseRule(rule, text);
  if (value === undefined) return c.fail(`${alias?.name ?? def.id} takes ${takesOf(rule)}${alias?.factor ? ` (here: ÷${alias.factor})` : ""}: "${text}" is none.`);
  const sim = host.match.sim;
  const knob = knobIn(rule, mode);
  const took = knob !== null ? sim.dispatch({ type: "setModeOptions", options: { [knob]: Number(value) * (rule.factor ?? 1) } }) : sim.dispatch({ type: "setRules", rules: { [rule.rule!]: value } });
  if (took !== true) return c.fail(`${def.id}: the match did not take it.`);
  host.match.sync();
  host.ruleSet(rule.id, value);
  const when = WHEN[ruleTakes(rule, mode)];
  const shown = formatRule(rule, value);
  c.row(alias?.name ?? def.id, `${shown}  ·  ${when}`);
  c.changed(`${def.id} is ${shown}, ${when}`);
}
