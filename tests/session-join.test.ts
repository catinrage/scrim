/**
 * The session joins a server (client/session/session.ts `join`; docs/plan
 * M8a): the real session and the real games it builds (the fake renderer, no
 * DOM), the game's own join (client/join/join.ts) and a real dedicated
 * server's match (server/dedicated.ts) — at the other end of a link that
 * delivers when the test says so, as a socket's messages come in a later turn.
 * From the menu and from the page's address; the server asked, its match
 * opened, the ready step as it shows; every way it can fail — nobody there,
 * refused, lost while it loads, lost while it is played — and the ways on.
 * (The joins here say which side they are for — "auto" —, so nobody is asked:
 * the team pick is tests/session-pick.test.ts.)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { createDebugApi } from "../src/client/debug";
import { registerDebug } from "../src/client/debug-ext";
import { joinServer, type JoinLink } from "../src/client/join/join";
import { netStatus, type NetStatus } from "../src/client/join/status";
import type { JoinPort, JoinView } from "../src/client/session/session";
import { loopback, type Loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import { CLOSE } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import { contentHash } from "../src/sim/content";
import { TICK_DT } from "../src/sim/types";
import { endSessions, headlessSession, manualRaf, type HeadlessSession, type ManualRaf } from "./session-fixtures";

type Wire = Loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>;

let raf: ManualRaf | null = null;
afterEach(() => {
  endSessions();
  raf?.restore();
  raf = null;
});

/** A dedicated server and the way a page joins it: over links whose deliveries wait for `flush`. */
function world(config: Readonly<Record<string, unknown>> = {}) {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line) });
  const links: Wire[] = [];
  const views: (JoinView | null)[] = [];
  const waits: (() => void)[] = [];
  /** Where the next link leads: the server, or nowhere (nobody answers there). */
  let reachable = true;
  const port: JoinPort = {
    join: (request, hear) =>
      joinServer(request, hear, {
        link: () => {
          const link: Wire = loopback({ deferred: true, copy: "json" });
          links.push(link);
          if (!reachable) return Object.assign(Object.create(link.client) as JoinLink, { connected: false });
          dedicated.open(link.server as DoorEnd, "test");
          return link.client;
        },
        later: (fn) => {
          waits.push(fn);
          return () => void waits.splice(waits.indexOf(fn), 1);
        },
        // (In step with a server the test steps: each state is shown as it arrives. A link that takes time keeps its
        // own: tests/net-socket-timing.test.ts.)
        timed: false,
      }),
    show: (view) => void views.push(view),
  };
  return {
    dedicated,
    sim: dedicated.match.sim,
    log,
    links,
    views,
    port,
    /** Everything on its way arrives, each way, until nothing is. */
    flush(): void {
      for (let i = 0; i < 8; i++) for (const link of links) link.flush();
    },
    /** `seconds` of the match: the server's ticks, each one arriving. */
    run(seconds: number): void {
      for (let t = 0; t < Math.round(seconds * 64); t++) {
        dedicated.advance(TICK_DT);
        for (const link of links) link.flush();
      }
    },
    set reachable(on: boolean) {
      reachable = on;
    },
    /** Time runs out on whatever was waited for (a server's answer). */
    timeOut(): void {
      for (const fn of waits.splice(0)) fn();
    },
  };
}

const view = (w: ReturnType<typeof world>): JoinView | null => w.views.at(-1) ?? null;
const SERVER = "my-host:4500";

/** A page on its main menu, able to join servers through `w`. */
function atMenu(w: ReturnType<typeof world>): HeadlessSession {
  const h = headlessSession({ menu: true, join: w.port });
  h.session.boot();
  expect(h.session.screen).toBe("menu");
  return h;
}

describe("joining from the menu", () => {
  test("the server is asked while the menu stands behind the join screen; its match is opened as any match, and the client is ready as it shows", () => {
    const w = world();
    const h = atMenu(w);
    h.session.join({ address: SERVER, name: "Ada", side: "auto" });
    expect([h.session.screen, h.session.connecting, h.session.server]).toEqual(["connecting", SERVER, SERVER]);
    expect(view(w)).toMatchObject({ kind: "connecting", address: SERVER });
    // The backdrop is still the world: nothing was made or ended, the menu did not leave, and nobody has the input.
    expect([h.games.length, h.menu!.left, h.curtain.labels.length, h.input.enabled]).toEqual([1, 0, 0, false]);
    expect(w.dedicated.match.clients).toBe(0);
    // The hello goes up, the server's comes down: its match is opened behind the curtain — and shown.
    w.flush();
    const game = h.session.game;
    expect([h.session.screen, h.games.length, h.menu!.left, view(w)]).toEqual(["playing", 2, 1, null]);
    expect(h.curtain.labels.at(-1)).toEqual({ title: "Dust Yard", note: "Team Deathmatch", mode: "tdm" });
    expect([game.remote, game.guest, game.backdrop, game.sim.state.mode.id, game.sim.map.data.def.id]).toEqual([true, true, false, "tdm", "dust-yard"]);
    // Shown, it said it was ready: the server put Ada in the match, and the next frame she is the player.
    expect([w.log.some((l) => l.startsWith('ready: "Ada"')), w.sim.state.soldiers.filter((s) => !s.isBot).map((s) => s.name)]).toEqual([true, ["Ada"]]);
    game.advance(0, false);
    const me = game.sim.soldier(game.localId)!;
    expect([me.name, me.isBot, game.homeId, game.controlsLive, h.input.enabled]).toEqual(["Ada", false, game.localId, true, true]);
    // The match goes on at the page as the server makes its ticks.
    w.run(1);
    game.advance(TICK_DT, false);
    expect(game.sim.state.tick).toBe(w.sim.state.tick);
    expect(w.sim.state.tick).toBeGreaterThanOrEqual(64);
    // A server's match is not the page's to start again or to change.
    h.session.restart();
    h.session.change({ mode: "dm" });
    expect([h.session.screen, h.games.length]).toEqual(["playing", 2]);
    // The way out is the menu: the game ends, its link with it, and the server gives the bot its place back (its body: Team Deathmatch's bots take a body that is left).
    h.session.leave();
    expect([h.session.screen, game.disposed, h.games.length, h.session.server]).toEqual(["menu", true, 3, null]);
    expect(w.dedicated.match.clients).toBe(0);
    expect(w.log.some((l) => l.startsWith('leave: "Ada"') && l.includes("has its body"))).toBe(true);
    expect(w.sim.state.soldiers.every((s) => s.isBot)).toBe(true);
  });

  test("by its address alone, as the console's connect asks: under the name the page remembers; disconnect leaves a server, and nothing else", () => {
    const w = world();
    const h = atMenu(w);
    // On no server: nothing to leave — the menu stays as it is.
    h.session.disconnect();
    expect([h.session.screen, h.games.length, h.menu!.left]).toEqual(["menu", 1, 0]);
    h.session.join(SERVER);
    expect([h.session.screen, h.session.server]).toEqual(["connecting", SERVER]);
    w.flush();
    expect([h.session.screen, h.session.game.remote]).toEqual(["playing", true]);
    // (Nobody said which side: the player is asked — tests/session-pick.test.ts — and says "auto".)
    h.session.pickSide(null);
    w.flush();
    // (The page's own port fills in the name it remembers: ui/shell/join-port.ts; this one sends none, and the server names the player.)
    expect(w.log.some((l) => l.startsWith('ready: "Player"'))).toBe(true);
    h.session.disconnect();
    expect([h.session.screen, h.session.server, w.dedicated.match.clients]).toEqual(["menu", null, 0]);
    // A match of the page's own is not a server's to disconnect from.
    h.session.play({ spawnProtection: 0 });
    expect(h.session.screen).toBe("playing");
    h.session.disconnect();
    expect([h.session.screen, h.session.game.remote]).toEqual(["playing", false]);
  });

  test("nobody answers: the failure screen over the menu, with the ways on — again, or back to the menu as it stood", () => {
    const w = world();
    const h = atMenu(w);
    w.reachable = false;
    h.session.join({ address: SERVER, side: "auto" });
    // The time a server has to answer runs out.
    w.timeOut();
    expect([h.session.screen, h.session.failed?.kind]).toEqual(["failed", "unreachable"]);
    const failed = view(w) as Extract<JoinView, { kind: "failed" }>;
    expect(failed).toMatchObject({ kind: "failed", address: SERVER, failure: { title: "No answer" } });
    expect(failed.failure.message).toContain(`Nobody answers at ${SERVER}`);
    expect(h.games.length).toBe(1);
    // Again: asked again. It answers this time.
    w.reachable = true;
    failed.retry();
    expect([h.session.screen, view(w)?.kind]).toEqual(["connecting", "connecting"]);
    w.flush();
    expect(h.session.screen).toBe("playing");
    // And from a failure, the menu: the very backdrop that stood behind, nothing made anew.
    const w2 = world();
    const h2 = atMenu(w2);
    w2.reachable = false;
    h2.session.join({ address: "nowhere" });
    w2.timeOut();
    (view(w2) as Extract<JoinView, { kind: "failed" }>).leave!();
    expect([h2.session.screen, h2.games.length, h2.menu!.left, view(w2), h2.input.enabled, h2.session.failed]).toEqual(["menu", 1, 0, null, true, null]);
  });

  test("giving up while the server is asked: the menu as it stood, and the server hears no more of it", () => {
    const w = world();
    const h = atMenu(w);
    h.session.join({ address: SERVER, side: "auto" });
    (view(w) as Extract<JoinView, { kind: "connecting" }>).cancel();
    expect([h.session.screen, view(w), h.games.length]).toEqual(["menu", null, 1]);
    w.flush();
    expect([w.dedicated.match.clients, h.session.screen]).toEqual([0, "menu"]);
  });

  test("an address that is none, a server that is full, a server of another map: each is said in the server's or the game's own words", () => {
    const w = world({ maxPlayers: 1 });
    const h = atMenu(w);
    h.session.join({ address: "two words" });
    w.timeOut();
    expect(h.session.failed).toMatchObject({ kind: "address", title: "Not an address" });
    // Full: someone holds the one seat.
    const holder = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>();
    w.dedicated.open(holder.server as DoorEnd, "holder");
    holder.client.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name: "Holder" });
    h.session.join({ address: SERVER, side: "auto" });
    w.flush();
    expect(h.session.failed).toEqual({ kind: "refused", title: "Server full", message: "The server is full." });
    expect(w.log.at(-1)).toBe("refused: test: full");
  });
});

describe("a page that opens with a server's address", () => {
  test("asks the server before any world is made, under its own loading screen; the match is its first world", () => {
    const w = world();
    const h = headlessSession({ menu: true, menuFirst: false, first: { join: { address: SERVER, name: "Ada", side: "auto" } }, join: w.port });
    h.session.boot();
    expect([h.session.screen, h.session.started, h.session.connecting, h.games.length]).toEqual(["connecting", false, SERVER, 0]);
    // (The page's loading screen says it: no join screen over it.)
    expect(w.views).toEqual([]);
    // The page's debug API is there before any world is: what the page says of its server is read through it (a test
    // run of the desktop app does: desktop/net-report.ts), and nothing in it asks for the game that is not there yet.
    const api = createDebugApi(() => h.session.game, undefined, h.session);
    const release = registerDebug("server", { status: () => netStatus(h.session) });
    const status = (api.ext.server as unknown as { status(): NetStatus }).status();
    release();
    expect([api.ready, api.screen, status.screen, status.server, status.you, status.bodies, status.failure]).toEqual([false, "connecting", "connecting", SERVER, -1, [], null]);
    h.session.boot();
    w.flush();
    expect([h.session.screen, h.session.started, h.ready, h.curtain.labels.length]).toEqual(["playing", true, [true], 0]);
    expect(h.session.game.remote).toBe(true);
    h.session.game.advance(0, false);
    expect(h.session.game.sim.soldier(h.session.game.localId)?.name).toBe("Ada");
  });

  test("the server is not there: the failure screen, and the menu is made when the player asks for it", () => {
    const w = world();
    w.reachable = false;
    const h = headlessSession({ menu: true, menuFirst: false, first: { join: { address: SERVER, side: "auto" } }, join: w.port });
    h.session.boot();
    w.timeOut();
    expect([h.session.screen, h.session.started, view(w)?.kind, h.fatal]).toEqual(["failed", false, "failed", []]);
    (view(w) as Extract<JoinView, { kind: "failed" }>).leave!();
    expect([h.session.screen, h.games.length, h.games[0]!.backdrop, h.ready, h.menu!.entered]).toEqual(["menu", 1, true, [true], 1]);
  });

  test("a page that joins none says so, and does not stop", () => {
    const h = headlessSession({ menu: true });
    h.session.boot();
    h.session.join({ address: SERVER, side: "auto" });
    expect([h.session.screen, h.session.failed?.message, h.fatal]).toEqual(["failed", "This page cannot join a server.", []]);
    h.session.leave();
    expect(h.session.screen).toBe("menu");
  });
});

describe("the server's match is lost", () => {
  test("while it is played: the failure screen over the match as it stood, its controls gone; the way on is the menu, made anew", () => {
    const w = world();
    const h = atMenu(w);
    h.session.join({ address: SERVER, name: "Ada", side: "auto" });
    w.flush();
    const game = h.session.game;
    game.advance(0, false);
    w.dedicated.close({ code: CLOSE.Away, reason: "The server is shutting down" });
    w.flush();
    expect([h.session.screen, h.session.failed]).toEqual(["failed", { kind: "closed", title: "Server closed", message: "The server is shutting down." }]);
    expect([game.disposed, game.controlsLive, h.input.enabled, h.games.length]).toEqual([false, false, false, 2]);
    // The frames go on: the picture stands.
    game.advance(TICK_DT, false);
    (view(w) as Extract<JoinView, { kind: "failed" }>).leave!();
    expect([h.session.screen, game.disposed, h.games.length, view(w)]).toEqual(["menu", true, 3, null]);
  });

  test("while it loads: what was being made of it never shows", () => {
    raf = manualRaf();
    const w = world();
    const h = headlessSession({ menu: true, join: w.port, manual: false });
    h.session.boot();
    for (let i = 0; i < 400 && h.session.screen !== "menu"; i++) raf.frames(1);
    expect(h.session.screen).toBe("menu");
    h.curtain.hold = true;
    h.session.join({ address: SERVER, side: "auto" });
    w.flush();
    // The server has answered; the curtain is coming down over the menu, and the match is not made yet.
    expect([h.session.screen, h.games.length]).toEqual(["loading", 1]);
    h.curtain.finish();
    expect(h.games.length).toBe(2);
    const made = h.games[1]!;
    // The link breaks before a frame of it was whole.
    w.links[0]!.server.close({ code: CLOSE.Broken, reason: "" });
    expect([h.session.screen, h.session.failed?.title, made.disposed, h.session.started]).toEqual(["failed", "Connection lost", true, false]);
    raf.frames(3);
    (view(w) as Extract<JoinView, { kind: "failed" }>).leave!();
    h.curtain.finish();
    for (let i = 0; i < 400 && h.session.screen !== "menu"; i++) raf.frames(1);
    expect([h.session.screen, h.session.game.backdrop]).toEqual(["menu", true]);
  });

  test("a match of the page's own goes on behind while a server is asked, and ends when its match is opened", () => {
    const w = world();
    const h = headlessSession({ menu: true, menuFirst: false, first: { mode: "tdm" }, join: w.port });
    h.session.boot();
    const local = h.session.game;
    expect([h.session.screen, local.remote]).toEqual(["playing", false]);
    h.session.join({ address: SERVER, side: "auto" });
    expect([h.session.screen, local.disposed, h.input.enabled]).toEqual(["connecting", false, false]);
    w.flush();
    expect([h.session.screen, local.disposed, h.session.game.remote]).toEqual(["playing", true, true]);
  });
});
