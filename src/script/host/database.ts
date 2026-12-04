/** Replay boundary. Only the server supplies a SQL executor; playback ignores even an offered executor.
 * The external transcript lives in ScriptRef.input alongside saved values, never in replicated state.
 * The cursor lives in server script data so snapshot/seek resumes at the right operation.
 */
import type { HostedScript } from "./script";

export interface SqlExecutor {
  execute(id: string, request: string, options?: { readonly timeoutMs?: number }): string;
  close?(): void;
}
export interface SqlJournal { entries: { tick: number; request: string; reply: string }[]; }

export const SQL_INPUT_LIMIT = 900_000;
export const SQL_REPLY_LIMIT = 65_536;
/** Per-query SQL execution timeout (ms). */
export const SQL_TIMEOUT_MS = 100;
/** Total wall-clock SQL wait allowed per script per tick (ms). */
export const SQL_TICK_MS = 150;

export function sqlNative(hs: HostedScript, executor: SqlExecutor | undefined, playback: boolean): (request: import("../engine/quickjs").GuestValue) => string {
  let waitTick = Number.NaN;
  let waitMs = 0;
  return (request) => {
    hs.must("database");
    if (hs.off !== "") throw new Error("script is stopped");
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
    if (tick !== waitTick) {
      waitTick = tick;
      waitMs = 0;
    }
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
        const remaining = SQL_TICK_MS - waitMs;
        if (remaining <= 0) {
          reply = JSON.stringify({ error: "SQL per-tick wait budget exceeded", timedOut: true });
        } else {
          const callTimeout = Math.max(1, Math.min(SQL_TIMEOUT_MS, Math.ceil(remaining)));
          const before = hs.now();
          try {
            reply = hs.engine.external(() => executor.execute(hs.id, request, { timeoutMs: callTimeout }), remaining);
          } catch {
            reply = JSON.stringify({ error: "database host failed" });
          } finally {
            waitMs += Math.max(0, hs.now() - before);
          }
        }
      }
      if (reply.length > SQL_REPLY_LIMIT) throw new Error("database executor exceeded its reply limit");
      journal.entries.push({ tick, request, reply });
    }
    hs.api.env.set("$sqlCursor", cursor + 1);
    let timeoutError: string | null = null;
    try {
      const parsed = JSON.parse(reply) as { error?: unknown; timedOut?: unknown };
      if (parsed && parsed.timedOut === true) timeoutError = typeof parsed.error === "string" ? parsed.error : "SQL timed out";
    } catch { /* reply already validated */ }
    if (timeoutError !== null) {
      hs.noteExternalFailure(timeoutError);
    }
    return reply;
  };
}
