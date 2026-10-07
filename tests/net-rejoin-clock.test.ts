/**
 * A match's link judged on the page's own clock (client/join/join.ts): a server that says nothing for `SILENT_MS` has
 * lost its link — let go as stale, and the client comes back with its seat's word — and a try to come back that is not
 * answered in `ATTEMPT_WAIT_MS` is given up, and another made. Both are counted on the page's waking time: a stretch
 * the page stood still between two looks (a program built, a tab hidden, a backend that draws slowly) counts a second
 * at most — what came meanwhile is heard first —, yet a page that is slow all along still finds a silent server out.
 *
 * The real `Dedicated` behind loopback links whose every message goes through the wire's bytes; the page's waits and
 * clock are the test's: it wakes when the test says, its due waits first, then what was sent to it meanwhile.
 */
import { describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { ATTEMPT_WAIT_MS, joinServer, SILENT_MS, type JoinFailure, type JoinedMatch, type JoinLink } from "../src/client/join/join";
import type { OpenedMatch } from "../src/client/listen";
import type { ReplicaDriver } from "../src/client/replica-driver";
import type { Lane } from "../src/net/link";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { TICK_DT } from "../src/sim/types";
import { testDice } from "./holding-fixtures";

type Up = ClientMessage | JoinMessage;
type Down = ServerMessage | RefusedMessage;

const TICK_MS = TICK_DT * 1000;

/** A link the page made: whether the server's words on it are lost (the line is down that way), and how it closed. */
interface PageLink {
  deaf: boolean;
  /** The server was never let at it (the line was down as it opened: tools/scenarios/served.ts `down`). */
  readonly reached: boolean;
  closed: number | null;
}

/** A dedicated server (Team Deathmatch, one a side) and a page that joined it as Ada and plays. */
function joined() {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "1v1", maxPlayers: 2, idle: "run", rules: { botsAi: false } });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  let now = 0;
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), random: testDice(), now: () => now });
  const timers: { at: number; fn: () => void; off: boolean }[] = [];
  const later = (fn: () => void, ms: number): (() => void) => {
    const t = { at: now + ms, fn, off: false };
    timers.push(t);
    return () => void (t.off = true);
  };
  /** The page's waits that are due, the earliest first (one a wait sets for later is not due yet). */
  const due = (): void => {
    for (;;) {
      const next = timers.filter((t) => !t.off && t.at <= now).sort((a, b) => a.at - b.at)[0];
      if (!next) return;
      next.off = true;
      next.fn();
    }
  };
  /** Between two of the page's wakes: what the server sends waits for the next. */
  let stood = false;
  const waiting: (() => void)[] = [];
  const links: PageLink[] = [];
  /** While true, a link the page opens reaches nobody: its hello is never answered. */
  let down = false;
  const link = (): JoinLink => {
    const pair = loopback<Up, Down>({ copy: "wire" });
    const mine: PageLink = { deaf: false, reached: !down, closed: null };
    links.push(mine);
    const end = pair.client;
    let handler: ((m: Down, lane: Lane) => void) | null = null;
    end.receive((m, lane) => {
      if (mine.deaf) return;
      if (stood) waiting.push(() => handler?.(m, lane));
      else handler?.(m, lane);
    });
    end.onClose((why) => void (mine.closed = why.code));
    if (mine.reached) dedicated.open(pair.server as DoorEnd, "10.0.0.1 (test)", "10.0.0.1");
    return {
      get open() {
        return end.open;
      },
      send: (m, lane) => end.send(m, lane),
      receive: (h) => void (handler = h),
      onClose: (h) => end.onClose(h),
      close: (why) => end.close(why),
    };
  };
  let match: JoinedMatch | null = null;
  let failed: JoinFailure | null = null;
  joinServer({ address: "my-host:4500", name: "Ada" }, { joined: (m) => void (match = m), failed: (why) => void (failed = why) }, { link, later, now: () => now, timed: false, retryMs: 1000 });
  due();
  const opened = match as JoinedMatch | null;
  if (!opened) throw new Error(`not joined: ${(failed as JoinFailure | null)?.message ?? "no answer"}`);
  // (No game: the recipe a game would hand its opener is nothing to a server elsewhere.)
  const driver = (opened.open as () => OpenedMatch)().driver as ReplicaDriver;

  /**
   * `ms` of time: the server ticks all along; the page wakes every `frame` ms — its due waits first, then what it was
   * sent meanwhile, then its driver's frame — and stands still between.
   */
  const pass = (ms: number, frame = TICK_MS): void => {
    const until = now + ms;
    while (now < until) {
      const wake = Math.min(until, now + frame);
      stood = true;
      while (now < wake) {
        now = Math.min(wake, now + TICK_MS);
        dedicated.advance(TICK_DT);
      }
      stood = false;
      due();
      for (const heard of waiting.splice(0)) heard();
      if (driver.linked) driver.advance(frame / 1000, () => new Map());
    }
  };
  driver.enter();
  pass(1000);
  return {
    dedicated,
    log,
    driver,
    links,
    pass,
    get failed() {
      return failed as JoinFailure | null;
    },
    set down(v: boolean) {
      down = v;
    },
  };
}

describe("a match's link judged on the page's own clock", () => {
  test("a server that says nothing for SILENT_MS: its link let go as stale, and the client back with its word on another — the same soldier", () => {
    const p = joined();
    const id = p.driver.you;
    expect([id >= 0, p.driver.hold > 0, p.links.length]).toEqual([true, true, 1]);
    // The line goes down toward the page, and only that way: the server speaks, nothing of it arrives.
    p.links[0]!.deaf = true;
    p.pass(SILENT_MS - 1000);
    expect([p.links.length, p.links[0]!.closed, p.driver.trouble()?.phase]).toEqual([1, null, "quiet"]);
    p.pass(1500);
    expect([p.links[0]!.closed, p.links.length, p.driver.resumes, p.driver.you, p.failed]).toEqual([4011, 2, 1, id, null]);
    expect([p.log.some((l) => l.startsWith('away: "Ada"')), p.log.some((l) => l.startsWith('back: "Ada"'))]).toEqual([true, true]);
    p.pass(500);
    expect([p.driver.trouble(), p.dedicated.match.sim.soldier(id)?.isBot]).toEqual([null, false]);
  });

  test("a stretch the page stood still counts a second at most: what came meanwhile is heard, and the link is kept", () => {
    const p = joined();
    // Longer than the client's SILENT_MS, shorter than the server's: the server speaks all along, and its words wait.
    p.pass(SILENT_MS + 1000, SILENT_MS + 1000);
    p.pass(2000);
    expect([p.links.length, p.links[0]!.closed, p.driver.resumes, p.driver.trouble(), p.failed]).toEqual([1, null, 0, null, null]);
  });

  test("a page slow all along (a frame every two seconds) keeps a link that speaks, finds a silent server out, and comes back", () => {
    const p = joined();
    const id = p.driver.you;
    // The server speaks all along; what it says is heard after each look (the worst order a page's waits may run in).
    p.pass(3 * SILENT_MS, 2000);
    expect([p.links.length, p.links[0]!.closed, p.driver.resumes]).toEqual([1, null, 0]);
    p.links[0]!.deaf = true;
    // Each look counts a second of the silence at most: twelve looks of a page that wakes every two seconds is short of it.
    p.pass(2 * (SILENT_MS - 2000), 2000);
    expect([p.links[0]!.closed, p.driver.resumes]).toEqual([null, 0]);
    p.pass(8000, 2000);
    expect([p.links[0]!.closed, p.driver.resumes, p.driver.you, p.failed]).toEqual([4011, 1, id, null]);
  });

  test("a try to come back that nobody answers is given up on the page's waking time — a slow page's too — and another made; the line up, the seat is had again", () => {
    for (const frame of [TICK_MS, 3000]) {
      const p = joined();
      const id = p.driver.you;
      // The line goes down both ways: the match's link is lost, and every try opens on nobody.
      p.down = true;
      p.links[0]!.deaf = true;
      p.pass(2 * SILENT_MS * Math.max(1, frame / 1000), frame);
      const tries = p.links.slice(1);
      expect([frame, p.links[0]!.closed, tries.length >= 1, tries.every((t) => !t.reached)]).toEqual([frame, 4011, true, true]);
      // On the page's waking time: a try is given up after ATTEMPT_WAIT_MS, as stale (the server may hold the seat for it).
      const before = p.links.length;
      p.pass(Math.max(1, frame / 1000) * (ATTEMPT_WAIT_MS + 1000) + frame, frame);
      expect([frame, p.links.length > before, p.links.slice(1, -1).every((t) => t.closed === 4011)]).toEqual([frame, true, true]);
      expect(p.driver.trouble()?.phase).toBe("lost");
      // Up again: the next try is answered, and the seat is the page's again.
      p.down = false;
      p.pass(Math.max(1, frame / 1000) * (ATTEMPT_WAIT_MS + 2000) + 2 * frame, frame);
      expect([frame, p.driver.resumes, p.driver.you, p.driver.trouble(), p.failed]).toEqual([frame, 1, id, null, null]);
    }
  });
});
