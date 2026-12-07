/**
 * Desktop packaging plans (desktop/build.ts, tools/shipped.ts, package.json):
 * Main, Dev (`--dev`), and Check (`--checks`) desktop builds all require and ship
 * the standalone server binary on both Windows and Linux.
 */
import { describe, expect, test } from "bun:test";
import { packagePlan } from "../desktop/build";
import { SERVER_BIN, SERVER_DIR, SERVER_EXE } from "../server/program";
import { lacking, LINUX_PACKAGE_FILES, LINUX_PACKAGE_REQUIRED, PACKAGE_FILES, PACKAGE_REQUIRED, packageFiles, packageRequired, strangers } from "../tools/shipped";

const WIN_BASE = ["LICENSE", "LICENSES.chromium.html", "Scrim.exe", "Scrim-Tools.cmd", "resources/app.asar", "resources/integrity.json", "resources/scrim.ico", "resources/THIRD-PARTY-NOTICES.md"];
const LINUX_BASE = ["Scrim", "Scrim-Tools", "scrim-app", "LICENSE", "LICENSES.chromium.html", "resources/app.asar", "resources/integrity.json", "resources/scrim.png", "resources/THIRD-PARTY-NOTICES.md"];

describe("desktop packaging plan (desktop/build.ts)", () => {
  test("Main Windows and Linux builds include and require the server binary", () => {
    const win = packagePlan([]);
    expect(win.dev).toBe(false);
    expect(win.serverFile).toBe(SERVER_EXE);
    expect(win.server).toBe(`${SERVER_DIR}/${SERVER_EXE}`);
    expect(win.extraResource).toContain(`${SERVER_DIR}/${SERVER_EXE}`);
    expect(win.chmodFiles).toEqual([]);
    expect(win.allowedFiles).toBe(PACKAGE_FILES);
    expect(win.requiredFiles).toBe(PACKAGE_REQUIRED);
    expect(lacking(WIN_BASE, win.requiredFiles)).toEqual([`resources/${SERVER_EXE}`]);
    expect(lacking([...WIN_BASE, `resources/${SERVER_EXE}`], win.requiredFiles)).toEqual([]);

    const linux = packagePlan(["--linux"]);
    expect(linux.dev).toBe(false);
    expect(linux.serverFile).toBe(SERVER_BIN);
    expect(linux.server).toBe(`${SERVER_DIR}/${SERVER_BIN}`);
    expect(linux.extraResource).toContain(`${SERVER_DIR}/${SERVER_BIN}`);
    expect(linux.chmodFiles).toContain(`${linux.packaged}/resources/${SERVER_BIN}`);
    expect(linux.allowedFiles).toBe(LINUX_PACKAGE_FILES);
    expect(linux.requiredFiles).toBe(LINUX_PACKAGE_REQUIRED);
    expect(lacking(LINUX_BASE, linux.requiredFiles)).toEqual([`resources/${SERVER_BIN}`]);
    expect(lacking([...LINUX_BASE, `resources/${SERVER_BIN}`], linux.requiredFiles)).toEqual([]);
  });

  test("Dev Windows and Linux builds set dev=true and still ship the server binary", () => {
    const winDev = packagePlan(["--dev"]);
    expect(winDev.dev).toBe(true);
    expect(winDev.serverFile).toBe(SERVER_EXE);
    expect(winDev.extraResource).toContain(`${SERVER_DIR}/${SERVER_EXE}`);
    expect(strangers([...WIN_BASE, `resources/${SERVER_EXE}`], winDev.allowedFiles)).toEqual([]);

    const linuxDev = packagePlan(["--linux", "--dev"]);
    expect(linuxDev.dev).toBe(true);
    expect(linuxDev.serverFile).toBe(SERVER_BIN);
    expect(linuxDev.extraResource).toContain(`${SERVER_DIR}/${SERVER_BIN}`);
    expect(linuxDev.chmodFiles).toEqual([`${linuxDev.packaged}/Scrim`, `${linuxDev.packaged}/Scrim-Tools`, `${linuxDev.packaged}/scrim-app`, `${linuxDev.packaged}/resources/${SERVER_BIN}`]);
    expect(strangers([...LINUX_BASE, `resources/${SERVER_BIN}`], linuxDev.allowedFiles)).toEqual([]);
  });

  test("packageFiles and packageRequired select Windows vs Linux lists", () => {
    expect(packageFiles()).toBe(PACKAGE_FILES);
    expect(packageRequired()).toBe(PACKAGE_REQUIRED);
    expect(packageFiles({ linux: true })).toBe(LINUX_PACKAGE_FILES);
    expect(packageRequired({ linux: true })).toBe(LINUX_PACKAGE_REQUIRED);
  });

  test("package.json Main and Dev desktop scripts build the server and pass --dev only on dev builds", async () => {
    const pkg = (await Bun.file(new URL("../package.json", import.meta.url)).json()) as { scripts: Record<string, string> };
    expect(pkg.scripts["build:dev"]).toContain("tools/build.ts --dev");
    expect(pkg.scripts["desktop:build:dev"]).toContain("desktop/build.ts --dev");
    expect(pkg.scripts["desktop:build:dev"]).toContain("tools/server-build.ts");
    expect(pkg.scripts["desktop:build:dev:linux"]).toContain("desktop/build.ts --linux --dev");
    expect(pkg.scripts["desktop:build:dev:linux"]).toContain("tools/server-build.ts");
    expect(pkg.scripts["desktop:build"]).toContain("tools/server-build.ts");
    expect(pkg.scripts["desktop:build"]).not.toContain("--dev");
    expect(pkg.scripts["desktop:build:linux"]).toContain("tools/server-build.ts");
    expect(pkg.scripts["desktop:build:linux"]).not.toContain("--dev");
    expect(pkg.scripts["desktop:build:check"]).toContain("tools/server-build.ts");
  });
});
