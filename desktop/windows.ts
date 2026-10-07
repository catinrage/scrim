/**
 * Windows, seen from WSL, for the desktop app's scripts (install.ts, boot-check.ts): where the app is installed
 * (%USERPROFILE%\Scrim), paths both ways, PowerShell.
 */
import { resolve } from "node:path";
import { APP_NAME } from "./args";

export const EXE_NAME = `${APP_NAME}.exe`;
/** What desktop/build.ts packages (@electron/packager's `<name>-win32-x64`). */
export const PACKAGED_DIR = `release/${APP_NAME}-win32-x64`;
/** Where `bun run desktop:build:check` packages a check app (the debug harness in its page: what the desktop checks drive). */
export const CHECK_PACKAGED_DIR = `release/check/${APP_NAME}-win32-x64`;
/** The app's folder under %USERPROFILE%. */
export const INSTALL_FOLDER = APP_NAME;

/** A folder as Windows names it and as WSL does. */
export interface WinPath {
  readonly win: string;
  readonly wsl: string;
}

/** The Windows user's profile folder (C:\Users\<name>). */
export async function windowsUserProfile(): Promise<string> {
  const out = await Bun.$`cmd.exe /d /c echo %USERPROFILE%`.cwd("/mnt/c").quiet().nothrow();
  const path = out.stdout.toString().trim();
  if (out.exitCode !== 0 || !/^[A-Za-z]:\\[^%]+$/.test(path)) throw new Error(`could not read the Windows profile folder (got "${path}")`);
  return path;
}

/** Where the app lives on Windows: `folder` under %USERPROFILE% (INSTALL_FOLDER; the installer also asks for the old one). */
export async function installDir(folder: string = INSTALL_FOLDER): Promise<WinPath> {
  const win = `${await windowsUserProfile()}\\${folder}`;
  const wsl = (await Bun.$`wslpath -u ${win}`.quiet().text()).trim();
  if (!wsl.startsWith("/mnt/") || !wsl.endsWith(`/${folder}`)) throw new Error(`unexpected install folder ${wsl}`);
  return { win, wsl };
}

/** Whether a path is written the way Windows writes it (C:\…, C:/…, \\server\…) rather than WSL's way. */
export const isWindowsPath = (path: string): boolean => /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\");

/**
 * Whether a Windows path is on one of Windows' own drives (C:\…). WSL's own file system is not: Windows reaches it
 * as a network share (\\wsl.localhost\…).
 */
export const onWindowsDrive = (win: string): boolean => /^[A-Za-z]:\\/.test(win);

/** A path given either way (a WSL one may be relative), as both. */
export async function bothPaths(path: string): Promise<WinPath> {
  const given = path.replace(/[\\/]+$/, "");
  if (isWindowsPath(given)) {
    const win = given.replaceAll("/", "\\");
    return { win, wsl: (await Bun.$`wslpath -u ${win}`.quiet().text()).trim() };
  }
  const wsl = resolve(given);
  return { win: (await Bun.$`wslpath -w ${wsl}`.quiet().text()).trim(), wsl };
}

/** A PowerShell literal string ('…', quotes doubled). */
export const psString = (s: string): string => `'${s.replace(/'/g, "''")}'`;

/** Run a PowerShell script (passed encoded: no quoting through the shell); its output, or throw with its errors. */
export async function powershell(script: string): Promise<string> {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const out = await Bun.$`powershell.exe -NoProfile -NonInteractive -EncodedCommand ${encoded}`.cwd("/mnt/c").quiet().nothrow();
  if (out.exitCode !== 0) throw new Error(`PowerShell failed (${out.exitCode}): ${out.stderr.toString().trim()}`);
  return out.stdout.toString();
}

/** PowerShell for the processes started from the exe `exeWin` whose command line contains `marker` (every one, with ""). */
export function appProcesses(exeWin: string, marker = ""): string {
  const name = exeWin.slice(exeWin.lastIndexOf("\\") + 1);
  const filter = marker ? ` -and $_.CommandLine -like ${psString(`*${marker}*`)}` : "";
  return `Get-CimInstance Win32_Process -Filter "Name='${name}'" | Where-Object { $_.ExecutablePath -eq ${psString(exeWin)}${filter} }`;
}
