/**
 * A test run of an app that joined a server (desktop/net-report.ts): what it posts and what an answer may ask of it
 * — the move keys, held or let go, and nothing else —, and the scripts it runs in the page, which no type ties to the
 * game: these do.
 */
import { describe, expect, test } from "bun:test";
import { holdScript, NET_STATUS, netAnswer, netReport, netStatusOf } from "../desktop/net-report";

const read = (file: string): Promise<string> => Bun.file(new URL(`../${file}`, import.meta.url)).text();

describe("an app's report of the server it joined (desktop/net-report.ts)", () => {
  test("its scripts read the page's own debug API: the global the game publishes, the track the page registers, the debug API's hold", async () => {
    const main = await read("src/main.ts");
    const global = /window\.(__\w+) = createDebugApi\(/.exec(main)?.[1];
    expect(global).toBeDefined();
    expect(main).toContain('registerDebug("server", { status: ');
    expect(NET_STATUS).toContain(`window.${global}.ext.server`);
    expect(NET_STATUS).toContain("s.status()");
    expect(await read("src/client/debug.ts")).toContain("hold(command) {");
    expect(holdScript({ moveX: 1, moveY: 0 })).toBe(`window.${global} && window.${global}.hold({"moveX":1,"moveY":0})`);
    expect(holdScript(null)).toBe(`window.${global} && window.${global}.hold(null)`);
  });

  test("an answer asks for the move keys and for the end, and for nothing else whatever it holds", () => {
    expect(netAnswer({ hold: { moveX: 1, moveY: -0.5 } })).toEqual({ hold: { moveX: 1, moveY: -0.5 } });
    expect(netAnswer({ hold: null, end: true })).toEqual({ hold: null, end: true });
    // Out of range, not numbers, other fields: the keys within their range, nothing more.
    expect(netAnswer({ hold: { moveX: 40, moveY: "up", buttons: 255, code: "alert(1)" } })).toEqual({ hold: { moveX: 1, moveY: 0 } });
    expect(holdScript({ moveX: 40, moveY: Number.NaN })).toContain('{"moveX":1,"moveY":0}');
    for (const nothing of [null, undefined, "ok", 7, { end: "yes" }, { hold: "east" }, []]) expect(netAnswer(nothing)).toEqual({});
  });

  test("what the page says is taken as JSON, or as nothing", () => {
    expect(netStatusOf('{"screen":"playing","you":3}')).toEqual({ screen: "playing", you: 3 });
    for (const nothing of [null, undefined, 4, "not json", "7", "null"]) expect(netStatusOf(nothing)).toBeNull();
  });

  test("it posts what the page says until an answer says enough, holding the keys each answer names and letting go at the end", async () => {
    const ran: string[] = [];
    const posted: Record<string, unknown>[] = [];
    const answers: unknown[] = [null, { hold: { moveX: 1, moveY: 0 } }, { hold: { moveX: 1, moveY: 0 } }, "ok", { hold: null }, { hold: { moveX: 0, moveY: -1 } }, { end: true }];
    const page = (code: string): Promise<unknown> => {
      if (code === NET_STATUS) return Promise.resolve(JSON.stringify({ screen: "playing", you: posted.length }));
      ran.push(code);
      return Promise.resolve(undefined);
    };
    await netReport(
      page,
      (body) => {
        posted.push(body);
        return Promise.resolve(answers.shift());
      },
      30,
      () => false,
    );
    expect(posted.map((p) => [p.stage, (p.status as { you: number }).you])).toEqual([0, 1, 2, 3, 4, 5, 6].map((n) => ["net", n]));
    expect(posted.every((p) => typeof p.at === "number")).toBe(true);
    // Held once for as long as the answers name the same keys; let go when told; held again; let go as it ends.
    expect(ran).toEqual([holdScript({ moveX: 1, moveY: 0 }), holdScript(null), holdScript({ moveX: 0, moveY: -1 }), holdScript(null)]);
  });

  test("a window that is gone is asked nothing more", async () => {
    let asked = 0;
    await netReport(
      () => Promise.resolve(null),
      () => {
        asked++;
        return Promise.resolve({ hold: { moveX: 1, moveY: 0 } });
      },
      30,
      () => asked >= 2,
    );
    expect(asked).toBe(2);
  });
});
