/**
 * A file of commands beside the server (`exec`, `server.cfg`: server/admin/runs-console.ts): read from the server's
 * own folder and nowhere else — a name with no folder in it, which resolves (links followed) to a file of that folder
 * — and only one of a size a file of commands has.
 */
import { readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** The largest file of commands read (bytes). */
export const COMMAND_FILE_MOST = 64 * 1024;

/** The text of file `name` of folder `dir` (see the header), or null: there is none, or it is not one to read. */
export function readCommandFile(dir: string, name: string): string | null {
  try {
    if (name !== name.trim() || name.includes("/") || name.includes("\\") || name.includes(":")) return null;
    const folder = realpathSync(resolve(dir));
    const path = realpathSync(join(folder, name));
    if (dirname(path) !== folder) return null;
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > COMMAND_FILE_MOST) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
