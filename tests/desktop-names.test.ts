import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { APP_HOST, APP_NAME, DEV_SUFFIX, ICON_FILE } from "../desktop/args";
import { LEGACY_APP_NAME, LEGACY_EXE_NAME, LEGACY_HOST, LEGACY_INSTALL_FOLDER, LEGACY_PACKAGED_DIR } from "../desktop/legacy";

const DESKTOP = new URL("../desktop/", import.meta.url);
/** The one file that may spell the app's old name. */
const LEGACY_FILE = "legacy.ts";
/**
 * The app's old name in every spelling it had: the product name, the exe, the origin's host, the debug global and the
 * boot check's storage key and folder. Put together from parts, so that this file is not a match itself.
 */
const OLD_NAME = new RegExp(["ec", "ho[ -]?strike|__ec", "ho\\b|ec", "ho-desktop"].join(""), "i");

describe("the desktop app is called Scrim (desktop/)", () => {
  test("its name, the dev build's, the origin's host and the icon", () => {
    expect([APP_NAME, `${APP_NAME}${DEV_SUFFIX}`, APP_HOST, ICON_FILE]).toEqual(["Scrim", "Scrim (dev)", "scrim", "scrim.ico"]);
  });

  test("the old name is spelled in desktop/legacy.ts only: everything else that needs it takes it from there", async () => {
    const files = readdirSync(DESKTOP).filter((name) => name.endsWith(".ts"));
    expect(files).toContain(LEGACY_FILE);
    const hits: string[] = [];
    for (const name of files) {
      const lines = (await Bun.file(new URL(name, DESKTOP)).text()).split("\n");
      lines.forEach((line, i) => {
        if (name !== LEGACY_FILE && OLD_NAME.test(line)) hits.push(`desktop/${name}:${i + 1}: ${line.trim()}`);
      });
      if (name === LEGACY_FILE) expect(lines.some((line) => OLD_NAME.test(line))).toBe(true);
    }
    expect(hits).toEqual([]);
  });

  test("what the app was called, as the last build under that name spelled it: a space in the product name, none in the exe", () => {
    expect(LEGACY_APP_NAME).toBe(["Echo", "Strike"].join(" "));
    expect(LEGACY_EXE_NAME).toBe(`${LEGACY_APP_NAME.replace(" ", "")}.exe`);
    expect(LEGACY_INSTALL_FOLDER).toBe(LEGACY_APP_NAME.replace(" ", ""));
    expect(LEGACY_PACKAGED_DIR).toBe(`release/${LEGACY_INSTALL_FOLDER}-win32-x64`);
    expect(LEGACY_HOST).toBe(LEGACY_APP_NAME.toLowerCase().replace(" ", "-"));
  });
});
