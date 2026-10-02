/**
 * The file system under the app's folder of replays (desktop/replays.ts `ReplayFs`), on Node's own: every call
 * answers — a list, a size, bytes, whether it was done — and none throws: a folder that is not there holds nothing, a
 * file that cannot be read is no file. A new file is written only where none is (`wx`): nothing is ever written over.
 */
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ReplayFs } from "./replays";

export const NODE_REPLAY_FS: ReplayFs = {
  names(dir) {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  },
  size(path) {
    try {
      const stat = statSync(path);
      return stat.isFile() ? stat.size : null;
    } catch {
      return null;
    }
  },
  head(path, most) {
    let fd: number | undefined;
    try {
      fd = openSync(path, "r");
      const buffer = new Uint8Array(most);
      const n = readSync(fd, buffer, 0, most, 0);
      return buffer.subarray(0, n);
    } catch {
      return null;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  },
  read(path) {
    try {
      return new Uint8Array(readFileSync(path));
    } catch {
      return null;
    }
  },
  write(path, bytes) {
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes, { flag: "wx" });
      return true;
    } catch {
      return false;
    }
  },
  remove(path) {
    try {
      unlinkSync(path);
      return true;
    } catch {
      return false;
    }
  },
};
