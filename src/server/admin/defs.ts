/**
 * A server's commands and variables (docs/plan M9; CS2 the yardstick): one
 * registry that every console of a server reads — its own terminal
 * (server/main.ts), its operator's in the app (the page forwards a line that
 * names one: client/console), and `rcon` (whoever knows the admin token).
 * Each is a definition: its name in the app's style (with dots: `sv.cheats`,
 * `mp.friendly_fire`, `bot.add`), the CS2 spellings it also answers to
 * (`sv_cheats`, `mp_friendlyfire`, `bot_add`; and any name with its first
 * `_` for a dot), one line of help, its arguments, and who may run it.
 *
 * What a command does, and what a variable reads and sets, is the server's
 * code (server/admin/: a behaviour by the definition's id) — none of it is
 * here, so the page reads this list for its help and its completion and
 * runs nothing of it. The server judges every line itself.
 *
 * - **Commands**: the console's own (`help`, `find`, `cvarlist`, `echo`,
 *   `exec`), the server's (`status`, `say`, `changelevel`, `quit`), its
 *   players' (`kick`, `ban`, `unban`, `banlist`), the match's
 *   (`mp.restartgame`, `mp.pause_match`, `mp.unpause_match`) and its bots'
 *   (`bot.add`, `bot.kick`).
 * - **Variables**: the server's own (`sv.*`, some set only at its start), its
 *   bots' (`bot.quota`, `bot.difficulty`), and a match rule each (`mp.*`:
 *   sim/match-rules/ — the registry the menus, the server's flags and the
 *   page's console read).
 *
 * Who may: `anyone` is `help` and `status`; everything else is the
 * operator's (its terminal, whoever joined with the admin token, `rcon`).
 *
 * Pure: plain data, and the lookups.
 */
import { MATCH_RULES, takesOf, variableOf, type MatchRuleDef } from "../../sim/match-rules";
import { Registry, TEST_PREFIX } from "../../sim/registry";

/** Who may run it: anyone on the server, or only its operator. */
export type AdminMay = "anyone" | "operator";

/** Where `help` lists a command, in this order. */
export const ADMIN_GROUPS = [
  { id: "console", title: "Console" },
  { id: "server", title: "Server" },
  { id: "players", title: "Players" },
  { id: "match", title: "Match" },
  { id: "bots", title: "Bots" },
  // appended (M10 SC3: the server's scripts — server/admin/runs-scripts.ts)
  { id: "scripts", title: "Scripts" },
] as const;
export type AdminGroup = (typeof ADMIN_GROUPS)[number]["id"];

/** What an argument is: anything; a number; a player (a name, or `#` and its number in `status`); a map; a mode; a side (a team's name or number); an address; a command's or a variable's name. */
export type AdminArgType = "text" | "number" | "who" | "map" | "mode" | "side" | "address" | "name";

export interface AdminArg {
  readonly name: string;
  readonly type: AdminArgType;
  readonly optional?: boolean;
  /** It takes every word that is left (a reason, a sentence): the last argument only. */
  readonly rest?: boolean;
  readonly min?: number;
  readonly max?: number;
}

export interface AdminCommandDef {
  /** Its name, as it is typed: lower case. */
  readonly id: string;
  readonly group: AdminGroup;
  readonly may: AdminMay;
  readonly args: readonly AdminArg[];
  readonly help: string;
  /** The other names it answers to (CS2's spellings). */
  readonly aliases?: readonly string[];
}

/** A name a variable also answers to: a CS2 spelling — in its own unit where it has one (`factor`: the variable's value is what is written × this; mp_roundtime is in minutes). */
export interface AdminAlias {
  readonly name: string;
  readonly factor?: number;
}

export interface AdminVarDef {
  readonly id: string;
  /** Its family: the server's own, its bots', or a match rule's. */
  readonly group: "sv" | "bot" | "mp" | "rules";
  readonly help: string;
  /** What it takes, in words ("on or off", "a name"). */
  readonly takes: string;
  readonly aliases?: readonly AdminAlias[];
  /** Set only as the server starts (its flag, its configuration file): refused while it runs. */
  readonly startup?: boolean;
  /** Its value is never printed nor logged (a token, a password: whether it is set, and nothing more). */
  readonly secret?: boolean;
  /** The match rule it is (sim/match-rules/: an `mp.*`). */
  readonly rule?: string;
  // appended (the sandbox's switches on a server: `rules.god`, `bots.think` … — server/admin/variables.ts)
  /** The field of the match's rules it switches, one no match rule stands for: one of the sandbox's tools (where the mode has them). */
  readonly field?: string;
}

const cmd = (def: AdminCommandDef): AdminCommandDef => def;
const ANYONE = "anyone" as const;
const OPERATOR = "operator" as const;

export const ADMIN_COMMANDS = new Registry<AdminCommandDef>("server command").add(
  // ---- the console's own
  cmd({ id: "help", group: "console", may: ANYONE, args: [{ name: "name", type: "name", optional: true }], help: "Every command you may run here — or what one command or variable does." }),
  cmd({ id: "find", group: "console", may: OPERATOR, args: [{ name: "word", type: "text", rest: true }], help: "The commands and variables that mention a word." }),
  cmd({ id: "cvarlist", group: "console", may: OPERATOR, args: [{ name: "start", type: "text", optional: true }], help: "Every variable with its value (those whose name starts so)." }),
  cmd({ id: "echo", group: "console", may: OPERATOR, args: [{ name: "text", type: "text", rest: true, optional: true }], help: "Print a line (a file of commands speaks with it)." }),
  cmd({ id: "exec", group: "console", may: OPERATOR, args: [{ name: "file", type: "text" }], help: "Run a file of commands beside the server, a line each (server.cfg runs as it starts)." }),
  // ---- the server
  cmd({ id: "status", group: "server", may: ANYONE, args: [], help: "The server, its match and who plays: id, name, side, ping, loss (and, for its operator, their addresses)." }),
  cmd({ id: "say", group: "server", may: OPERATOR, args: [{ name: "text", type: "text", rest: true }], help: "The server speaks to everyone: a line of their chat, as Console." }),
  cmd({ id: "changelevel", group: "server", may: OPERATOR, args: [{ name: "map", type: "map" }, { name: "mode", type: "mode", optional: true }], help: "A new match on that map (and mode); everyone joins it again, on the side they had.", aliases: ["map"] }),
  cmd({ id: "quit", group: "server", may: OPERATOR, args: [], help: "Stop the server: everyone is told, as when its host leaves.", aliases: ["exit"] }),
  // ---- the players
  cmd({ id: "kick", group: "players", may: OPERATOR, args: [{ name: "player", type: "who" }, { name: "reason", type: "text", rest: true, optional: true }], help: "Put a player out (by name, or # and its number in status)." }),
  cmd({ id: "ban", group: "players", may: OPERATOR, args: [{ name: "player", type: "who" }, { name: "reason", type: "text", rest: true, optional: true }], help: "Put a player out and ban its address (persisted to sv.ban_file when enabled).", aliases: ["banip", "addip"] }),
  cmd({ id: "unban", group: "players", may: OPERATOR, args: [{ name: "address", type: "address" }], help: "Let a banned address in again (the address, or # and its number in banlist).", aliases: ["removeip"] }),
  cmd({ id: "banlist", group: "players", may: OPERATOR, args: [], help: "The banned addresses.", aliases: ["listip"] }),
  // ---- the match
  cmd({ id: "mp.restartgame", group: "match", may: OPERATOR, args: [{ name: "seconds", type: "number", optional: true, min: 0, max: 60 }], help: "Restart the match with every rule as it stands, after the seconds (1 unless said), told to everyone.", aliases: ["mp_restartgame"] }),
  cmd({ id: "mp.pause_match", group: "match", may: OPERATOR, args: [], help: "Pause the match — in Strike at its next freeze, as CS2 does.", aliases: ["mp_pause_match"] }),
  cmd({ id: "mp.unpause_match", group: "match", may: OPERATOR, args: [], help: "The match goes on (a pause asked for that has not begun is called off).", aliases: ["mp_unpause_match"] }),
  // ---- the bots
  cmd({ id: "bot.add", group: "bots", may: OPERATOR, args: [{ name: "side", type: "side", optional: true }], help: "One more bot, on that side (the smaller one unless said): a seat more.", aliases: ["bot_add"] }),
  cmd({ id: "bot.kick", group: "bots", may: OPERATOR, args: [{ name: "bot", type: "who", optional: true, rest: true }], help: "Take a bot out by its name, or all of them (the newest unless said): a seat fewer.", aliases: ["bot_kick", "bot_remove", "bot.remove"] }),
  // ---- the replays (docs/plan D23: server/replays.ts)
  cmd({ id: "replays", group: "server", may: ANYONE, args: [], help: "The replays this server keeps, newest first: what was played, how long, how it ended — those you played in, unless sv.replays_public." }),
  cmd({ id: "replay.get", group: "server", may: ANYONE, args: [{ name: "replay", type: "text", optional: true }], help: "Fetch a replay into your Replays: the match being played (none named), or one of the list by its number or its name — one you played in, unless sv.replays_public.", aliases: ["replay_get"] }),
);

// appended (M10 SC3: the server's scripts — server/scripts.ts, src/script/host/; a script's own commands and rules are
// its own, found where no built-in one is: server/admin/runs-scripts.ts)
ADMIN_COMMANDS.add(
  cmd({ id: "scripts", group: "scripts", may: OPERATOR, args: [], help: "The scripts this server runs: whether each runs (or why it stopped), its failures, its commands and its rules." }),
  cmd({ id: "script.load", group: "scripts", may: OPERATOR, args: [{ name: "file", type: "text" }], help: "Load a script (a .ts or .js file, or folder package; a bare name is looked for in addons/ first) into the match that runs, and every match after.", aliases: ["script_load", "sm_load"] }),
  cmd({ id: "script.reload", group: "scripts", may: OPERATOR, args: [{ name: "script", type: "text" }], help: "Reload a script from disk (by id, file, or folder package name) live into the match that runs, and every match after.", aliases: ["script_reload", "sm_reload"] }),
  cmd({ id: "script.unload", group: "scripts", may: OPERATOR, args: [{ name: "script", type: "text" }], help: "Take a script off the match that runs, and out of the matches after.", aliases: ["script_unload", "sm_unload"] }),
);

const sv = (def: Omit<AdminVarDef, "group">): AdminVarDef => ({ group: "sv", ...def });
const startup = (id: string, help: string, takes: string): AdminVarDef => sv({ id, help, takes, startup: true });

export const ADMIN_VARIABLES = new Registry<AdminVarDef>("server variable").add(
  sv({ id: "sv.name", help: "The server's name, shown to whoever joins.", takes: "a name, 64 characters at most", aliases: [{ name: "hostname" }] }),
  sv({ id: "sv.password", help: "Whoever joins from now on must give it (empty: nobody need).", takes: "a word (\"\": none)", aliases: [{ name: "sv_password" }], secret: true }),
  sv({ id: "sv.max_players", help: "The most people the server lets in (those in now stay).", takes: "1 to 64", aliases: [{ name: "maxplayers" }, { name: "sv_maxplayers" }] }),
  sv({ id: "sv.cheats", help: "The sandbox's tools are everyone's, where the mode has them (competitive Strike has none).", takes: "on or off", aliases: [{ name: "sv_cheats" }] }),
  sv({ id: "sv.pause_empty", help: "With nobody playing the match waits (off: it plays on, the bots among themselves).", takes: "on or off", aliases: [{ name: "sv_hibernate_when_empty" }] }),
  sv({ id: "sv.restart_after", help: "Seconds a match that ends and stands (a heist) waits before it starts over.", takes: "seconds" }),
  sv({ id: "sv.reconnect_time", help: "Seconds a player whose connection dropped keeps its place — its body, its money, its side — to come back to (0: a drop is a leave).", takes: "seconds, 0 to 3600", aliases: [{ name: "sv_reconnect_time" }] }),
  { ...startup("sv.admin_token", "The word that makes a client the server's operator (and rcon's password). Set only at its start: --admin-token or SCRIM_ADMIN_TOKEN.", "set at the start only"), secret: true },
  startup("sv.port", "The port it listens on (--port).", "set at the start only"),
  startup("sv.udp", "The port of its datagram lane (--udp).", "set at the start only"),
  startup("sv.host", "The address it listens on (--host).", "set at the start only"),
  startup("sv.origins", "The pages a browser may join from (--origin).", "set at the start only"),
  startup("sv.compress", "What is sent is deflated (--compress).", "set at the start only"),
  startup("sv.exact", "Every field is sent to the bit (--exact).", "set at the start only"),
  startup("sv.log_every", "Seconds between two lines of the log on its ticks and its traffic (--log-every).", "set at the start only"),
  { ...startup("sv.ban_file", 'File where persistent bans are stored (--bans; "off" keeps bans in memory only).', "set at the start only"), aliases: [{ name: "sv_ban_file" }] },
  sv({ id: "sv.replays_keep", help: "How many replays of its matches the server keeps in its folder, the newest (0: none are written).", takes: "0 to 1000" }),
  sv({ id: "sv.replays_public", help: "Anyone may fetch any of the server's replays (off: a player, only those it played in).", takes: "on or off" }),
  sv({ id: "sv.map_vote", help: "Open a 15-second end-of-match map & mode vote when a match ends.", takes: "on or off", aliases: [{ name: "sv_map_vote" }] }),
  sv({ id: "sv.pure", help: "Require joining clients to have a verified Scrim desktop install (off: allow browser & unverified clients).", takes: "on or off", aliases: [{ name: "sv_pure" }] }),
  sv({ id: "sv.pure_hash", help: "Optional 64-character SHA-256 bundle hash required when sv.pure is on (empty: any verified official install).", takes: "64-hex SHA-256 or \"\"", aliases: [{ name: "sv_pure_hash" }] }),
  { id: "bot.quota", group: "bot", help: "How many soldiers the match keeps, people and bots, shared among the sides: bots come and go to make it so.", takes: "0 to 64", aliases: [{ name: "bot_quota" }] },
  { id: "bot.difficulty", group: "bot", help: "How well the bots fight (CS2's 0 to 3 too).", takes: "easy, normal, hard or expert (0 to 3)", aliases: [{ name: "bot_difficulty" }, { name: "bots.difficulty" }] },
);

// appended (the sandbox's switches on a server: what the page's console names `rules.god`, `bots.think` … —
// client/config/defs-sandbox.ts — is the server's too, for its operator and rcon; set as the sandbox panel sets it)
const sandbox = (id: string, field: string, help: string): AdminVarDef => ({ id, group: "rules", help, takes: "on or off", field });
ADMIN_VARIABLES.add(
  sandbox("rules.god", "godMode", "God mode for every person in the match (bots are hurt as ever); `god` is one player's own."),
  sandbox("rules.no_reloads", "noReloads", "Magazines never run dry."),
  sandbox("rules.solid_soldiers", "solidSoldiers", "Off: soldiers pass through each other."),
  sandbox("rules.build_caps", "buildCaps", "Off: build as many of each as you like."),
  sandbox("bots.think", "botsAi", "Off: the bots stand still."),
  sandbox("bots.fire", "botsFire", "Off: the bots aim, never shoot."),
);

/**
 * The CS2 spellings of the match rules (CS2D's where CS2 has none), by rule id: what a CS player types. A rule in
 * another unit says so (`factor`).
 */
export const RULE_ALIASES: Readonly<Record<string, readonly AdminAlias[]>> = {
  friendlyFire: [{ name: "mp_friendlyfire" }, { name: "rules.friendly_fire" }],
  friendlyFireScale: [{ name: "ff_damage_reduction_bullets" }],
  offscreenDamage: [{ name: "mp_offscreendamage" }],
  infiniteAmmo: [{ name: "sv_infinite_ammo" }, { name: "rules.infinite_ammo" }],
  spawnProtection: [{ name: "mp_respawn_immunitytime" }],
  armour: [{ name: "mp_free_armor" }, { name: "rules.armour" }],
  scoreLimit: [{ name: "mp_fraglimit" }],
  timeLimit: [{ name: "mp_timelimit" }],
  roundsToWin: [{ name: "mp_winlimit" }],
  freezeTime: [{ name: "mp_freezetime" }],
  roundTime: [{ name: "mp_roundtime", factor: 60 }],
  buyTime: [{ name: "mp_buytime" }],
  startMoney: [{ name: "mp_startmoney" }],
  maxMoney: [{ name: "mp_maxmoney" }],
  fogOfWar: [{ name: "sv_fow" }],
  sharedVision: [{ name: "sv_shared_vision" }],
};

/** Match rule `def` as a variable of the server's (`mp.friendly_fire`): the CS2 names it answers to — this table's, and its own (`mp_forcecamera` is `mp.spectate`). */
export function ruleVariable(def: MatchRuleDef): AdminVarDef {
  const aliases = [...(RULE_ALIASES[def.id] ?? []), ...(def.alias && !RULE_ALIASES[def.id]?.some((a) => a.name === def.alias) ? [{ name: def.alias.toLowerCase() }] : [])];
  return { id: variableOf(def), group: "mp", help: def.help, takes: takesOf(def), rule: def.id, ...(aliases.length > 0 ? { aliases } : {}) };
}

/** Every variable: the server's, its bots', then a match rule each (a test's rules too: the registry as it stands). */
export function adminVariables(): AdminVarDef[] {
  return [...ADMIN_VARIABLES.all, ...MATCH_RULES.all.map(ruleVariable)];
}

/** What a name names (`lookup`): a command, or a variable — and the alias it was named by, when one was. */
export type AdminNamed = { readonly command: AdminCommandDef; readonly variable?: undefined; readonly alias?: undefined } | { readonly variable: AdminVarDef; readonly alias?: AdminAlias; readonly command?: undefined };

/** The command or variable called exactly `name` (its id, or an alias), or null. */
function exactly(name: string): AdminNamed | null {
  const command = ADMIN_COMMANDS.find(name) ?? ADMIN_COMMANDS.all.find((d) => d.aliases?.includes(name));
  if (command) return { command };
  const variable = ADMIN_VARIABLES.find(name);
  if (variable) return { variable };
  const rule = MATCH_RULES.all.find((d) => variableOf(d) === name);
  if (rule) return { variable: ruleVariable(rule) };
  for (const v of ADMIN_VARIABLES.all) {
    const alias = v.aliases?.find((a) => a.name === name);
    if (alias) return { variable: v, alias };
  }
  for (const def of MATCH_RULES.all) {
    const variable = ruleVariable(def);
    const alias = variable.aliases?.find((a) => a.name === name);
    if (alias) return { variable, alias };
  }
  return null;
}

/**
 * What `name` names among the server's commands and variables (case aside): its id, a CS2 spelling, or the id with its
 * first `_` for a dot (`mp_round_time`, `sv_name`, `bot_quota`). Null: nothing.
 */
export function lookup(name: string): AdminNamed | null {
  const n = name.trim().toLowerCase();
  if (n === "") return null;
  return exactly(n) ?? (n.includes("_") ? exactly(n.replace("_", ".")) : null);
}

/** Is `def` shipped (not a test's)? */
export const shippedAdmin = (def: { readonly id: string; readonly rule?: string }): boolean => !def.id.startsWith(TEST_PREFIX) && !(def.rule ?? "").startsWith(TEST_PREFIX);

/** How a command is used, as `help` prints it: "kick <player> [reason…]". */
export function adminUsage(def: AdminCommandDef): string {
  const args = def.args.map((a) => {
    const name = a.rest ? `${a.name}…` : a.name;
    return a.optional ? `[${name}]` : `<${name}>`;
  });
  return [def.id, ...args].join(" ");
}

/** Every name a definition answers to: its id, then its aliases. */
export const namesOf = (def: AdminCommandDef | AdminVarDef): string[] => [def.id, ...(def.aliases ?? []).map((a) => (typeof a === "string" ? a : a.name))];
