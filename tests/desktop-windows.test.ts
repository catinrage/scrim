import { describe, expect, test } from "bun:test";
import { appProcesses, EXE_NAME, INSTALL_FOLDER, isWindowsPath, onWindowsDrive, PACKAGED_DIR } from "../desktop/windows";

describe("Windows, seen from WSL (desktop/windows.ts)", () => {
  test("the exe, the packaged folder and the install folder carry the app's name", () => {
    expect([EXE_NAME, PACKAGED_DIR, INSTALL_FOLDER]).toEqual(["Scrim.exe", "release/Scrim-win32-x64", "Scrim"]);
  });

  test("a folder may be named as Windows names it or as WSL does", () => {
    for (const path of ["C:\\Users\\me\\Scrim", "c:/Temp/app", "\\\\wsl.localhost\\Ubuntu\\home\\me\\release"]) expect(isWindowsPath(path)).toBe(true);
    for (const path of ["release/Scrim-win32-x64", "/mnt/c/Users/me/Scrim", "./app", "C:relative", ""]) expect(isWindowsPath(path)).toBe(false);
  });

  test("WSL's own file system is not on a Windows drive: Windows reaches it as a network share", () => {
    expect(onWindowsDrive("C:\\Temp\\scrim-boot-check\\app")).toBe(true);
    expect(onWindowsDrive("\\\\wsl.localhost\\Ubuntu-24.04\\home\\me\\scrim\\release\\Scrim-win32-x64")).toBe(false);
  });

  test("an app's processes are found by the exe they run from, whatever it is called; a marker narrows them to one profile's", () => {
    const all = appProcesses("C:\\Users\\me\\Scrim\\Scrim.exe");
    expect(all).toContain(`-Filter "Name='Scrim.exe'"`);
    expect(all).toContain("$_.ExecutablePath -eq 'C:\\Users\\me\\Scrim\\Scrim.exe'");
    expect(all).not.toContain("CommandLine");
    const old = appProcesses("C:\\Users\\o'neil\\OldApp\\OldApp.exe", "boot-check");
    expect(old).toContain(`-Filter "Name='OldApp.exe'"`);
    expect(old).toContain("$_.ExecutablePath -eq 'C:\\Users\\o''neil\\OldApp\\OldApp.exe'");
    expect(old).toContain("$_.CommandLine -like '*boot-check*'");
  });
});
