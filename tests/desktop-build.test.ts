/**
 * Desktop packaging plans (desktop/build.ts, tools/shipped.ts, package.json):
 * full and check builds require and ship the standalone server binary; demo
 * builds (`--demo`) omit it from resources, Linux chmod, and shipped-file
 * allowlists/requirements on both Windows and Linux.
 */
import { describe, expect, test } from "bun:test";
import { packagePlan } from "../desktop/build";
import { SERVER_BIN, SERVER_DIR, SERVER_EXE } from "../server/program";
import { lacking, LINUX_PACKAGE_FILES, LINUX_PACKAGE_REQUIRED, PACKAGE_FILES, PACKAGE_REQUIRED, packageFiles, packageRequired, strangers } from "../tools/shipped";

const WIN_BASE = ["LICENSE", "LICENSES.chromium.html", "Scrim.exe", "resources/app.asar", "resources/scrim.ico", "resources/THIRD-PARTY-NOTICES.md"];
const LINUX_BASE = ["Scrim", "scrim-app", "LICENSE", "LICENSES.chromium.html", "resources/app.asar", "resources/scrim.png", "resources/THIRD-PARTY-NOTICES.md"];

describe("desktop packaging plan (desktop/build.ts)", () => {
  test("full Windows and Linux builds include and require the server binary", () => {
    const win = packagePlan([]);
    expect(win.demo).toBe(false);
    expect(win.serverFile).toBe(SERVER_EXE);
    expect(win.server).toBe(`${SERVER_DIR}/${SERVER_EXE}`);
    expect(win.extraResource).toContain(`${SERVER_DIR}/${SERVER_EXE}`);
    expect(win.chmodFiles).toEqual([]);
    expect(win.allowedFiles).toBe(PACKAGE_FILES);
    expect(win.requiredFiles).toBe(PACKAGE_REQUIRED);
    expect(lacking(WIN_BASE, win.requiredFiles)).toEqual([`resources/${SERVER_EXE}`]);
    expect(lacking([...WIN_BASE, `resources/${SERVER_EXE}`], win.requiredFiles)).toEqual([]);

    const linux = packagePlan(["--linux"]);
    expect(linux.demo).toBe(false);
    expect(linux.serverFile).toBe(SERVER_BIN);
    expect(linux.server).toBe(`${SERVER_DIR}/${SERVER_BIN}`);
    expect(linux.extraResource).toContain(`${SERVER_DIR}/${SERVER_BIN}`);
    expect(linux.chmodFiles).toContain(`${linux.packaged}/resources/${SERVER_BIN}`);
    expect(linux.allowedFiles).toBe(LINUX_PACKAGE_FILES);
    expect(linux.requiredFiles).toBe(LINUX_PACKAGE_REQUIRED);
    expect(lacking(LINUX_BASE, linux.requiredFiles)).toEqual([`resources/${SERVER_BIN}`]);
    expect(lacking([...LINUX_BASE, `resources/${SERVER_BIN}`], linux.requiredFiles)).toEqual([]);
  });

  test("demo Windows and Linux builds omit the server binary from resources, chmod, and shipped lists", () => {
    const winDemo = packagePlan(["--demo"]);
    expect(winDemo.demo).toBe(true);
    expect(winDemo.serverFile).toBeNull();
    expect(winDemo.server).toBeNull();
    expect(winDemo.extraResource.some((p) => p.includes("scrim-server"))).toBe(false);
    expect(winDemo.chmodFiles).toEqual([]);
    expect(winDemo.requiredFiles).not.toContain(`resources/${SERVER_EXE}`);
    expect(lacking(WIN_BASE, winDemo.requiredFiles)).toEqual([]);
    expect(strangers(WIN_BASE, winDemo.allowedFiles)).toEqual([]);
    // Accidentally bundling the server into a demo package is rejected as a stranger.
    expect(strangers([...WIN_BASE, `resources/${SERVER_EXE}`], winDemo.allowedFiles)).toEqual([`resources/${SERVER_EXE}`]);

    const linuxDemo = packagePlan(["--linux", "--demo"]);
    expect(linuxDemo.demo).toBe(true);
    expect(linuxDemo.serverFile).toBeNull();
    expect(linuxDemo.server).toBeNull();
    expect(linuxDemo.extraResource.some((p) => p.includes("scrim-server"))).toBe(false);
    expect(linuxDemo.chmodFiles).toEqual([`${linuxDemo.packaged}/Scrim`, `${linuxDemo.packaged}/scrim-app`]);
    expect(linuxDemo.requiredFiles).not.toContain(`resources/${SERVER_BIN}`);
    expect(lacking(LINUX_BASE, linuxDemo.requiredFiles)).toEqual([]);
    expect(strangers(LINUX_BASE, linuxDemo.allowedFiles)).toEqual([]);
    expect(strangers([...LINUX_BASE, `resources/${SERVER_BIN}`], linuxDemo.allowedFiles)).toEqual([`resources/${SERVER_BIN}`]);
  });

  test("packageFiles and packageRequired mirror full vs demo server inclusion", () => {
    expect(packageFiles()).toBe(PACKAGE_FILES);
    expect(packageRequired()).toBe(PACKAGE_REQUIRED);
    expect(packageFiles({ linux: true })).toBe(LINUX_PACKAGE_FILES);
    expect(packageRequired({ linux: true })).toBe(LINUX_PACKAGE_REQUIRED);
    expect(packageRequired({ demo: true }).length).toBe(PACKAGE_REQUIRED.length - 1);
    expect(packageRequired({ linux: true, demo: true }).length).toBe(LINUX_PACKAGE_REQUIRED.length - 1);
    expect(strangers([`resources/${SERVER_EXE}`], packageFiles({ demo: true }))).toEqual([`resources/${SERVER_EXE}`]);
    expect(strangers([`resources/${SERVER_BIN}`], packageFiles({ linux: true, demo: true }))).toEqual([`resources/${SERVER_BIN}`]);
  });

  test("package.json demo desktop scripts pass --demo and skip server-build while full builds keep it", async () => {
    const pkg = (await Bun.file(new URL("../package.json", import.meta.url)).json()) as { scripts: Record<string, string> };
    expect(pkg.scripts["desktop:build:demo"]).toContain("desktop/build.ts --demo");
    expect(pkg.scripts["desktop:build:demo"]).not.toContain("server-build.ts");
    expect(pkg.scripts["desktop:build:demo:linux"]).toContain("desktop/build.ts --linux --demo");
    expect(pkg.scripts["desktop:build:demo:linux"]).not.toContain("server-build.ts");
    expect(pkg.scripts["desktop:build"]).toContain("tools/server-build.ts");
    expect(pkg.scripts["desktop:build"]).not.toContain("--demo");
    expect(pkg.scripts["desktop:build:linux"]).toContain("tools/server-build.ts");
    expect(pkg.scripts["desktop:build:linux"]).not.toContain("--demo");
    expect(pkg.scripts["desktop:build:check"]).toContain("tools/server-build.ts");
  });
});
