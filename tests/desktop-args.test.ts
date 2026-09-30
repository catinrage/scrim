import { describe, expect, test } from "bun:test";
import { posix } from "node:path";
import { APP_ORIGIN, DEV_URL, parseArgs, profileDir, startUrl } from "../desktop/args";

describe("desktop app options (desktop/args.ts)", () => {
  test("no options: the bundled build, the default profile, no report", () => {
    const o = parseArgs(["C:\\Users\\me\\EchoStrike\\EchoStrike.exe"]);
    expect(o).toEqual({ dev: null, query: "", profile: null, bootReport: null, errors: [] });
    expect(startUrl(o)).toBe(`${APP_ORIGIN}/`);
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

  test("the profile: --profile's folder, else the dev build's own beside the default, else the default (null)", () => {
    const appData = "/appdata";
    expect(profileDir(parseArgs(["--profile=/tmp/p", "--dev"]), appData, posix.join)).toBe("/tmp/p");
    expect(profileDir(parseArgs(["--dev"]), appData, posix.join)).toBe("/appdata/Echo Strike (dev)");
    expect(profileDir(parseArgs([]), appData, posix.join)).toBeNull();
  });
});
