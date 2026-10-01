import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ASIDE_SUFFIX, LOCK_FILE, moveProfile, NODE_FS, PARTIAL_SUFFIX, type ProfileFs } from "../desktop/profile-move";

const OLD = "/appdata/Old Name";
const NEW = "/appdata/New Name";
const PARTIAL = `${NEW}${PARTIAL_SUFFIX}`;
const ASIDE = `${OLD}${ASIDE_SUFFIX}`;

/** Folders as a set of paths; every change is recorded, and `refuse` says which one fails. */
function fakeFs(folders: readonly string[], refuse: (call: string) => boolean = () => false) {
  const dirs = new Set(folders);
  const calls: string[] = [];
  const attempt = (call: string, apply: () => void, halfway: () => void = () => {}): void => {
    calls.push(call);
    if (refuse(call)) {
      halfway();
      throw new Error(`refused: ${call}`);
    }
    apply();
  };
  const fs: ProfileFs = {
    exists: (path) => dirs.has(path),
    rename: (from, to) =>
      attempt(`rename ${from} -> ${to}`, () => {
        dirs.delete(from);
        dirs.add(to);
      }),
    // A copy that fails has written part of its target.
    copy: (from, to) => attempt(`copy ${from} -> ${to}`, () => dirs.add(to), () => dirs.add(to)),
    remove: (path) => attempt(`remove ${path}`, () => dirs.delete(path)),
  };
  return { fs, calls, dirs: () => [...dirs].sort() };
}

describe("the profile folder follows the app to its new name (desktop/profile-move.ts)", () => {
  test("the new profile exists: it is the profile, and the old one is left alone", () => {
    const f = fakeFs([OLD, NEW]);
    expect(moveProfile(OLD, NEW, f.fs)).toEqual({ outcome: "kept", dir: NEW, note: "" });
    expect(f.calls).toEqual([]);
    expect(f.dirs()).toEqual([NEW, OLD].sort());
  });

  test("no profile under either name (a first start): nothing to move", () => {
    const f = fakeFs([]);
    expect(moveProfile(OLD, NEW, f.fs)).toEqual({ outcome: "new", dir: NEW, note: "" });
    expect(f.calls).toEqual([]);
  });

  test("the old profile and no new one: the old one becomes the new one, by a rename", () => {
    const f = fakeFs([OLD]);
    const move = moveProfile(OLD, NEW, f.fs);
    expect(move).toMatchObject({ outcome: "renamed", dir: NEW });
    expect(move.note).toContain(OLD);
    expect(move.note).toContain(NEW);
    expect(f.calls).toEqual([`rename ${OLD} -> ${NEW}`]);
    expect(f.dirs()).toEqual([NEW]);
  });

  test("a profile a running app has open (its lock file is in it) is not touched: it stays the profile this time", () => {
    const f = fakeFs([OLD, `${OLD}/${LOCK_FILE}`]);
    const move = moveProfile(OLD, NEW, f.fs);
    expect(move).toMatchObject({ outcome: "busy", dir: OLD });
    expect(move.note).toContain("running app");
    expect(f.calls).toEqual([]);
    // Once that app has closed (the lock file goes with it), the next start moves the profile.
    expect(moveProfile(OLD, NEW, fakeFs([OLD]).fs).outcome).toBe("renamed");
  });

  test("a rename refused: a copy made beside the new name, put in place when whole; the original moved aside, then removed", () => {
    // What an interrupted copy left behind is cleared first.
    const f = fakeFs([OLD, PARTIAL], (call) => call === `rename ${OLD} -> ${NEW}`);
    const move = moveProfile(OLD, NEW, f.fs);
    expect(move).toMatchObject({ outcome: "copied", dir: NEW });
    expect(move.note).toContain("refused: rename");
    expect(f.calls).toEqual([
      `rename ${OLD} -> ${NEW}`,
      `remove ${PARTIAL}`,
      `copy ${OLD} -> ${PARTIAL}`,
      `rename ${PARTIAL} -> ${NEW}`,
      `remove ${ASIDE}`,
      `rename ${OLD} -> ${ASIDE}`,
      `remove ${ASIDE}`,
    ]);
    expect(f.dirs()).toEqual([NEW]);
  });

  test("a copy that fails leaves no half profile: the app runs on the old folder, and the next start tries again", () => {
    const f = fakeFs([OLD], (call) => call.startsWith("rename") || call.startsWith("copy"));
    const move = moveProfile(OLD, NEW, f.fs);
    expect(move).toMatchObject({ outcome: "failed", dir: OLD });
    expect(move.note).toContain("refused: rename");
    expect(move.note).toContain("refused: copy");
    expect(f.dirs()).toEqual([OLD]);
    // Nothing is in the way of the next start: this time the rename works.
    const again = fakeFs(f.dirs());
    expect(moveProfile(OLD, NEW, again.fs).outcome).toBe("renamed");
  });

  test("a whole copy that cannot be put in place is removed too", () => {
    const f = fakeFs([OLD], (call) => call.startsWith("rename"));
    expect(moveProfile(OLD, NEW, f.fs)).toMatchObject({ outcome: "failed", dir: OLD });
    expect(f.dirs()).toEqual([OLD]);
  });

  test("a half copy that cannot be removed does not stop the app: it still runs on the old folder", () => {
    let copying = false;
    const f = fakeFs([OLD], (call) => {
      copying ||= call.startsWith("copy");
      return call.startsWith("rename") || call.startsWith("copy") || (copying && call === `remove ${PARTIAL}`);
    });
    expect(moveProfile(OLD, NEW, f.fs)).toMatchObject({ outcome: "failed", dir: OLD });
    expect(f.dirs()).toEqual([OLD, PARTIAL].sort());
    // The next start clears it before it copies again.
    const again = fakeFs(f.dirs(), (call) => call === `rename ${OLD} -> ${NEW}`);
    expect(moveProfile(OLD, NEW, again.fs).outcome).toBe("copied");
    expect(again.dirs()).toEqual([NEW]);
  });

  test("an original that is still held open after the copy stays whole: nothing in it is deleted", () => {
    const f = fakeFs([OLD], (call) => call === `rename ${OLD} -> ${NEW}` || call === `rename ${OLD} -> ${ASIDE}`);
    const move = moveProfile(OLD, NEW, f.fs);
    expect(move).toMatchObject({ outcome: "copied", dir: NEW });
    expect(move.note).toContain("the original stays where it is");
    expect(f.calls).not.toContain(`remove ${OLD}`);
    expect(f.dirs()).toEqual([NEW, OLD].sort());
    // The leftover is never moved over the profile in use.
    expect(moveProfile(OLD, NEW, fakeFs(f.dirs()).fs).outcome).toBe("kept");
  });

  test("an original moved aside that cannot be deleted is left there: the new profile is in use", () => {
    let aside = false;
    const f = fakeFs([OLD], (call) => {
      const refused = call === `rename ${OLD} -> ${NEW}` || (aside && call === `remove ${ASIDE}`);
      aside ||= call === `rename ${OLD} -> ${ASIDE}`;
      return refused;
    });
    const move = moveProfile(OLD, NEW, f.fs);
    expect(move).toMatchObject({ outcome: "copied", dir: NEW });
    expect(move.note).toContain(`refused: remove ${ASIDE}`);
    expect(f.dirs()).toEqual([NEW, ASIDE].sort());
  });

  describe("on disk (node:fs)", () => {
    const root = mkdtempSync(join(tmpdir(), "scrim-profile-move-"));
    afterAll(() => rmSync(root, { recursive: true, force: true }));
    const profile = (name: string): { from: string; to: string } => {
      const from = join(root, name, "Old Name (dev)");
      mkdirSync(join(from, "Local Storage", "leveldb"), { recursive: true });
      writeFileSync(join(from, "Local Storage", "leveldb", "000003.log"), "settings");
      writeFileSync(join(from, "window-state.json"), "{}");
      return { from, to: join(root, name, "New Name (dev)") };
    };
    const moved = (from: string, to: string): void => {
      expect(readFileSync(join(to, "Local Storage", "leveldb", "000003.log"), "utf8")).toBe("settings");
      expect(readFileSync(join(to, "window-state.json"), "utf8")).toBe("{}");
      expect(existsSync(from)).toBe(false);
      expect(existsSync(`${to}${PARTIAL_SUFFIX}`)).toBe(false);
    };

    test("a rename moves the folder and everything in it", () => {
      const { from, to } = profile("rename");
      expect(moveProfile(from, to, NODE_FS).outcome).toBe("renamed");
      moved(from, to);
    });

    test("so does the copy, when the rename is refused", () => {
      const { from, to } = profile("copy");
      const refusing: ProfileFs = {
        ...NODE_FS,
        rename: (a, b) => {
          if (a === from && b === to) throw new Error("EPERM: operation not permitted, rename");
          NODE_FS.rename(a, b);
        },
      };
      expect(moveProfile(from, to, refusing).outcome).toBe("copied");
      moved(from, to);
      expect(existsSync(`${from}${ASIDE_SUFFIX}`)).toBe(false);
    });

    test("a profile with Chromium's lock file in it is left exactly as it is", () => {
      const { from, to } = profile("busy");
      writeFileSync(join(from, LOCK_FILE), "");
      expect(moveProfile(from, to, NODE_FS)).toMatchObject({ outcome: "busy", dir: from });
      expect(readFileSync(join(from, "window-state.json"), "utf8")).toBe("{}");
      expect(existsSync(to)).toBe(false);
    });

    test("removing a folder that is not there is no error", () => {
      expect(() => NODE_FS.remove(join(root, "never-there"))).not.toThrow();
    });
  });
});
