/**
 * A server's folder of replays on the disk (server/replays.ts `ReplayDisk`), on Bun's own: files read and written by
 * `Bun.file` and `Bun.write`, the folder listed and a file removed by the system's calls. Every call answers — a
 * list, a size, bytes, whether it was done — and none throws: a folder that is not there holds nothing, a file that
 * cannot be read is none. A name that is not a store's (src/replay/header.ts `isTapeName`) is never made a path.
 */
import { closeSync, mkdirSync, openSync, readdirSync, readSync, statSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { isTapeName } from "../src/replay/header";
import type { ReplayDisk } from "./replays";

/** The folder `dir` (relative to the server's own folder: where it was started). */
export function replayDisk(dir: string): ReplayDisk {
  const folder = resolve(dir);
  const path = (name: string): string | null => (isTapeName(name) ? join(folder, name) : null);
  return {
    names() {
      try {
        return readdirSync(folder);
      } catch {
        return [];
      }
    },
    size(name) {
      const at = path(name);
      try {
        const stat = at === null ? null : statSync(at);
        return stat?.isFile() ? stat.size : null;
      } catch {
        return null;
      }
    },
    head(name, most) {
      const at = path(name);
      if (at === null) return null;
      let fd: number | undefined;
      try {
        fd = openSync(at, "r");
        const buffer = new Uint8Array(most);
        return buffer.subarray(0, readSync(fd, buffer, 0, most, 0));
      } catch {
        return null;
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    },
    async read(name) {
      const at = path(name);
      try {
        return at === null ? null : await Bun.file(at).bytes();
      } catch {
        return null;
      }
    },
    async write(name, bytes) {
      const at = path(name);
      if (at === null) return false;
      try {
        mkdirSync(folder, { recursive: true });
        await Bun.write(at, bytes);
        return true;
      } catch {
        return false;
      }
    },
    remove(name) {
      const at = path(name);
      try {
        if (at === null) return false;
        unlinkSync(at);
        return true;
      } catch {
        return false;
      }
    },
  };
}
