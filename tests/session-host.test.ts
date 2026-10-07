/**
 * The session hosts a game (docs/plan D2, M9; client/session/session.ts,
 * client/join/host.ts): the real session and the real games it builds (the
 * fake renderer, no DOM), a host port that "starts" a real dedicated
 * server's match as the desktop app's would (server/dedicated.ts, hosted) —
 * no process — and links that deliver when the test says so.
 *
 * The app is asked, the page joins what it started as its host and is asked
 * its side like anyone; the session knows the addresses to give; leaving
 * stops the server, and its guest is back at its menu, told the host ended
 * the game; a game that does not come up is said in the app's words.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import type { HostAnswer, HostSetup } from "../src/client/desktop-api";
import { HOST_ENDED, joinServer, type JoinFailure, type JoinRequest } from "../src/client/join/join";
import { giveAddresses, NO_HOST, type HostPort } from "../src/client/join/host";
import type { JoinPort, JoinView } from "../src/client/session/session";
import { loopback, type Loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import { CLOSE } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import { joinView } from "../src/ui/shell/join-screen";
import { endSessions, headlessSession, type HeadlessSession } from "./session-fixtures";

type Wire = Loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>;

afterEach(endSessions);

const SETUP: HostSetup = { mode: "tdm", map: "dust-yard", bots: [2, 2], difficulty: "normal", hour: 20, weather: "rain", maxPlayers: 4, port: 4477, name: "Ada's game" };
const TOKEN = "the-word-of-this-run";
const BYE = { code: CLOSE.HostEnded, reason: "The host ended the game" };

/** Let the promises a call started settle. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The app, as far as a page sees it: a host port that starts a real match (as the server program would), and pages that join it. */
function world(answer: (setup: HostSetup) => HostAnswer | null = () => null) {
  const log: string[] = [];
  const links: Wire[] = [];
  const started: HostSetup[] = [];
  const state = { dedicated: null as Dedicated | null, stops: 0, hold: null as (() => void) | null, held: false };
  const close = (): void => state.dedicated?.close(BYE);
  const host: HostPort = {
    start: (setup) => {
      started.push(setup);
      const said = answer(setup);
      if (said) return Promise.resolve(said);
      const made = configOf({ port: 0, logEvery: 0, seed: 5, hosted: true, adminToken: TOKEN, mode: setup.mode, map: setup.map, bots: setup.bots, maxPlayers: setup.maxPlayers, time: setup.hour, weather: setup.weather, name: setup.name });
      if (made.errors.length > 0) throw new Error(made.errors.join("; "));
      // (A hosted server ends when its host has left: server/main.ts.)
      state.dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), hostLeft: close });
      const up: HostAnswer = { ok: true, port: setup.port, addresses: ["192.168.1.20", "10.0.0.7"], token: TOKEN };
      // (Held: the test says when the app answers.)
      return state.held ? new Promise<HostAnswer>((resolve) => (state.hold = () => resolve(up))) : Promise.resolve(up);
    },
    stop: () => {
      state.stops++;
      close();
    },
  };
  /** A page on its menu; `hosts`: it can host (the desktop app's). */
  const page = (o: { hosts?: boolean } = {}) => {
    const views: (JoinView | null)[] = [];
    const requests: JoinRequest[] = [];
    const notices: JoinFailure[] = [];
    const port: JoinPort = {
      ...(o.hosts === false ? {} : { host }),
      join: (request, hear) => {
        requests.push(request);
        return joinServer(request, hear, {
          link: () => {
            const link: Wire = loopback({ deferred: true, copy: "wire" });
            links.push(link);
            state.dedicated!.open(link.server as DoorEnd, "test");
            return link.client;
          },
          later: () => () => {},
          timed: false,
        });
      },
      show: (view) => void views.push(view),
    };
    const h: HeadlessSession = headlessSession({ menu: true, join: port, notice: (what) => void notices.push(what) });
    h.session.boot();
    return Object.assign(h, { views, requests, notices, view: (): JoinView | null => views.at(-1) ?? null });
  };
  const flush = (): void => {
    for (let i = 0; i < 8; i++) for (const link of links) link.flush();
  };
  return { state, log, started, page, flush };
}

describe("hosting a game from the menu", () => {
  test("the app is asked to host; once the game is up the page joins it as its host, is asked its side, and knows the addresses to give", async () => {
    const w = world();
    const h = w.page();
    expect(h.session.play({ hosting: { setup: SETUP, name: "Ada" } })).toBe(true);
    expect([h.session.screen, h.view()?.kind, h.session.hosting, w.started]).toEqual(["connecting", "starting", null, [SETUP]]);
    expect(joinView(h.view(), 0)).toMatchObject({ note: "Host a game", title: "Starting", answers: [{ id: "cancel", label: "Cancel" }] });
    await settled();
    // The app answered: the page asks the game for its match on this machine's own address, with the word of this run.
    expect(h.requests).toEqual([{ address: "127.0.0.1:4477", name: "Ada", token: TOKEN, own: true }]);
    w.flush();
    const game = h.session.game;
    expect([h.session.screen, game.remote, game.guest, h.session.server]).toEqual(["playing", true, false, "127.0.0.1:4477"]);
    expect(h.session.hosting).toEqual({ port: 4477, addresses: ["192.168.1.20", "10.0.0.7"] });
    expect(giveAddresses(h.session.hosting!)).toEqual(["192.168.1.20:4477", "10.0.0.7:4477"]);
    // The host picks too.
    expect(h.view()?.kind).toBe("pick");
    h.session.pickSide(1);
    w.flush();
    game.advance(0, false);
    const sim = w.state.dedicated!.match.sim;
    expect([h.view(), sim.soldier(game.localId)?.team, sim.soldier(game.localId)?.name, game.controlsLive]).toEqual([null, 1, "Ada", true]);
    expect(w.log.some((l) => l.includes('"Ada" from test (client 1), the match\'s operator'))).toBe(true);
    // The host's own menu does not stop the match for whoever else plays: the game is everyone's.
    game.setPaused(true);
    w.flush();
    expect([game.paused, w.state.dedicated!.match.timeScale, game.controlsLive]).toEqual([true, 1, false]);
    const before = sim.state.tick;
    for (let t = 0; t < 8; t++) w.state.dedicated!.advance(1 / 64);
    expect(sim.state.tick).toBe(before + 8);
    game.setPaused(false);
    // The match is what was set up: its hour, its weather.
    expect([sim.state.env?.hour, (sim.state.env?.mix.rain ?? 0) > 0]).toEqual([20, true]);
    // The word of the run is the page's to say and nobody's to see.
    expect(JSON.stringify([h.views.map((v) => (v && "address" in v ? v.address : null)), h.session.server, w.log])).not.toContain(TOKEN);
  });

  test("a change of map from the host's console: the server is not stopped; the host joins it again as its host, on its side, and still hosts it", async () => {
    const w = world();
    const h = w.page();
    h.session.play({ hosting: { setup: SETUP, name: "Ada" } });
    await settled();
    w.flush();
    h.session.pickSide(1);
    w.flush();
    const first = h.session.game;
    const dedicated = w.state.dedicated!;
    // The host's console: the server's changelevel, as typed (client/console/server-lines.ts sends it so).
    first.admin!.run("changelevel dust-valley", () => {});
    w.flush();
    dedicated.advance(0);
    for (let i = 0; i < 4; i++) w.flush();
    const again = h.session.game;
    expect([w.state.stops, h.session.screen, again === first, again.sim.map.data.def.id, again.guest]).toEqual([0, "playing", false, "dust-valley", false]);
    expect(h.session.hosting).toEqual({ port: 4477, addresses: ["192.168.1.20", "10.0.0.7"] });
    const seat = dedicated.match.joined[0]!;
    expect([seat.operator, dedicated.match.sim.soldier(seat.soldier)?.team]).toEqual([true, 1]);
    // (Nobody was told the host ended it.)
    expect(w.log.some((l) => l.includes("closing"))).toBe(false);
    // Leaving still stops it.
    h.session.leave();
    expect(w.state.stops).toBe(1);
  }, 30_000);

  test("leaving the match stops the server: a guest is back at its own menu, told the host ended the game", async () => {
    const w = world();
    const host = w.page();
    host.session.play({ hosting: { setup: SETUP, name: "Ada" } });
    await settled();
    w.flush();
    host.session.pickSide(0);
    w.flush();
    // A friend joins by the address the host gave, and picks the same side.
    const guest = w.page({ hosts: false });
    guest.session.join({ address: giveAddresses(host.session.hosting!)[0]!, name: "Bo", side: 0 });
    w.flush();
    guest.session.game.advance(0, false);
    const sim = w.state.dedicated!.match.sim;
    expect([guest.session.screen, guest.session.game.guest, sim.soldier(guest.session.game.localId)?.team, guest.session.hosting]).toEqual(["playing", true, 0, null]);
    // The host leaves for its menu.
    host.session.leave();
    expect([host.session.screen, host.session.hosting, w.state.stops >= 1, w.state.dedicated!.match.ended]).toEqual(["menu", null, true, true]);
    w.flush();
    expect([guest.session.screen, guest.session.server, guest.view(), guest.session.failed]).toEqual(["menu", null, null, null]);
    expect([guest.notices, guest.session.noticed]).toEqual([[HOST_ENDED], HOST_ENDED]);
    expect(HOST_ENDED.title).toBe("The host ended the game");
    // (The failure screen never came up for it: there is nothing to try again.)
    expect(guest.views.some((v) => v?.kind === "failed")).toBe(false);
  });

  test("a game that does not come up is said in the app's words, with the ways on; again asks the app again", async () => {
    let taken = true;
    const w = world(() => (taken ? { ok: false, reason: "port", message: "Port 4477 is in use: another server, or another program, listens on it. Pick another port." } : null));
    const h = w.page();
    h.session.play({ hosting: { setup: SETUP } });
    await settled();
    const failed = h.view() as Extract<JoinView, { kind: "failed" }>;
    expect([h.session.screen, failed.kind, failed.hosting, failed.failure]).toEqual(["failed", "failed", true, { kind: "host", title: "Port in use", message: "Port 4477 is in use: another server, or another program, listens on it. Pick another port." }]);
    expect(joinView(failed, 0)).toMatchObject({ note: "Host a game", title: "Port in use", alarm: true });
    expect(h.games.length).toBe(1);
    taken = false;
    failed.retry();
    await settled();
    w.flush();
    expect([w.started.length, h.session.screen, h.session.hosting?.port]).toEqual([2, "playing", 4477]);
    // From a failure, the menu as it stood.
    const w2 = world(() => ({ ok: false, reason: "missing", message: "The server program is missing from this installation (scrim-server.exe). Install the game again." }));
    const h2 = w2.page();
    h2.session.play({ hosting: { setup: SETUP } });
    await settled();
    expect(h2.session.failed).toMatchObject({ kind: "host", title: "Cannot host" });
    (h2.view() as Extract<JoinView, { kind: "failed" }>).leave!();
    expect([h2.session.screen, h2.view(), h2.games.length]).toEqual(["menu", null, 1]);
  });

  test("giving up while it starts: the app is told to stop, and a game that came up all the same is joined by nobody", async () => {
    const w = world();
    w.state.held = true;
    const h = w.page();
    h.session.play({ hosting: { setup: SETUP } });
    (h.view() as Extract<JoinView, { kind: "starting" }>).cancel();
    expect([h.session.screen, h.view(), w.state.stops]).toEqual(["menu", null, 1]);
    w.state.hold!();
    await settled();
    w.flush();
    expect([h.session.screen, h.requests, h.session.hosting, h.games.length]).toEqual(["menu", [], null, 1]);
  });

  test("a page that cannot host says so, and does not stop", () => {
    const w = world();
    const h = w.page({ hosts: false });
    h.session.play({ hosting: { setup: SETUP } });
    expect([h.session.screen, h.session.failed, w.started, h.fatal]).toEqual(["failed", NO_HOST, [], []]);
    h.session.leave();
    expect(h.session.screen).toBe("menu");
  });
});
