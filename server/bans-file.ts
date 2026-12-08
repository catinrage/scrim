/**
 * Atomic file persistence for the dedicated/hosted server's ban list (`bans.json`).
 * Loaded once at server startup and atomically rewritten (`<file>.tmp` -> rename) on every `ban` / `unban`.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseBansJson, serializeBansJson, type Ban } from "./admin/bans";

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
        const bans = parseBansJson(readFileSync(filePath, "utf8"));
        if (bans.length > 0) log(`bans: loaded ${bans.length} banned address${bans.length === 1 ? "" : "es"} from ${filePath}`);
        return bans;
      } catch (err) {
        log(`bans: could not read ${filePath} (${err instanceof Error ? err.message : String(err)}); starting empty`);
        return [];
      }
    },
    save(bans: readonly Ban[]): void {
      try {
        mkdirSync(dirname(filePath), { recursive: true });
        const tmp = `${filePath}.tmp`;
        writeFileSync(tmp, serializeBansJson(bans), "utf8");
        renameSync(tmp, filePath);
      } catch (err) {
        log(`bans: could not write ${filePath} (${err instanceof Error ? err.message : String(err)})`);
      }
    },
  };
}
