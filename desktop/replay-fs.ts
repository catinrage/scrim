/**
 * The file system under the app's folder of replays (desktop/replays.ts `ReplayFs`), on Node's own: every call
 * answers — a list, a size, bytes, whether it was done — and none throws: a folder that is not there holds nothing, a
 * file that cannot be read is no file. A new file is written only where none is (`wx`): nothing is ever written over.
 */
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { TAPE_FILE_MOST } from "../src/replay/header";
import type { ReplayFs } from "./replays";

const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const READ_FLAGS = constants.O_RDONLY | NOFOLLOW | (constants.O_NONBLOCK ?? 0);
const CHUNK_BYTES = 64 * 1024;

/**
 * Open `path` without following symlinks, verify via `fstatSync(fd)` that it is a regular file within `maxBytes`
 * (unless `truncate` is true for header peeks), and read bounded bytes directly from the opened descriptor.
 */
function readBoundedFile(path: string, maxBytes: number, truncate: boolean): Uint8Array | null {
  if (!Number.isFinite(maxBytes) || maxBytes < 0) return null;
  let fd: number | undefined;
  try {
    if (NOFOLLOW === 0 && lstatSync(path).isSymbolicLink()) return null;
    fd = openSync(path, READ_FLAGS);
    const stat = fstatSync(fd);
    if (!stat.isFile()) return null;
    if (!truncate && stat.size > maxBytes) return null;
    const cap = truncate ? Math.min(stat.size, maxBytes) : maxBytes + 1;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < cap) {
      const want = Math.min(CHUNK_BYTES, cap - total);
      const buf = new Uint8Array(want);
      const n = readSync(fd, buf, 0, want, total);
      if (n <= 0) break;
      total += n;
      if (!truncate && total > maxBytes) return null;
      chunks.push(n === want ? buf : buf.subarray(0, n));
    }
    if (chunks.length === 0) return new Uint8Array(0);
    if (chunks.length === 1) return chunks[0]!;
    const out = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Already closed.
      }
    }
  }
}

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
      const stat = lstatSync(path);
      return stat.isFile() ? stat.size : null;
    } catch {
      return null;
    }
  },
  head(path, most) {
    return readBoundedFile(path, most, true);
  },
  read(path, most = TAPE_FILE_MOST) {
    return readBoundedFile(path, most, false);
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
