/**
 * The desktop app for Linux (desktop/build.ts `--linux`): what it may hold and cannot go without, as Linux has the
 * Windows app's parts — the launcher script and the Electron binary it starts, the Linux server program, a PNG for the
 * window's icon.
 */
import { describe, expect, test } from "bun:test";
import { iconFileFor, ICON_FILE, LINUX_ICON_FILE } from "../desktop/args";
import { SERVER_BIN } from "../server/program";
import { lacking, LINUX_PACKAGE_FILES, LINUX_PACKAGE_REQUIRED, PACKAGE_REQUIRED, strangers } from "../tools/shipped";

describe("the Linux app", () => {
  test("holds the launcher, Electron's Linux runtime, the app, the PNG icon, the notices and the Linux server — and nothing of Windows'", () => {
    const linux = ["Scrim", "Scrim-Tools", "scrim-app", "chrome-sandbox", "chrome_crashpad_handler", "libffmpeg.so", "libvulkan.so.1", "libvk_swiftshader.so", "LICENSE", "LICENSES.chromium.html", "version", "icudtl.dat", "resources.pak", "locales/en-US.pak", "v8_context_snapshot.bin", "vk_swiftshader_icd.json", "resources/app.asar", "resources/integrity.json", `resources/${LINUX_ICON_FILE}`, "resources/THIRD-PARTY-NOTICES.md", `resources/${SERVER_BIN}`];
    expect(strangers(linux, LINUX_PACKAGE_FILES)).toEqual([]);
    expect(lacking(linux, LINUX_PACKAGE_REQUIRED)).toEqual([]);
    expect(strangers(["Scrim.exe", "Scrim-Tools.cmd", "ffmpeg.dll", `resources/${ICON_FILE}`, "resources/scrim-server.exe"], LINUX_PACKAGE_FILES)).toEqual(["Scrim.exe", "Scrim-Tools.cmd", "ffmpeg.dll", `resources/${ICON_FILE}`, "resources/scrim-server.exe"]);
    // As much as the Windows app requires, each as Linux has it.
    expect(LINUX_PACKAGE_REQUIRED.length).toBe(PACKAGE_REQUIRED.length + 1);
  });

  test("its window carries the PNG icon (Linux reads no .ico), Windows' the .ico", () => {
    expect([iconFileFor("win32"), iconFileFor("linux")]).toEqual([ICON_FILE, LINUX_ICON_FILE]);
  });
});
