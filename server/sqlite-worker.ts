/** One atomic batch in an isolated, killable Bun process. No script-supplied paths cross this boundary. */
import { Database } from "bun:sqlite";
import { statementsOf } from "./sqlite-policy";
import { SQL_REPLY_LIMIT } from "../src/script/host/database";
import type { SqlResult, SqlValue } from "../src/script/guest/database";

export function executeSqlite(file: string, request: string): string {
  const statements = statementsOf(request);
  const db = new Database(file, { create: true, strict: true });
  try {
    // Keep the on-disk DELETE rollback journal for atomic SIGKILL/crash recovery, without per-commit fsync stalls.
    db.exec("PRAGMA hard_heap_limit=16777216; PRAGMA temp_store=MEMORY; PRAGMA synchronous=OFF; PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=50; PRAGMA max_page_count=16384; PRAGMA cache_size=-1024");
    return db.transaction(() => {
      const results: SqlResult[] = [];
      for (const { sql, params } of statements) {
        const statement = db.prepare(sql);
        try {
          const named = Object.fromEntries(Object.entries(params ?? {}).map(([key, value]) => [key.replace(/^[:@$]/, ""), value]));
          if (!Array.isArray(params) && Object.keys(named).length !== Object.keys(params ?? {}).length) throw new Error("duplicate SQL parameter names");
          const bindings = Array.isArray(params) ? params : [named];
          const rows: Record<string, SqlValue>[] = [];
          // iterate also executes INSERT/UPDATE/DDL with no RETURNING, without executing a second time.
          for (const row of statement.iterate(...bindings)) {
            if (rows.length >= 256) throw new Error("SQL result exceeds 256 rows");
            for (const value of Object.values(row as object)) {
              if (!(value === null || typeof value === "string" || (typeof value === "number" && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))))) throw new Error("SQL result must contain strings, safe numbers or null (use hex() for blobs)");
            }
            rows.push(row as Record<string, SqlValue>);
            if (JSON.stringify(rows).length > 48_000) throw new Error("SQL result too large");
          }
          const meta = db.query("SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowid").get() as { changes: number; lastInsertRowid: number };
          if (!Number.isSafeInteger(meta.changes) || !Number.isSafeInteger(meta.lastInsertRowid)) throw new Error("SQL metadata exceeds safe integer range");
          results.push({ rows, ...meta });
        } finally { statement.finalize(); }
      }
      const reply = JSON.stringify({ results });
      if (reply.length > SQL_REPLY_LIMIT) throw new Error("SQL batch result too large");
      return reply;
    })();
  } finally { db.close(); }
}

function runSafely(raw: string): string {
  try {
    const input = JSON.parse(raw) as { file: string; request: string };
    return executeSqlite(input.file, input.request);
  } catch (e) {
    // Host paths and OS messages never reach the script.
    const error = e instanceof Error ? e.message.replace(/(?:[A-Za-z]:)?[\\/]\S+/g, "[path]").slice(0, 250) : "SQL failed";
    return JSON.stringify({ error });
  }
}

export async function sqliteWorker(): Promise<never> {
  if (process.argv.includes("--persistent")) {
    // Warm up bun:sqlite native bindings, DDL/DML prepare JIT, and stdin stream during startupMs, before signaling READY.
    try {
      executeSqlite(
        ":memory:",
        JSON.stringify([
          { sql: "CREATE TABLE _w (x INTEGER)" },
          { sql: "INSERT INTO _w VALUES (?)", params: [1] },
          { sql: "SELECT x FROM _w" },
        ]),
      );
    } catch {}
    const decoder = new TextDecoder();
    const stdin = Bun.stdin.stream();
    process.stdout.write("READY\n");
    let buffer = "";
    for await (const chunk of stdin) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl = buffer.indexOf("\n");
      while (nl >= 0) {
        const raw = buffer.slice(0, nl);
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        buffer = buffer.slice(nl + 1);
        if (line !== "") process.stdout.write(`${runSafely(line)}\n`);
        nl = buffer.indexOf("\n");
      }
    }
    process.exit(0);
  }
  await Bun.write(Bun.stdout, runSafely(await Bun.stdin.text()));
  process.exit(0);
}
if (import.meta.main) await sqliteWorker();
