/**
 * The console's commands, registered (client/console/defs.ts): one fixed
 * order whatever imports it first — the console's own, the keys, the
 * session's, the sandbox's tools, the debug views, the network's — and the
 * behaviours several of them share — the demo's without those it leaves out
 * (`inBuild`). Everything that runs or lists a command
 * imports from here.
 */
import { CHAT_COMMANDS } from "./commands/chat";
import { BOT_COMMANDS } from "./commands/bots";
import { CONSOLE_COMMANDS } from "./commands/console";
import { CONTROL_COMMANDS } from "./commands/controls";
import { DEBUG_COMMANDS } from "./commands/debug";
import { NET_COMMANDS } from "./commands/net";
import { SANDBOX_COMMANDS } from "./commands/sandbox";
import { SESSION_COMMANDS } from "./commands/session";
import { SHARED_RUNS } from "./commands/shared";
import { TEAM_COMMANDS } from "./commands/team";
import { TOGGLE_COMMANDS } from "./commands/toggle";
import { COMMAND_RUNS, inBuild, registerCommands } from "./defs";

Object.assign(COMMAND_RUNS, SHARED_RUNS);
registerCommands(inBuild([...CONSOLE_COMMANDS, ...CONTROL_COMMANDS, ...SESSION_COMMANDS, ...TEAM_COMMANDS, ...CHAT_COMMANDS, ...BOT_COMMANDS, ...SANDBOX_COMMANDS, ...DEBUG_COMMANDS, ...NET_COMMANDS, ...TOGGLE_COMMANDS]));

export * from "./defs";
export { ConsoleCore, type CoreOptions } from "./core";
export { standing, type ConsoleEnv, type ConsoleSession, type ConsoleWorld, type Standing } from "./env";
export { ConsoleHistory, HISTORY_KEY, HISTORY_MAX } from "./history";
export { ConsoleLog, GAME_LOG, LOG_MAX, type LineKind, type LogLine } from "./log";
export { type Candidate } from "./args";
export { ghostOf, putWord, sharedStart, type Completion } from "./complete";
