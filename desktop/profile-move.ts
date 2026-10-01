/**
 * The profile folder follows the app to a new name (desktop/main.ts, on the first start after a rename). Electron
 * keeps the profile — the game's settings (localStorage), the window's place, the log, Chromium's GPU shader caches
 * that make later launches fast — in a folder named after the app: under a new name the app would start empty.
 *
 * moveProfile(from, to): when `to` does not exist and `from` does, `from` becomes `to`:
 *
 *  - by a rename (one step: there is never half a profile);
 *  - if that is refused (something holds a file of it open), by a copy made beside `to`, put in place by a rename
 *    once it is whole, the original then removed;
 *  - if that fails too, nothing is left half done and the app runs on `from` this time: the settings stay in use,
 *    and the next start tries again.
 *
 * It must run before anything creates or opens `to`. The file system is passed in (tests pass their own).
 */
import { cpSync, existsSync, renameSync, rmSync } from "node:fs";

/** The file-system operations the move uses. Each throws when it fails. */
export interface ProfileFs {
  exists(path: string): boolean;
  rename(from: string, to: string): void;
  /** Copy a folder and everything in it. */
  copy(from: string, to: string): void;
  /** Remove a folder and everything in it; no error when it is not there. */
  remove(path: string): void;
}

export const NODE_FS: ProfileFs = {
  exists: existsSync,
  rename: renameSync,
  copy: (from, to) => cpSync(from, to, { recursive: true }),
  remove: (path) => rmSync(path, { recursive: true, force: true }),
};

/** The copy while it is made: `to` plus this, beside it (so putting it in place is a rename on one disk). */
export const PARTIAL_SUFFIX = ".moving";

export interface ProfileMove {
  /**
   * "kept": `to` exists and is the profile, whatever `from` holds; "new": neither exists (a first start);
   * "renamed" / "copied": `from` is now `to`; "failed": it could not be moved.
   */
  readonly outcome: "kept" | "new" | "renamed" | "copied" | "failed";
  /** The folder the app uses as its profile: `to`, or `from` after a move that failed. */
  readonly dir: string;
  /** What happened, for the log ("" when nothing did). */
  readonly note: string;
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function moveProfile(from: string, to: string, fs: ProfileFs): ProfileMove {
  if (fs.exists(to)) return { outcome: "kept", dir: to, note: "" };
  if (!fs.exists(from)) return { outcome: "new", dir: to, note: "" };
  let renameError: string;
  try {
    fs.rename(from, to);
    return { outcome: "renamed", dir: to, note: `profile moved: ${from} is now ${to}` };
  } catch (err) {
    renameError = reason(err);
  }
  const partial = `${to}${PARTIAL_SUFFIX}`;
  try {
    // What a copy that was interrupted left there.
    fs.remove(partial);
    fs.copy(from, partial);
    fs.rename(partial, to);
  } catch (err) {
    try {
      fs.remove(partial);
    } catch {
      // Left for the next start, which clears it before it copies.
    }
    return { outcome: "failed", dir: from, note: `profile not moved to ${to}: ${from} stays in use (rename: ${renameError}; copy: ${reason(err)})` };
  }
  let leftover = "";
  try {
    fs.remove(from);
  } catch (err) {
    leftover = `; the original could not be removed (${reason(err)})`;
  }
  return { outcome: "copied", dir: to, note: `profile copied: ${from} is now ${to} (rename: ${renameError})${leftover}` };
}
