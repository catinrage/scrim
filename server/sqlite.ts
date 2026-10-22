/** Server-only persistent databases, one validated script/game identity per file.
 * Subprocesses have a deadline; a killed batch rolls back via SQLite's rollback journal.
 */
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { SCRIPT_ID } from "../src/script/host/host";
import type { SqlExecutor } from "../src/script/host/database";
import { statementsOf } from "./sqlite-policy";
export function sqliteDatabases(directory: string): SqlExecutor {
  const dir = resolve(directory);
  return {
    execute(id, request) {
      try {
        if (!SCRIPT_ID.test(id) || id === "." || id === "..") throw new Error("invalid game id");
        statementsOf(request); // Reject before spawning or touching disk.
        mkdirSync(dir, { recursive: true });
        if (realpathSync(dir) !== dir) throw new Error("database directory must not be a symlink");
        const file = join(dir, `${id}.sqlite`);
        for (const suffix of ["", "-journal", "-wal", "-shm"]) {
          try { const st = lstatSync(file + suffix); if (!st.isFile() || st.nlink !== 1) throw new Error("database path is not an isolated regular file"); }
          catch (e) { if ((e as { code?: string }).code !== "ENOENT") throw e; }
        }
        const bun = /^bun(?:\.exe)?$/.test(basename(process.execPath));
        const cmd = bun ? [process.execPath, join(import.meta.dir, "sqlite-worker.ts")] : [process.execPath, "--script-sqlite-worker"];
        const result = Bun.spawnSync(cmd, { stdin: Buffer.from(JSON.stringify({ file, request })), stdout: "pipe", stderr: "pipe", timeout: 1000, maxBuffer: 512_000 });
        if (result.exitCode !== 0 || result.signalCode) return JSON.stringify({ error: `SQL worker exceeded its deadline or failed (${result.exitCode}, ${result.signalCode ?? "no signal"}); batch outcome may be unknown` });
        const reply = result.stdout.toString();
        JSON.parse(reply);
        return reply;
      } catch { return JSON.stringify({ error: "SQL request rejected or database unavailable" }); }
    },
  };
}
