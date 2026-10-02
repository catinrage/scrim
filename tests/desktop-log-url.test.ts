/**
 * A page's address as the desktop app's log holds it (desktop/log-url.ts;
 * docs/plan track S): whole but for a server's admin token (`?admin=`,
 * src/client/url-options.ts) — a secret a log does not keep.
 */
import { describe, expect, test } from "bun:test";
import { urlForLog } from "../desktop/log-url";
import { optionsFromQuery } from "../src/client/url-options";

describe("a page's address in the app's log", () => {
  test("is the address as it is, but for the admin token: its value is not written", () => {
    for (const plain of ["app://scrim/", "app://scrim/?menu=0", "http://localhost:4433/?map=dust-yard&mode=tdm&bots=3", "app://scrim/__settings", "http://localhost:4433/?administrator=1&name=admin"]) expect(urlForLog(plain)).toBe(plain);
    expect(urlForLog("app://scrim/?join=10.0.0.5:4477&admin=open%20sesame&name=Ada")).toBe("app://scrim/?join=10.0.0.5:4477&admin=…&name=Ada");
    expect(urlForLog("http://localhost:4433/?admin=s3cret")).toBe("http://localhost:4433/?admin=…");
    expect(urlForLog("app://scrim/?join=h&ADMIN=s3cret#admin=also")).toBe("app://scrim/?join=h&ADMIN=…#admin=also");
    expect(urlForLog("app://scrim/?admin=a&x=1&admin=b")).toBe("app://scrim/?admin=…&x=1&admin=…");
  });

  test("the option it hides is the one the page reads the token from", () => {
    const url = "app://scrim/?join=10.0.0.5:4477&admin=open-sesame";
    expect(optionsFromQuery(new URL(url).searchParams).join).toEqual({ address: "10.0.0.5:4477", token: "open-sesame" });
    expect(urlForLog(url)).not.toContain("open-sesame");
  });
});
