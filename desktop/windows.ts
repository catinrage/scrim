/**
 * Windows, seen from WSL, for the desktop app's scripts (install.ts, boot-check.ts): where the app is installed
 * (%USERPROFILE%\EchoStrike), paths both ways, PowerShell.
 */
export const EXE_NAME = "EchoStrike.exe";
/** What desktop/build.ts packages (@electron/packager's `<name>-win32-x64`). */
export const PACKAGED_DIR = "release/EchoStrike-win32-x64";
const INSTALL_FOLDER = "EchoStrike";

/** The Windows user's profile folder (C:\Users\<name>). */
export async function windowsUserProfile(): Promise<string> {
  const out = await Bun.$`cmd.exe /d /c echo %USERPROFILE%`.cwd("/mnt/c").quiet().nothrow();
  const path = out.stdout.toString().trim();
  if (out.exitCode !== 0 || !/^[A-Za-z]:\\[^%]+$/.test(path)) throw new Error(`could not read the Windows profile folder (got "${path}")`);
  return path;
}

/** Where the app lives on Windows, as a Windows path and as a WSL one. */
export async function installDir(): Promise<{ readonly win: string; readonly wsl: string }> {
  const win = `${await windowsUserProfile()}\\${INSTALL_FOLDER}`;
  const wsl = (await Bun.$`wslpath -u ${win}`.quiet().text()).trim();
  if (!wsl.startsWith("/mnt/") || !wsl.endsWith(`/${INSTALL_FOLDER}`)) throw new Error(`unexpected install folder ${wsl}`);
  return { win, wsl };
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

/** The app's processes started from `exeWin` whose command line contains `marker` (every one, with ""). */
export function appProcesses(exeWin: string, marker = ""): string {
  const filter = marker ? ` -and $_.CommandLine -like ${psString(`*${marker}*`)}` : "";
  return `Get-CimInstance Win32_Process -Filter "Name='${EXE_NAME}'" | Where-Object { $_.ExecutablePath -eq ${psString(exeWin)}${filter} }`;
}
