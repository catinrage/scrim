import { describe, expect, test } from "bun:test";
import { scratchOf, testWindow } from "../desktop/boot-run";
import { parseWindowState } from "../desktop/window-state";

describe("a test run of the desktop app (desktop/boot-run.ts)", () => {
  test("everything a run leaves on Windows is under its scratch folder, named both ways", () => {
    const s = scratchOf("scrim-boot-check");
    expect(s.profile).toEqual({ win: "C:\\Temp\\scrim-boot-check\\profile", wsl: "/mnt/c/Temp/scrim-boot-check/profile" });
    expect(s.appCopy).toEqual({ win: "C:\\Temp\\scrim-boot-check\\app", wsl: "/mnt/c/Temp/scrim-boot-check/app" });
    // The folder's name marks the run's processes: it is in the profile's path, on their command line.
    expect(s.profile.win).toContain(s.name);
  });

  test("the run's window: maximized, fullscreen or a size — as the saved state the app reads", () => {
    expect(testWindow("maximized")).toMatchObject({ maximized: true, fullScreen: false });
    expect(testWindow("fullscreen")).toMatchObject({ maximized: false, fullScreen: true });
    expect(testWindow("1600x900")).toMatchObject({ width: 1600, height: 900, maximized: false, fullScreen: false });
    for (const bad of ["", "big", "1600", "1600x", "x900", "-1x5"]) expect(testWindow(bad)).toBeNull();
    // What is written to the profile is a state the app accepts.
    for (const w of ["maximized", "fullscreen", "1600x900"]) expect(parseWindowState(JSON.stringify(testWindow(w)))).toEqual(testWindow(w));
  });
});
