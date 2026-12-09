/**
 * Game options from the page URL (src/main.ts; docs/ARCHITECTURE.md "Debug
 * API"). The shot harness adds its own with SHOT_QUERY.
 *
 *  - `?manual` — the shot harness: the clock never runs (time moves only
 *    through __scrim.debugStep) and bots stand still, AI off, unless `?ai=1`:
 *    scenarios get a still, controllable world by default and switch the AI
 *    on (`?ai=1`, or settings.botsAi + applySettings()) when they want a fight;
 *  - `?live` (or nothing) — the real-time loop; bots think;
 *  - `?ai=0|1` — the bots' AI off / on, whatever the mode;
 *  - `?bots=FvE` — F bot teammates and E enemy bots (default 0v1: Viper), at
 *    most MAX_BOTS_PER_TEAM a side and MAX_BOTS in all; one count per team in play (`?bots=2v3v3`
 *    with three teams);
 *  - `?map=<id>` — a map from the registry (default Dust Valley; `dust-yard`,
 *    `test-yard`);
 *  - `?teams=a,b,c` — the teams in play, by index (TEAMS ids: default
 *    `raiders,taskforce`; the player is on the first); `?ffa` — everyone
 *    hostile, each team to itself too (a free-for-all);
 *  - `?testdefs` — the shot harness: the test-only definitions join the
 *    registries before the game is built (`registerTestDefs`: the N-team
 *    proofs' third team, for `?teams=raiders,taskforce,test-militia`);
 *  - `?difficulty=easy|normal|hard|expert` — how well bots fight
 *    (BOT_DIFFICULTIES; default Normal; an unknown one is ignored);
 *  - `?solid=0|1` — soldiers pass through each other (0), or can't (1: the
 *    default);
 *  - `?noreload=1` — magazines never run dry (the sandbox's "No reloads";
 *    `?noreload=0` off), over the remembered setting;
 *  - `?mode=tdm|dm|heist` — a game mode (sim/teams/modes.ts; default the
 *    sandbox): Team Deathmatch or Deathmatch, with `?limit=N` (the score that
 *    wins; 0 or none: no limit) and `?minutes=M` (the time limit; 0 or none: no clock) over its own;
 *    Heist, on its test map at night (the mode's own hour and moon, under
 *    the page's: `?time=` still sets the hour);
 *  - `?time=H` — the hour the match opens at (0..24, e.g. `19.5`; default 18,
 *    golden hour), and `?weather=clear|windy|mist|rain|storm|snow|blizzard` —
 *    its weather, with that weather's own wind, over the remembered one (the
 *    main menu's setup starts a match with them: ui/shell/setup.ts);
 *  - `?rules=friendly-fire:1,regen:1,regen-delay:4` — the match rules it is played with (sim/match-rules/: each by its
 *    flag, as the server takes it; client/match-rules.ts);
 *  - `?scripts=gun-game.ts,tally.js` — the scripts single player hosts: files of the desktop app's addons/ folder
 *    (client/addons.ts; the main menu's Scripts row);
 *  - `?record=1` — the match is recorded as it is played (sim/replay.ts): `__scrim.game.replay()` gives the replay so
 *    far, to save as a file that `?replay=<file>` plays back (src/main.ts, client/replay-driver.ts);
 *  - `?local=1` — the sim is stepped in the page, with no server (client/listen.ts): the fallback of one release;
 *    `?wire=json|clone` — every message between the game and its server goes through a JSON round trip or a
 *    structured clone (debug: net/loopback.ts); `?filtered=1` — the page's own client is sent only what its player
 *    may know, as a guest of its match would be (the interest filter: sim/interest/);
 *  - `?ping=MS` — the link between the game and its server takes time (client/net/lag.ts): a round trip of MS
 *    milliseconds, with `&jitter=MS` (how much it varies, ±) and `&loss=PERCENT` (lost each way) — the server still
 *    runs in the page; `&lanes=datagram`: a lost command is gone (the default: one stream, as a WebSocket — a lost
 *    message stalls what follows); `?netgraph=1|0` — the net graph (ui/net-graph.ts; on by itself with `ping`).
 *    With `?join=` it is the link to that server that takes the time, on this page's end (net/conditioned.ts).
 *  - `?join=ws://host:port` — the page opens straight into that server's match (client/session `join`; the address
 *    as the menu's Join a server takes it: net/address.ts), `&name=Ada` as that player (default: the name the page
 *    remembers), `&admin=WORD` with the server's admin token: its operator, `&side=auto|N` for that side without
 *    being asked (the team pick: `auto` is the server's choice, N a team in play — 0 the first).
 */
import { mapById } from "../maps";
import { firstPartyGame } from "../custom-games/catalog";
import { BOT_DIFFICULTIES, TEAMS } from "../sim/content";
import { TEST_TEAM_DEFS } from "../sim/content/teams";
import { SCRIPTED_MODE } from "../sim/teams/mode-scripted";
import { modes } from "../sim/teams/modes";
import { isNoneWord } from "../sim/match-rules";
import { capRoster } from "../sim/recipe";
import { FIRST_PARTY_PREFIX } from "./addons";
import type { GameOptions } from "./game";
import { readRulesText, rulesPlan } from "./match-rules";
import { isAddonName } from "./desktop-api";
import { PRESET_WIND, WEATHER_KINDS, type WeatherKind } from "./weather";

/**
 * The options of an address that name a match, or how it is run — every one this file and src/main.ts read. With any
 * of them the page opens that match directly; with none it opens on the main menu (ui/shell/gate.ts). An option that
 * only looks at the page (`?boot=1`, `?gldebug=1`) is not one.
 */
export const GAME_OPTIONS = ["manual", "live", "ai", "bots", "map", "teams", "ffa", "testdefs", "difficulty", "solid", "noreload", "mode", "game", "limit", "minutes", "time", "weather", "record", "replay", "ping", "join", "rules", "scripts"] as const;

/** A number from the query, if it is one (≥ 0). */
function count(params: URLSearchParams, key: string): number | null {
  const raw = params.get(key);
  const n = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * `?testdefs`: the test-only definitions join the registries — today the N-team proofs' third team (sim/content/teams.ts
 * TEST_TEAM_DEFS). Only for the page that asks (the shot harness's `teams-three`): the game holds none otherwise. Call
 * it once, before the game is built.
 */
export function registerTestDefs(params: URLSearchParams): void {
  if (params.has("testdefs")) TEAMS.add(...TEST_TEAM_DEFS);
}

export function optionsFromQuery(params: URLSearchParams): GameOptions {
  const manual = params.has("manual");
  const ai = params.get("ai");
  const opts: GameOptions = { settings: { botsAi: ai === null ? !manual : ai !== "0" && ai !== "off" } };
  const map = params.get("map");
  if (map) opts.map = mapById(map);
  const bots = params.get("bots") ?? "";
  if (/^\d+(?:v\d+)*$/.test(bots)) opts.bots = capRoster(bots.split("v").map(Number));
  const teams = (params.get("teams") ?? "").split(",").filter((t) => t !== "");
  if (teams.length > 0) opts.teams = teams;
  if (params.has("ffa")) opts.freeForAll = true;
  const difficulty = (params.get("difficulty") ?? "").toLowerCase();
  if (BOT_DIFFICULTIES.has(difficulty)) opts.settings = { ...opts.settings, botDifficulty: difficulty };
  const solid = params.get("solid");
  if (solid !== null) opts.settings = { ...opts.settings, solidSoldiers: solid !== "0" && solid !== "off" && solid !== "false" };
  const noReload = params.get("noreload");
  if (noReload !== null) opts.settings = { ...opts.settings, noReloads: noReload !== "0" && noReload !== "off" && noReload !== "false" };
  const mode = params.get("mode");
  if (mode && modes()[mode]) opts.mode = mode;
  // First-party pure-scripted game package (`?game=tdm|dm|elimination|sandbox|ctf`): runs on the blank
  // `"scripted"` runtime using the exact same SDK & manifest contract as any community custom game.
  const gameId = params.get("game");
  const firstParty = gameId ? firstPartyGame(gameId) : undefined;
  if (firstParty) {
    const mf = firstParty.manifest;
    opts.mode = SCRIPTED_MODE;
    if (!opts.map && mf.map) opts.map = mapById(mf.map);
    if (!opts.teams && mf.teams && mf.teams.length > 0) opts.teams = [...mf.teams];
    if (mf.relations === "ffa") opts.freeForAll = true;
    if (!opts.bots && mf.bots && mf.bots.length > 0) opts.bots = capRoster([...mf.bots]);
    if (mf.modeOptions && Object.keys(mf.modeOptions).length > 0) opts.modeOptions = { ...mf.modeOptions };
    if (mf.rules && Object.keys(mf.rules).length > 0) opts.packageRules = { ...mf.rules };
  }
  // (A limit that is none — `?minutes=none`, `?limit=off` — is its 0: sim/match-rules `NONE_WORDS`.)
  const limit = isNoneWord(params.get("limit") ?? "") ? 0 : count(params, "limit");
  const minutes = isNoneWord(params.get("minutes") ?? "") ? 0 : count(params, "minutes");
  if (limit !== null || minutes !== null) opts.modeOptions = { ...opts.modeOptions, ...(limit !== null ? { scoreLimit: Math.round(limit) } : {}), ...(minutes !== null ? { timeLimit: minutes * 60 } : {}) };
  // A heist's layout (`?shuffle=0`: the level as drawn; any other number, the run it keys — sim/heist/shuffle.ts).
  const shuffle = count(params, "shuffle");
  if (shuffle !== null) opts.modeOptions = { ...opts.modeOptions, shuffle: Math.round(shuffle) };
  const hour = count(params, "time");
  if (hour !== null && hour <= 24) opts.settings = { ...opts.settings, timeOfDay: hour };
  const weather = (params.get("weather") ?? "").toLowerCase() as WeatherKind;
  // A preset brings its own wind, as picking it in the sandbox panel does.
  if (WEATHER_KINDS.includes(weather)) opts.settings = { ...opts.settings, weather, windStrength: PRESET_WIND[weather] };
  // The match rules (`?rules=friendly-fire:1,regen:1`: each rule's flag, as the server's), as the menu's setup gives them.
  const rules = params.get("rules");
  if (rules) {
    const plan = rulesPlan(readRulesText(rules));
    if (Object.keys(plan.settings).length > 0) opts.settings = { ...opts.settings, ...plan.settings };
    if (Object.keys(plan.rules).length > 0) opts.rules = { ...opts.rules, ...plan.rules };
  }
  // The scripts it hosts (client/addons.ts): addons' names, each of an addon's shape (plus any `?game=` bundle).
  const scripts = (params.get("scripts") ?? "").split(",").filter(isAddonName);
  const allScripts = firstParty ? [`${FIRST_PARTY_PREFIX}${firstParty.id}`, ...scripts] : scripts;
  if (allScripts.length > 0) opts.scripts = [...new Set(allScripts)];
  if (params.get("record") === "1") opts.record = true;
  if (params.get("local") === "1") opts.local = true;
  if (params.get("filtered") === "1") opts.filtered = true;
  const wire = params.get("wire");
  if (wire === "json" || wire === "clone" || wire === "wire") opts.wire = wire;
  // A link that takes time (client/net/lag.ts): `ping` names it; its jitter and losses come with it.
  const ping = count(params, "ping");
  if (ping !== null) {
    const jitter = count(params, "jitter");
    const loss = count(params, "loss");
    opts.net = { ping, ...(jitter !== null ? { jitter } : {}), ...(loss !== null ? { loss: Math.min(100, loss) / 100 } : {}), ...(params.get("lanes") === "datagram" ? { lanes: "datagram" } : {}) };
  }
  const graph = params.get("netgraph");
  if (graph !== null) opts.netGraph = graph !== "0" && graph !== "off" && graph !== "false";
  // A server elsewhere (client/join/): the page opens straight into its match.
  const join = params.get("join");
  if (join) {
    const name = params.get("name");
    const token = params.get("admin");
    const asked = params.get("side");
    const side = asked === "auto" ? "auto" : asked !== null && /^\d{1,2}$/.test(asked) ? Number(asked) : undefined;
    // (With `ping`: the link to that server is made to take that long on this page's end — net/conditioned.ts.)
    opts.join = { address: join, ...(name ? { name } : {}), ...(token ? { token } : {}), ...(side !== undefined ? { side } : {}), ...(opts.net ? { net: opts.net } : {}) };
  }
  return opts;
}
