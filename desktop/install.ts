/**
 * Install the packaged desktop app on Windows, from WSL (`bun run desktop:install`, after `bun run desktop:build`):
 * release/EchoStrike-win32-x64/ becomes %USERPROFILE%\EchoStrike\ (that folder, and only it, is replaced), and two
 * shortcuts go on the Windows desktop — "Echo Strike" (the bundled build) and "Echo Strike (dev)" (`--dev`: the dev
 * server, `PORT=4433 bun run dev` in WSL).
 */
import { cp, rm } from "node:fs/promises";
import { ICON_FILE } from "./args";
import { appProcesses, EXE_NAME, installDir, PACKAGED_DIR, powershell, psString } from "./windows";

if (!(await Bun.file(`${PACKAGED_DIR}/${EXE_NAME}`).exists())) {
  console.error(`no ${PACKAGED_DIR}/${EXE_NAME}: run \`bun run desktop:build\` first`);
  process.exit(1);
}
const dir = await installDir();
const exe = `${dir.win}\\${EXE_NAME}`;

// A running app holds its files open: stop rather than leave a half-replaced install.
const running = Number((await powershell(`@(${appProcesses(exe)}).Count`)).trim());
if (running > 0) {
  console.error(`Echo Strike is running from ${dir.win} (${running} processes): close it, then install again`);
  process.exit(1);
}
await rm(dir.wsl, { recursive: true, force: true });
await cp(PACKAGED_DIR, dir.wsl, { recursive: true });

const shortcuts = [
  { name: "Echo Strike", args: "", description: "Echo Strike (the build packaged in the app)" },
  { name: "Echo Strike (dev)", args: "--dev", description: "Echo Strike on the dev server (PORT=4433 bun run dev in WSL)" },
];
const desktop = (
  await powershell(
    [
      "$desktop = [Environment]::GetFolderPath('Desktop')",
      "$shell = New-Object -ComObject WScript.Shell",
      ...shortcuts.map((s) =>
        [
          `$lnk = $shell.CreateShortcut((Join-Path $desktop ${psString(`${s.name}.lnk`)}))`,
          `$lnk.TargetPath = ${psString(exe)}`,
          `$lnk.Arguments = ${psString(s.args)}`,
          `$lnk.WorkingDirectory = ${psString(dir.win)}`,
          `$lnk.IconLocation = ${psString(`${dir.win}\\resources\\${ICON_FILE},0`)}`,
          `$lnk.Description = ${psString(s.description)}`,
          "$lnk.Save()",
        ].join("\n"),
      ),
      "Write-Output $desktop",
    ].join("\n"),
  )
).trim();
console.log(`\n  installed ${dir.win}\\\n  shortcuts on ${desktop}: ${shortcuts.map((s) => `"${s.name}"`).join(", ")}`);
