/**
 * The main process's log (desktop/main.ts): main.log in the app's profile, since a Windows app has no console to read.
 * It starts afresh once it passes MAX_BYTES.
 */
import { appendFileSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const MAX_BYTES = 512 * 1024;

export type Log = (message: string) => void;

export function fileLog(file: string): Log {
  try {
    mkdirSync(dirname(file), { recursive: true });
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) writeFileSync(file, "");
  } catch {
    // A profile folder that cannot be written: the lines below fail the same way, and the app runs without a log.
  }
  return (message) => {
    try {
      appendFileSync(file, `${new Date().toISOString()} ${message}\n`);
    } catch {
      // Nowhere left to report a failure to log; the app itself is unaffected.
    }
  };
}
