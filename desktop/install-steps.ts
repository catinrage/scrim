/**
 * The installer's steps that are decisions about files (desktop/install.ts does the rest: PowerShell for what only
 * Windows knows). The installer replaces and removes folders in the user's own profile folder, so each step first
 * makes sure the thing is the app's: an install folder holds the app's exe, a shortcut starts it. Paths are WSL's.
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

/** Whether the app may be installed into `dir`: a folder that is not there, is empty, or holds the app already. */
export function installable(dir: string, exeName: string): boolean {
  const stat = statSync(dir, { throwIfNoEntry: false });
  if (!stat) return true;
  if (!stat.isDirectory()) return false;
  return existsSync(join(dir, exeName)) || readdirSync(dir).length === 0;
}

/**
 * Remove an install of the app: the folder, if it holds `exeName`. Whether it did (anything else is left alone). The
 * exe goes last: a removal that fails part-way leaves a folder still known as an install, which the next one finishes.
 */
export function removeInstall(dir: string, exeName: string, remove: (path: string) => void = (p) => rmSync(p, { recursive: true, force: true })): boolean {
  if (!existsSync(join(dir, exeName))) return false;
  for (const entry of readdirSync(dir)) {
    if (entry !== exeName) remove(join(dir, entry));
  }
  remove(dir);
  return true;
}

/**
 * Whether a shortcut (the bytes of a .lnk) starts `exeName`: Windows writes the target's path into the file as plain
 * text, as 16-bit text, or both, so the exe's name after a backslash is looked for in each.
 */
export function shortcutStarts(lnk: Uint8Array, exeName: string): boolean {
  const bytes = Buffer.from(lnk.buffer, lnk.byteOffset, lnk.byteLength);
  const target = `\\${exeName}`;
  return bytes.includes(Buffer.from(target, "latin1")) || bytes.includes(Buffer.from(target, "utf16le"));
}

/**
 * Remove the shortcuts called `names` (without ".lnk") from `desktop` that start `exeName`. `kept` are those found
 * there that start something else, so are not the app's.
 */
export function removeShortcuts(desktop: string, names: readonly string[], exeName: string): { removed: string[]; kept: string[] } {
  const removed: string[] = [];
  const kept: string[] = [];
  for (const name of names) {
    const file = join(desktop, `${name}.lnk`);
    if (!existsSync(file)) continue;
    if (shortcutStarts(readFileSync(file), exeName)) {
      rmSync(file);
      removed.push(name);
    } else kept.push(name);
  }
  return { removed, kept };
}

/** An app the installer looks for among the running processes: what to call it, and the folder it runs from. */
export interface RunningApp {
  readonly name: string;
  /** Its install folder, as Windows names it. */
  readonly dir: string;
  readonly processes: number;
}

/** Why nothing is installed now — the app is running (a running app holds its files and its profile) —, or null. */
export function refusal(apps: readonly RunningApp[]): string | null {
  const running = apps.filter((a) => a.processes > 0);
  if (running.length === 0) return null;
  const lines = running.map((a) => `${a.name} is running from ${a.dir} (${a.processes} ${a.processes === 1 ? "process" : "processes"})`);
  return `${lines.join("\n")}\nclose ${running.length === 1 ? "it" : "them"}, then install again: nothing was changed`;
}
