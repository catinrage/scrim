import { describe, expect, test } from "bun:test";
import { matchArgs, scratchOf, testWindow } from "../desktop/boot-run";
import { parseArgs } from "../desktop/args";
import { menuRequested } from "../src/ui/shell/gate";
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

  test("a test run is of a match: the app, which opens on its main menu by itself, is told so — unless the run names the menu", () => {
    expect(matchArgs([])).toEqual(["--query=menu=0"]);
    expect(matchArgs(["--dev", "--use-angle=d3d11"])).toEqual(["--dev", "--use-angle=d3d11", "--query=menu=0"]);
    expect(matchArgs(["--query=map=dust-yard&bots=2v3", "--gpu=default"])).toEqual(["--query=map=dust-yard&bots=2v3&menu=0", "--gpu=default"]);
    expect(matchArgs(["--query=?boot=1"])).toEqual(["--query=boot=1&menu=0"]);
    expect(matchArgs(["--query="])).toEqual(["--query=menu=0"]);
    // A run that asks for the menu (to look at it) gets it.
    expect(matchArgs(["--query=menu=1"])).toEqual(["--query=menu=1"]);
    expect(matchArgs(["--query=boot=1&menu"])).toEqual(["--query=boot=1&menu"]);
    // What the app then opens: a match for every run but that one.
    const opens = (args: readonly string[]): boolean => menuRequested(new URLSearchParams(parseArgs(matchArgs(args)).query));
    expect([opens([]), opens(["--query=boot=1"]), opens(["--query=map=dust-yard"]), opens(["--query=menu=1"])]).toEqual([false, false, false, true]);
    // … and the app as a player starts it, with no option at all, opens on the menu.
    expect(menuRequested(new URLSearchParams(parseArgs([]).query))).toBe(true);
  });
});
