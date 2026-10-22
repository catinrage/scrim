/** Replay boundary. Only the server supplies a SQL executor; playback ignores even an offered executor.
 * The external transcript lives in ScriptRef.input alongside saved values, never in replicated state.
 * The cursor lives in server script data so snapshot/seek resumes at the right operation.
 */
import type { HostedScript } from "./script";
export interface SqlExecutor { execute(id: string, request: string): string; }
export interface SqlJournal { entries: { tick: number; request: string; reply: string }[]; }
export const SQL_INPUT_LIMIT = 900_000;
export const SQL_REPLY_LIMIT = 65_536;
export function sqlNative(hs: HostedScript, executor: SqlExecutor | undefined, playback: boolean): (request: import("../engine/quickjs").GuestValue) => string {
  return (request) => {
    hs.must("database");
    if (typeof request !== "string" || request.length > 32_768) throw new Error("database request exceeds 32768 characters");
    let journal = hs.input.database;
    if (!journal) {
      if (playback) throw new Error("database transcript is missing");
      journal = { entries: [] };
      Object.assign(hs.input, { database: journal });
    }
    const cursor = Number(hs.api.env.get("$sqlCursor") ?? 0);
    const used = journal.entries.slice(0, cursor);
    const tick = hs.api.sim.state.tick;
    // Derive the budget from recorded inputs: local counters lose prior calls when seeking to a snapshot.
    let calls = 0;
    for (let i = used.length - 1; i >= 0 && used[i]!.tick === tick; i--) calls++;
    const consumed = JSON.stringify({ entries: used }).length;
    if (calls >= 4 || consumed + request.length * 6 + SQL_REPLY_LIMIT * 6 + 100 > SQL_INPUT_LIMIT) {
      throw new Error("database call or replay input limit reached");
    }
    let reply: string;
    if (playback) {
      const entry = journal.entries[cursor];
      if (!entry || entry.tick !== tick || entry.request !== request) throw new Error("database replay input is missing or differs");
      reply = entry.reply;
    } else {
      if (cursor !== journal.entries.length) throw new Error("database cursor differs from live input");
      if (!executor) reply = JSON.stringify({ error: "SQLite is unavailable in browser single-player; host or join a Bun server" });
      else {
        try { reply = hs.engine.external(() => executor.execute(hs.id, request)); }
        catch { reply = JSON.stringify({ error: "database host failed" }); }
      }
      if (reply.length > SQL_REPLY_LIMIT) throw new Error("database executor exceeded its reply limit");
      journal.entries.push({ tick, request, reply });
    }
    hs.api.env.set("$sqlCursor", cursor + 1);
    return reply;
  };
}
