/**
 * The shot harness's page opening (tools/scenarios/common.ts openGame /
 * waitForGame, used by tools/shot.ts and reopen): a page that never finishes
 * its shader build or shows a fatal error fails the run instead of letting a
 * scenario shoot black frames, a navigation waits for its commit (not for
 * `load`, which comes only after the shader build), and a ready page is
 * warmed up before the scenario gets it. Driven with a fake Page.
 */
import { describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { LOAD_TIMEOUT, openGame, reopen, reopenLive, waitForGame } from "../tools/scenarios/common";

interface FakeOptions {
  /** What the page's ready wait does: resolve (built), or reject with this error. */
  ready?: Error;
  /** The #fatal overlay's text ("" when hidden). */
  fatal?: string;
}

/** A Page with just what openGame touches; records the calls. */
function fakePage(opts: FakeOptions = {}, at = "http://localhost/?manual&map=dust-yard") {
  const calls = { goto: [] as { url: string; options: unknown }[], waits: [] as { expr: string; options: unknown }[], evaluated: [] as string[] };
  const page = {
    url: () => at,
    goto: async (url: string, options: unknown) => {
      calls.goto.push({ url, options });
      return null;
    },
    waitForFunction: async (expr: string, _arg: unknown, options: unknown) => {
      calls.waits.push({ expr, options });
      if (opts.ready) throw opts.ready;
      return null;
    },
    evaluate: async (expr: string) => {
      calls.evaluated.push(expr);
      if (expr.includes("getElementById('fatal')")) return opts.fatal ?? "";
      if (expr.includes("readPixels")) return 12;
      throw new Error(`unexpected evaluate: ${expr}`);
    },
  };
  return { page: page as unknown as Page, calls };
}

const warmedUp = (evaluated: readonly string[]): boolean => evaluated.some((e) => e.includes("readPixels"));

describe("shot harness: opening a page", () => {
  test("a shader build that never finishes fails the run, and nothing is drawn", async () => {
    const timeout = Object.assign(new Error(`page.waitForFunction: Timeout ${LOAD_TIMEOUT}ms exceeded.\ncall log`), { name: "TimeoutError" });
    const { page, calls } = fakePage({ ready: timeout });
    const err = await waitForGame(page).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(err?.message).toContain("the page never got its shaders built");
    expect(err?.message).toContain(`Timeout ${LOAD_TIMEOUT}ms exceeded`);
    expect(warmedUp(calls.evaluated)).toBe(false);
  });

  test("a fatal error on the page fails the run with its text", async () => {
    const { page, calls } = fakePage({ fatal: "[scene] fragment shader failed to compile" });
    const err = await waitForGame(page).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(err?.message).toContain("the page failed to start");
    expect(err?.message).toContain("[scene] fragment shader failed to compile");
    expect(warmedUp(calls.evaluated)).toBe(false);
  });

  test("a fatal error that broke the ready wait itself is reported as the fatal error", async () => {
    const { page } = fakePage({ ready: new Error("page.waitForFunction: Error: [scene] link failed"), fatal: "[scene] link failed" });
    const err = await waitForGame(page).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(err?.message).toContain("the page failed to start");
  });

  test("a ready page is warmed up (a frame drawn and read back) before the scenario gets it", async () => {
    const { page, calls } = fakePage();
    await waitForGame(page);
    expect(calls.waits).toHaveLength(1);
    expect(calls.waits[0]!.options).toMatchObject({ timeout: LOAD_TIMEOUT });
    expect(warmedUp(calls.evaluated)).toBe(true);
  });

  test("a navigation waits for its commit, not for load, with LOAD_TIMEOUT", async () => {
    const { page, calls } = fakePage();
    await openGame(page, "http://localhost/?manual&map=test-yard");
    expect(calls.goto).toEqual([{ url: "http://localhost/?manual&map=test-yard", options: { waitUntil: "commit", timeout: LOAD_TIMEOUT } }]);
    expect(warmedUp(calls.evaluated)).toBe(true);
  });
});

describe("shot harness: reopening", () => {
  const params = (url: string): Record<string, string> => Object.fromEntries(new URL(url).searchParams);

  test("reopen keeps the page's options (its map) and adds the scenario's", async () => {
    const { page, calls } = fakePage();
    await reopen(page, "bots=2v3&ai=1");
    expect(params(calls.goto[0]!.url)).toEqual({ manual: "", map: "dust-yard", bots: "2v3", ai: "1" });
  });

  test("reopenLive swaps ?manual for ?live and keeps the map", async () => {
    const { page, calls } = fakePage();
    await reopenLive(page, "ai=1&bots=3v3");
    expect(params(calls.goto[0]!.url)).toEqual({ map: "dust-yard", live: "", ai: "1", bots: "3v3" });
    expect(warmedUp(calls.evaluated)).toBe(true);
  });

  test("reopenLive leaves a page that is already live with those options (SHOT_LIVE=1 + SHOT_QUERY)", async () => {
    const { page, calls } = fakePage({}, "http://localhost/?live&map=dust-yard&ai=1&bots=3v3");
    await reopenLive(page, "ai=1&bots=3v3");
    expect(calls.goto).toHaveLength(0);
  });
});
