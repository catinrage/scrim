import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installable, refusal, removeInstall, removeShortcuts, shortcutStarts } from "../desktop/install-steps";

const root = mkdtempSync(join(tmpdir(), "scrim-install-steps-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A folder under the test's root holding `files` (paths within it). */
function folder(name: string, files: readonly string[] = []): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  for (const file of files) {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), "x");
  }
  return dir;
}

/** A shortcut file's bytes: Windows writes the target as plain text, as 16-bit text, or both. */
const lnk = (target: string, as: "ascii" | "utf16" | "both" = "both"): Uint8Array =>
  Buffer.concat([Buffer.from([0x4c, 0, 0, 0, 1, 20, 2, 0]), as === "utf16" ? Buffer.alloc(0) : Buffer.from(target, "latin1"), Buffer.from([0, 0]), as === "ascii" ? Buffer.alloc(0) : Buffer.from(target, "utf16le")]);

describe("the installer's steps (desktop/install-steps.ts)", () => {
  test("the app's old install is removed only when it is one: the folder holds the old exe", () => {
    const ours = folder("old-install", ["OldApp.exe", "resources/app.asar", "locales/en-US.pak"]);
    const theirs = folder("not-an-install", ["notes.txt", "resources/app.asar"]);
    expect(removeInstall(ours, "OldApp.exe")).toBe(true);
    expect(existsSync(ours)).toBe(false);
    expect(removeInstall(theirs, "OldApp.exe")).toBe(false);
    expect(readdirSync(theirs).sort()).toEqual(["notes.txt", "resources"]);
    expect(removeInstall(join(root, "never-there"), "OldApp.exe")).toBe(false);
  });

  // (Root removes what a read-only folder holds, so there is nothing to see as root.)
  test.skipIf(process.getuid?.() === 0)("a removal that fails part-way leaves the exe, so the next install still knows the folder and finishes it", () => {
    const dir = folder("half-removed", ["OldApp.exe", "a.dll", "resources/app.asar", "z.pak"]);
    chmodSync(join(dir, "resources"), 0o500);
    try {
      expect(() => removeInstall(dir, "OldApp.exe")).toThrow();
      expect(existsSync(join(dir, "OldApp.exe"))).toBe(true);
    } finally {
      chmodSync(join(dir, "resources"), 0o700);
    }
    expect(removeInstall(dir, "OldApp.exe")).toBe(true);
    expect(existsSync(dir)).toBe(false);
  });

  test("the app goes into a folder that is not there, is empty, or holds the app already; never over anything else", () => {
    expect(installable(join(root, "no-such-folder"), "App.exe")).toBe(true);
    expect(installable(folder("empty"), "App.exe")).toBe(true);
    expect(installable(folder("installed", ["App.exe", "resources/app.asar"]), "App.exe")).toBe(true);
    expect(installable(folder("someone-elses", ["thesis.docx"]), "App.exe")).toBe(false);
    // A file of that name is not a folder to install into.
    writeFileSync(join(root, "a-file"), "x");
    expect(installable(join(root, "a-file"), "App.exe")).toBe(false);
  });

  test("a shortcut starts the app when its file names the exe as its target, in text of either width", () => {
    const target = "C:\\Users\\me\\OldApp\\OldApp.exe";
    for (const as of ["ascii", "utf16", "both"] as const) expect(shortcutStarts(lnk(target, as), "OldApp.exe")).toBe(true);
    expect(shortcutStarts(lnk("C:\\Games\\Other\\NotOldApp.exe"), "OldApp.exe")).toBe(false);
    expect(shortcutStarts(lnk("C:\\Users\\me\\OldApp\\notes.txt"), "OldApp.exe")).toBe(false);
    expect(shortcutStarts(new Uint8Array(0), "OldApp.exe")).toBe(false);
  });

  test("the old shortcuts are removed when they start the old exe; one that starts something else is kept, and said so", () => {
    const desktop = folder("desktop");
    writeFileSync(join(desktop, "Old App.lnk"), lnk("C:\\Users\\me\\OldApp\\OldApp.exe"));
    writeFileSync(join(desktop, "Old App (dev).lnk"), lnk("D:\\Tools\\Something.exe"));
    writeFileSync(join(desktop, "Unrelated.lnk"), lnk("C:\\Users\\me\\OldApp\\OldApp.exe"));
    expect(removeShortcuts(desktop, ["Old App", "Old App (dev)", "Old App (gone)"], "OldApp.exe")).toEqual({ removed: ["Old App"], kept: ["Old App (dev)"] });
    expect(readdirSync(desktop).sort()).toEqual(["Old App (dev).lnk", "Unrelated.lnk"]);
    // A second install finds nothing left of them.
    rmSync(join(desktop, "Old App (dev).lnk"));
    expect(removeShortcuts(desktop, ["Old App", "Old App (dev)"], "OldApp.exe")).toEqual({ removed: [], kept: [] });
    expect(removeShortcuts(join(root, "no-desktop"), ["Old App"], "OldApp.exe")).toEqual({ removed: [], kept: [] });
  });

  test("an install is refused while the app runs, under its new name or its old one: who, from where, and what to do", () => {
    const app = { name: "New App", dir: "C:\\Users\\me\\NewApp" };
    const old = { name: "Old App (the app's old name)", dir: "C:\\Users\\me\\OldApp" };
    expect(refusal([{ ...app, processes: 0 }, { ...old, processes: 0 }])).toBeNull();
    const one = refusal([{ ...app, processes: 0 }, { ...old, processes: 4 }]);
    expect(one).toContain("Old App (the app's old name) is running from C:\\Users\\me\\OldApp (4 processes)");
    expect(one).toContain("close it, then install again");
    expect(one).not.toContain("New App");
    const both = refusal([{ ...app, processes: 1 }, { ...old, processes: 4 }]) ?? "";
    expect(both).toContain("New App is running from C:\\Users\\me\\NewApp (1 process)");
    expect(both).toContain("Old App");
    expect(both).toContain("close them, then install again");
  });
});
