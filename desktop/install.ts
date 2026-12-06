/**
 * Install the packaged desktop app on Windows, from WSL (`bun run desktop:install`, after `bun run desktop:build`):
 * release/Scrim-win32-x64/ becomes %USERPROFILE%\Scrim\ (that folder, and only it, is replaced — and only when it is
 * an install of the app, or empty), and three shortcuts go on the Windows desktop — "Scrim" (the bundled game),
 * "Scrim Tools" (`--tools`: Custom Game Studio & Hammer), and "Scrim (dev)" (`--dev`: the dev server,
 * `PORT=4433 bun run dev` in WSL).
 *
 * Then the app under its old name (legacy.ts) is cleared away: its install folder, if it is one (the old exe is in
 * it), and its two shortcuts, if they start that exe. Its profile is not the installer's business: the app moves it
 * to its new name on its first start (main.ts).
 *
 * Nothing is installed or removed while the app runs, under either name: a running app holds its files open, and
 * the old one its profile. What was installed and what was removed is printed (install-steps.ts has the decisions).
 */
import { existsSync } from "node:fs";
import { cp, rm } from "node:fs/promises";
import { APP_NAME, DEV_SUFFIX, ICON_FILE, TOOLS_NAME } from "./args";
import { installable, refusal, removeInstall, removeShortcuts } from "./install-steps";
import { LEGACY_APP_NAME, LEGACY_EXE_NAME, LEGACY_INSTALL_FOLDER } from "./legacy";
import { appProcesses, bothPaths, EXE_NAME, installDir, PACKAGED_DIR, powershell, psString } from "./windows";

/** Say why nothing was changed, and stop. */
function refuse(why: string): never {
  console.error(`\n${why}`);
  process.exit(1);
}

/** How many processes run from an exe (a Windows path). */
async function running(exeWin: string): Promise<number> {
  const out = (await powershell(`@(${appProcesses(exeWin)}).Count`)).trim();
  if (!/^\d+$/.test(out)) throw new Error(`could not count the processes of ${exeWin} (PowerShell said "${out}")`);
  return Number(out);
}

if (!(await Bun.file(`${PACKAGED_DIR}/${EXE_NAME}`).exists())) refuse(`no ${PACKAGED_DIR}/${EXE_NAME}: run \`bun run desktop:build\` first`);
const dir = await installDir();
const old = await installDir(LEGACY_INSTALL_FOLDER);
const exe = `${dir.win}\\${EXE_NAME}`;

const stopped = refusal([
  { name: APP_NAME, dir: dir.win, processes: await running(exe) },
  { name: `${LEGACY_APP_NAME} (the app's old name)`, dir: old.win, processes: await running(`${old.win}\\${LEGACY_EXE_NAME}`) },
]);
if (stopped) refuse(stopped);
if (!installable(dir.wsl, EXE_NAME)) refuse(`${dir.win} is not empty and is not an install of ${APP_NAME} (no ${EXE_NAME} in it): move it away, then install again: nothing was changed`);

const replaced = existsSync(`${dir.wsl}/${EXE_NAME}`);
await rm(dir.wsl, { recursive: true, force: true });
await cp(PACKAGED_DIR, dir.wsl, { recursive: true });

const shortcuts = [
  { name: APP_NAME, args: "", description: `${APP_NAME} (the build packaged in the app)` },
  { name: TOOLS_NAME, args: "--tools", description: `${TOOLS_NAME} — Custom Game Studio & Hammer Map Editor` },
  { name: `${APP_NAME}${DEV_SUFFIX}`, args: "--dev", description: `${APP_NAME} on the dev server (PORT=4433 bun run dev in WSL)` },
];
const toolsShortcut = shortcuts[1]!;
const makeShortcut = (folderExpr: string, s: (typeof shortcuts)[number]): string =>
  [
    `$lnk = $shell.CreateShortcut((Join-Path ${folderExpr} ${psString(`${s.name}.lnk`)}))`,
    `$lnk.TargetPath = ${psString(exe)}`,
    `$lnk.Arguments = ${psString(s.args)}`,
    `$lnk.WorkingDirectory = ${psString(dir.win)}`,
    `$lnk.IconLocation = ${psString(`${dir.win}\\resources\\${ICON_FILE},0`)}`,
    `$lnk.Description = ${psString(s.description)}`,
    "$lnk.Save()",
  ].join("\n");
const desktop = (
  await powershell(
    [
      "$desktop = [Environment]::GetFolderPath('Desktop')",
      "$shell = New-Object -ComObject WScript.Shell",
      ...shortcuts.map((s) => makeShortcut("$desktop", s)),
      makeShortcut(psString(dir.win), toolsShortcut),
      "Write-Output $desktop",
    ].join("\n"),
  )
).trim();
const quoted = (names: readonly string[]): string => names.map((n) => `"${n}"`).join(", ");
console.log(`\n  installed ${dir.win}\\${replaced ? ` (in place of the ${APP_NAME} that was there)` : ""}\n  shortcut in ${dir.win}\\: "${toolsShortcut.name}"\n  shortcuts on ${desktop}: ${quoted(shortcuts.map((s) => s.name))}`);

// The app under its old name, now that the new one is in place: its shortcuts, then its folder.
const desktopWsl = (await bothPaths(desktop)).wsl;
const oldNames = [LEGACY_APP_NAME, `${LEGACY_APP_NAME}${DEV_SUFFIX}`];
const oldShortcuts = existsSync(desktopWsl) ? removeShortcuts(desktopWsl, oldNames, LEGACY_EXE_NAME) : null;
if (!oldShortcuts) console.log(`  did not look for the old shortcuts (${quoted(oldNames)}): ${desktop} is not where WSL can see it (${desktopWsl})`);
else {
  if (oldShortcuts.removed.length > 0) console.log(`  removed the old shortcuts from ${desktop}: ${quoted(oldShortcuts.removed)}`);
  if (oldShortcuts.kept.length > 0) console.log(`  left ${quoted(oldShortcuts.kept)} on ${desktop}: they do not start ${LEGACY_EXE_NAME}`);
}
try {
  if (removeInstall(old.wsl, LEGACY_EXE_NAME)) {
    console.log(`  removed ${old.win}\\ (the app under its old name, ${LEGACY_APP_NAME})`);
    console.log(`    its settings are kept: on its first start ${APP_NAME} moves the profile from %APPDATA%\\${LEGACY_APP_NAME}… to %APPDATA%\\${APP_NAME}…`);
  } else if (existsSync(old.wsl)) console.log(`  left ${old.win}\\ alone: no ${LEGACY_EXE_NAME} in it, so not an install of the app`);
} catch (err) {
  console.log(`  could not remove all of ${old.win}\\ (the app under its old name): ${err instanceof Error ? err.message : String(err)}\n    the next install removes the rest, or delete it by hand`);
}
