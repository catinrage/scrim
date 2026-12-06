import { describe, expect, test } from "bun:test";
import { posix, win32 } from "node:path";
import { APP_ORIGIN, BOOT_TIMEOUT_S, DEV_URL, parseArgs, profilePlan, startUrl, TRACE_CATEGORIES } from "../desktop/args";
import { NET_SECONDS } from "../desktop/net-report";

describe("desktop app options (desktop/args.ts)", () => {
  test("no options: the bundled build, the default profile, no report", () => {
    const o = parseArgs(["C:\\Users\\me\\Scrim\\Scrim.exe"]);
    expect(o).toEqual({ dev: null, query: "", profile: null, bootReport: null, bootTimeoutS: BOOT_TIMEOUT_S, bootOffscreen: null, bootTrace: null, bootNet: null, bootSound: null, gpu: null, hostBind: null, tools: false, errors: [] });
    expect(startUrl(o)).toBe(`${APP_ORIGIN}/`);
    expect(APP_ORIGIN).toBe("app://scrim");
  });

  test("--dev loads the dev server on port 4433; --dev=URL or --dev=PORT another one", () => {
    expect(parseArgs(["--dev"]).dev).toBe(DEV_URL);
    expect(DEV_URL).toBe("http://localhost:4433/");
    expect(parseArgs(["--dev=http://localhost:5000"]).dev).toBe("http://localhost:5000/");
    expect(parseArgs(["--dev=4455"]).dev).toBe("http://localhost:4455/");
    expect(startUrl(parseArgs(["--dev"]))).toBe("http://localhost:4433/");
  });

  test("a --dev or --boot-report that is not an http(s) URL is an error, named", () => {
    for (const bad of ["--dev=ftp://host/", "--dev=not a url", "--dev=", "--boot-report=file:///C:/x", "--boot-report"]) {
      const o = parseArgs([bad]);
      expect(o.errors.length).toBe(1);
      expect(o.errors[0]).toContain(bad.split("=")[0]!);
    }
  });

  test("--query adds game URL options to either page, verbatim (a leading ? dropped)", () => {
    expect(startUrl(parseArgs(["--query=map=dust-yard&bots=2v3"]))).toBe(`${APP_ORIGIN}/?map=dust-yard&bots=2v3`);
    expect(startUrl(parseArgs(["--query=?manual"]))).toBe(`${APP_ORIGIN}/?manual`);
    expect(startUrl(parseArgs(["--dev=http://localhost:4433/?ai=0", "--query=map=test-yard"]))).toBe("http://localhost:4433/?ai=0&map=test-yard");
  });

  test("--profile and --boot-report are read; Chromium's own switches and plain arguments are left alone", () => {
    const o = parseArgs([".", "--use-angle=d3d11", "--profile=C:\\Temp\\bench", "--boot-report=http://localhost:4466/report", "--inspect"]);
    expect(o.profile).toBe("C:\\Temp\\bench");
    expect(o.bootReport).toBe("http://localhost:4466/report");
    expect(o.dev).toBeNull();
    expect(o.errors).toEqual([]);
    expect(parseArgs(["--profile="]).errors.length).toBe(1);
  });

  test("--boot-trace asks a test run for a Chromium trace: of the default categories, or of those named", () => {
    expect(parseArgs(["--boot-report=http://localhost:4466/report"]).bootTrace).toBeNull();
    expect(parseArgs(["--boot-trace"]).bootTrace).toEqual(TRACE_CATEGORIES);
    expect(parseArgs(["--boot-trace="]).bootTrace).toEqual(TRACE_CATEGORIES);
    expect(parseArgs(["--boot-trace=gpu,viz, ,toplevel"]).bootTrace).toEqual(["gpu", "viz", "toplevel"]);
    expect(TRACE_CATEGORIES).toContain("gpu");
  });

  test("--boot-net asks a test run of a page that joins a server to say how that goes, for so many seconds", () => {
    expect(parseArgs(["--boot-report=http://localhost:4466/report"]).bootNet).toBeNull();
    expect(parseArgs(["--boot-net"]).bootNet).toBe(NET_SECONDS);
    expect(parseArgs(["--boot-net=45"])).toMatchObject({ bootNet: 45, errors: [] });
    for (const bad of ["--boot-net=soon", "--boot-net=0", "--boot-net=-5"]) {
      const o = parseArgs([bad]);
      expect([o.bootNet, o.errors.length]).toEqual([null, 1]);
      expect(o.errors[0]).toContain("--boot-net");
    }
    // The server's address goes through the query whole: the page reads it as its `join` option.
    expect(startUrl(parseArgs(["--query=join=ws://localhost:4477&name=Ada"]))).toBe(`${APP_ORIGIN}/?join=ws://localhost:4477&name=Ada`);
    expect(new URL(startUrl(parseArgs(["--query=join=ws://localhost:4477&name=Ada"]))).searchParams.get("join")).toBe("ws://localhost:4477");
  });

  test("--boot-sound asks a test run to play its minute of sound and post what was metered; old-rain: with the fault that silenced the app", () => {
    expect(parseArgs(["--boot-report=http://localhost:4466/report"]).bootSound).toBeNull();
    expect(parseArgs(["--boot-sound"])).toMatchObject({ bootSound: { oldRain: false }, errors: [] });
    expect(parseArgs(["--boot-sound="])).toMatchObject({ bootSound: { oldRain: false }, errors: [] });
    expect(parseArgs(["--boot-sound=old-rain"])).toMatchObject({ bootSound: { oldRain: true }, errors: [] });
    const bad = parseArgs(["--boot-sound=loud"]);
    expect([bad.bootSound, bad.errors.length]).toEqual([null, 1]);
    expect(bad.errors[0]).toContain("--boot-sound");
  });

  test("--gpu names a backend the app knows; anything else is an error", () => {
    for (const name of ["vulkan", "default", "bare"]) expect(parseArgs([`--gpu=${name}`])).toMatchObject({ gpu: name, errors: [] });
    for (const bad of ["--gpu", "--gpu=", "--gpu=d3d12"]) {
      const o = parseArgs([bad]);
      expect(o.gpu).toBeNull();
      expect(o.errors.length).toBe(1);
      expect(o.errors[0]).toContain("vulkan, default, bare");
    }
  });

  test("--boot-timeout says how long a test run waits for its programs; anything but seconds is an error", () => {
    expect(BOOT_TIMEOUT_S).toBe(300);
    expect(parseArgs(["--boot-timeout=900"])).toMatchObject({ bootTimeoutS: 900, errors: [] });
    for (const bad of ["--boot-timeout", "--boot-timeout=", "--boot-timeout=soon", "--boot-timeout=-5", "--boot-timeout=0"]) {
      const o = parseArgs([bad]);
      expect(o.bootTimeoutS).toBe(BOOT_TIMEOUT_S);
      expect(o.errors.length).toBe(1);
    }
  });

  test("--boot-offscreen asks for a test run whose window opens off the screen: for good, or until its frames are counted", () => {
    expect(parseArgs(["--boot-report=http://localhost:4466/report"]).bootOffscreen).toBeNull();
    expect(parseArgs(["--boot-report=http://localhost:4466/report", "--boot-offscreen"]).bootOffscreen).toBe("always");
    expect(parseArgs(["--boot-offscreen=boot"])).toMatchObject({ bootOffscreen: "boot", errors: [] });
    expect(parseArgs(["--boot-offscreen=later"]).errors.length).toBe(1);
  });

  test("the profile: the app's own folder under %APPDATA%, the dev build's beside it — each with the folder it had under the app's old name", () => {
    const appData = "C:\\Users\\me\\AppData\\Roaming";
    expect(profilePlan(parseArgs([]), appData, win32.join)).toEqual({ dir: `${appData}\\Scrim`, legacy: `${appData}\\Echo Strike` });
    expect(profilePlan(parseArgs(["--dev"]), appData, win32.join)).toEqual({ dir: `${appData}\\Scrim (dev)`, legacy: `${appData}\\Echo Strike (dev)` });
    expect(profilePlan(parseArgs(["--dev=4455"]), "/appdata", posix.join)).toEqual({ dir: "/appdata/Scrim (dev)", legacy: "/appdata/Echo Strike (dev)" });
  });

  test("--profile's folder is the profile as it is: it has no other name to be moved from (a boot check's throwaway one)", () => {
    expect(profilePlan(parseArgs(["--profile=C:\\Temp\\check\\profile"]), "/appdata", posix.join)).toEqual({ dir: "C:\\Temp\\check\\profile", legacy: null });
    expect(profilePlan(parseArgs(["--profile=/tmp/p", "--dev"]), "/appdata", posix.join)).toEqual({ dir: "/tmp/p", legacy: null });
  });
});
