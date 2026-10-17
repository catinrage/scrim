/**
 * The server's console, its behaviours registered (src/server/admin/defs.ts: the registry; server/admin/console.ts:
 * how a line is run): whatever runs a line imports from here.
 */
import { ADMIN_RUNS } from "./console";
import { CONSOLE_RUNS } from "./runs-console";
import { MATCH_RUNS } from "./runs-match";
import { REPLAY_RUNS } from "./runs-replays";
import { SERVER_RUNS } from "./runs-server";
import { SCRIPT_RUNS } from "./runs-scripts";

Object.assign(ADMIN_RUNS, CONSOLE_RUNS, SERVER_RUNS, MATCH_RUNS, REPLAY_RUNS, SCRIPT_RUNS);

export { loggable, runLine, OPERATOR_ONLY, type AdminContext, type AdminRun } from "./console";
export { printed, TERMINAL, type AdminHost, type Caller, type PauseWhen, type Printer, type ServerSettings } from "./host";
export { Bans } from "./bans";
export { RconGuard, RCON_LOCK_MS, RCON_TRIES, RCON_WINDOW_MS, type RconVerdict } from "./rcon";
export { commandLines } from "./runs-console";
