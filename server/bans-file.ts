/**
 * Atomic file persistence for the dedicated/hosted server's ban list (`bans.json`).
 * Loaded once at server startup and atomically rewritten (`<file>.<pid>.tmp` -> rename) on every `ban` / `unban`.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { BANS_FILE_BYTES_MOST, parseBansJson, serializeBansJson, type Ban } from "./admin/bans";

export interface BansStore {
  load(): readonly Ban[];
  save(bans: readonly Ban[]): void;
}

/** Create a file-backed `BansStore` at `filePath` (logs warnings instead of throwing on disk errors). */
export function fileBansStore(filePath: string, log: (line: string) => void): BansStore {
  return {
    load(): readonly Ban[] {
      if (!existsSync(filePath)) return [];
      try {
        const size = statSync(filePath).size;
        if (size > BANS_FILE_BYTES_MOST) {
          throw new Error(`file size ${size} exceeds limit (${BANS_FILE_BYTES_MOST} bytes)`);
        }
        const bans = parseBansJson(readFileSync(filePath, "utf8"));
        if (bans.length > 0) log(`bans: loaded ${bans.length} banned address${bans.length === 1 ? "" : "es"} from ${filePath}`);
        return bans;
      } catch (err) {
        log(`bans: could not read ${filePath} (${err instanceof Error ? err.message : String(err)}); starting empty`);
        return [];
      }
    },
    save(bans: readonly Ban[]): void {
      const tmp = `${filePath}.${process.pid}.tmp`;
      try {
        mkdirSync(dirname(filePath), { recursive: true });
        writeFileSync(tmp, serializeBansJson(bans), { encoding: "utf8", mode: 0o600 });
        renameSync(tmp, filePath);
      } catch (err) {
        try {
          if (existsSync(tmp)) unlinkSync(tmp);
        } catch {
          // Best-effort cleanup of temp file.
        }
        log(`bans: could not write ${filePath} (${err instanceof Error ? err.message : String(err)})`);
      }
    },
  };
}
