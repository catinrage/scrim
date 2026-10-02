/**
 * The team pick in the page (docs/plan M9; client/session/pick.ts, the
 * session that runs it, ui/shell/pick-screen.ts that prints it): the real
 * session and the real games it builds (the fake renderer, no DOM), the
 * game's own join and a real dedicated server's match — at the other end of
 * links that deliver when the test says so.
 *
 * A server's match shows and the player is asked which side to play for;
 * nobody is at the controls until it is seated; two pages that ask for the
 * same side play together; a side that is full is said in the server's
 * words; a free-for-all asks nothing; a join that names its side asks
 * nothing either — unless that side is not given.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { joinServer } from "../src/client/join/join";
import { netStatus } from "../src/client/join/status";
import type { PickView } from "../src/client/session/pick";
import type { JoinPort, JoinView } from "../src/client/session/session";
import { loopback, type Loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import { CLOSE } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import { friendly, teamStates, versus } from "../src/sim/teams/teams";
import { TICK_DT } from "../src/sim/types";
import { joinView } from "../src/ui/shell/join-screen";
import { PICK_TEXT, pickModal, pickOptions, pickStep } from "../src/ui/shell/pick-screen";
import { endSessions, headlessSession, type HeadlessSession } from "./session-fixtures";

type Wire = Loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>;

afterEach(endSessions);

const SERVER = "my-host:4500";

/** A dedicated server, and pages on their main menus that join it over links whose deliveries wait for `flush`. */
function world(config: Readonly<Record<string, unknown>> = {}) {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", maxPlayers: 4, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line) });
  const links: Wire[] = [];
  /** A page on its menu: its session, and what its join screen was last told to show. */
  const page = (): HeadlessSession & { view(): JoinView | null; pick(): PickView } => {
    const views: (JoinView | null)[] = [];
    const port: JoinPort = {
      join: (request, hear) =>
        joinServer(request, hear, {
          link: () => {
            const link: Wire = loopback({ deferred: true, copy: "wire" });
            links.push(link);
            dedicated.open(link.server as DoorEnd, "test");
            return link.client;
          },
          later: () => () => {},
          timed: false,
        }),
      show: (view) => void views.push(view),
    };
    const h = headlessSession({ menu: true, join: port });
    h.session.boot();
    const view = (): JoinView | null => views.at(-1) ?? null;
    return Object.assign(h, {
      view,
      pick: (): PickView => {
        const v = view();
        if (v?.kind !== "pick") throw new Error(`the join screen shows ${v?.kind ?? "nothing"}, not the pick`);
        return v;
      },
    });
  };
  const flush = (): void => {
    for (let i = 0; i < 8; i++) for (const link of links) link.flush();
  };
  return {
    dedicated,
    sim: dedicated.match.sim,
    log,
    links,
    page,
    flush,
    /** `seconds` of the match: the server's ticks, each one arriving. */
    run(seconds: number): void {
      for (let t = 0; t < Math.round(seconds * 64); t++) {
        dedicated.advance(TICK_DT);
        for (const link of links) link.flush();
      }
    },
  };
}

/** The side `h`'s player is on by the server's own roster (-1: it has no body there). */
const sideOf = (w: ReturnType<typeof world>, h: HeadlessSession): number => w.sim.soldier(h.session.game.localId)?.team ?? -1;

describe("the pick, as it is printed", () => {
  const teams = { teams: teamStates(["raiders", "taskforce"]), relations: versus(2) };
  const view = (over: Partial<PickView> = {}): PickView => ({
    kind: "pick",
    address: SERVER,
    teams,
    sides: [
      { team: 0, people: 2, bots: 1, seats: 3 },
      { team: 1, people: 0, bots: 3, seats: 3 },
    ],
    sided: true,
    refused: null,
    pending: false,
    choose: () => {},
    leave: () => {},
    ...over,
  });

  test("auto first, then each side under its name and colour, with the people and the bots on it", () => {
    expect(pickOptions(view())).toEqual([
      { side: null, title: "Auto", count: "The smaller side", color: null, full: false },
      { side: 0, title: "Raiders", count: "2 players · 1 bot", color: "#ff7556", full: false },
      { side: 1, title: "Task Force", count: "No players · 3 bots", color: "#7eaaff", full: false },
    ]);
    const said = pickModal(view(), 0);
    expect([said.note, said.title, said.text, said.answers.map((a) => a.id), said.alarm]).toEqual([`Join a server · ${SERVER}`, "Pick a side", PICK_TEXT, ["auto", "0", "1"], undefined]);
    // The join screen says it the same way (what a scenario reads of the page).
    expect(joinView(view(), 2)).toEqual(pickModal(view(), 2));
  });

  test("a side that is full says so and is passed over; what the server refused is said in its place", () => {
    const full = view({ sides: [{ team: 0, people: 3, bots: 0, seats: 3 }, { team: 1, people: 1, bots: 2, seats: 3 }], refused: "Raiders is full: 3 of 3 are playing for it. Pick another side." });
    const options = pickOptions(full);
    expect(options.map((o) => [o.count, o.full])).toEqual([["The smaller side", false], ["Full · 3 players", true], ["1 player · 2 bots", false]]);
    // (A tile's line is short enough for its tile: a k-label of twenty letters at most.)
    expect(options.every((o) => o.count.length <= 20)).toBe(true);
    expect([pickStep(options, 0, 1), pickStep(options, 2, -1), pickStep(options, 2, 1), pickStep(options, 0, -1)]).toEqual([2, 0, 2, 0]);
    expect(pickModal(full, 0)).toMatchObject({ text: "Raiders is full: 3 of 3 are playing for it. Pick another side.", alarm: true });
    // A match with no sides to pick: auto alone.
    expect(pickOptions(view({ sided: false, sides: [{ team: 0, people: 4, bots: 0, seats: 4 }] })).map((o) => o.title)).toEqual(["Auto"]);
  });
});

describe("joining a match that has sides", () => {
  test("the match shows and the player is asked: nobody is seated, nobody at the controls — then the side picked, and play", () => {
    const w = world();
    const h = w.page();
    h.session.join({ address: SERVER, name: "Ada" });
    w.flush();
    const game = h.session.game;
    // The server's match is on the screen; its server still waits for this client.
    expect([h.session.screen, game.remote, game.localId, game.controlsLive, h.input.enabled]).toEqual(["playing", true, -1, false, false]);
    const pick = h.pick();
    expect([pick.address, pick.sided, pick.refused, pick.pending, pick.leave !== null]).toEqual([SERVER, true, null, false, true]);
    expect(pick.sides).toEqual([
      { team: 0, people: 0, bots: 2, seats: 2 },
      { team: 1, people: 0, bots: 2, seats: 2 },
    ]);
    expect(netStatus(h.session).pick).toEqual({ sides: pick.sides, refused: null, pending: false });
    expect([w.dedicated.match.joined[0]!.waiting, w.sim.state.soldiers.every((s) => s.isBot), w.sim.state.tick]).toEqual([true, true, 0]);
    // Frames pass: it stays up, and nothing is asked of the server.
    game.advance(TICK_DT, false);
    expect([h.view()?.kind, w.log.some((l) => l.startsWith("ready:"))]).toEqual(["pick", false]);
    // Task Force.
    pick.choose(1);
    expect(h.pick().pending).toBe(true);
    w.flush();
    game.advance(0, false);
    expect([h.view(), h.session.picking, game.controlsLive, h.input.enabled, sideOf(w, h)]).toEqual([null, null, true, true, 1]);
    expect(w.log.at(-1)).toBe('ready: "Ada" (client 1) plays for Task Force, in Cobra\'s place; 1 playing');
    // And the match plays.
    w.run(0.5);
    game.advance(TICK_DT, false);
    expect(game.sim.state.tick).toBe(w.sim.state.tick);
  });

  test("two pages that ask for the same side play together: each holds the other's body, a friend's", () => {
    const w = world();
    const a = w.page();
    const b = w.page();
    a.session.join({ address: SERVER, name: "Ada" });
    b.session.join({ address: SERVER, name: "Bo" });
    w.flush();
    a.pick().choose(0);
    w.flush();
    // Bo's pick shows her on it before he chooses.
    b.session.game.advance(0, false);
    expect(b.pick().sides[0]).toEqual({ team: 0, people: 1, bots: 1, seats: 2 });
    b.pick().choose(0);
    w.flush();
    w.run(0.25);
    for (const h of [a, b]) h.session.game.advance(TICK_DT, false);
    expect([sideOf(w, a), sideOf(w, b)]).toEqual([0, 0]);
    for (const [me, other] of [[a, b], [b, a]] as const) {
      const game = me.session.game;
      const body = game.sim.soldier(other.session.game.localId)!;
      const truth = w.sim.soldier(other.session.game.localId)!;
      expect(friendly(game.sim.state, game.sim.soldier(game.localId)!, body)).toBe(true);
      expect([Math.abs(body.x - truth.x) < 0.01, Math.abs(body.y - truth.y) < 0.01]).toEqual([true, true]);
    }
  });

  test("a side that is full is said in the server's words, and the pick stays up for another", () => {
    const w = world({ bots: "1v1", maxPlayers: 2 });
    const a = w.page();
    const b = w.page();
    a.session.join({ address: SERVER, name: "Ada", side: 0 });
    b.session.join({ address: SERVER, name: "Bo" });
    w.flush();
    b.session.game.advance(0, false);
    b.pick().choose(0);
    w.flush();
    b.session.game.advance(0, false);
    const again = b.pick();
    expect([again.refused, again.pending, b.session.game.localId, b.session.game.controlsLive]).toEqual(["Raiders is full: 1 of 1 are playing for it. Pick another side.", false, -1, false]);
    again.choose(null);
    w.flush();
    for (const h of [a, b]) h.session.game.advance(0, false);
    expect([b.view(), sideOf(w, a), sideOf(w, b)]).toEqual([null, 0, 1]);
  });

  test("a join that names its side asks nothing — unless that side is not given: then the player is asked", () => {
    const w = world({ bots: "1v1", maxPlayers: 2 });
    const a = w.page();
    a.session.join({ address: SERVER, name: "Ada", side: 1 });
    w.flush();
    a.session.game.advance(0, false);
    expect([a.view(), sideOf(w, a), a.session.game.controlsLive]).toEqual([null, 1, true]);
    const b = w.page();
    b.session.join({ address: SERVER, name: "Bo", side: 1 });
    w.flush();
    // Its controls were its own while the server's word was on its way; the side refused, the pick takes them.
    b.session.game.advance(0, false);
    expect([b.pick().refused, b.session.game.controlsLive, b.input.enabled]).toEqual(["Task Force is full: 1 of 1 are playing for it. Pick another side.", false, false]);
    b.pick().choose(0);
    w.flush();
    b.session.game.advance(0, false);
    expect([b.view(), sideOf(w, b)]).toEqual([null, 0]);
  });

  test("a free-for-all has no sides: nobody is asked, as before", () => {
    const w = world({ mode: "dm", bots: "3" });
    const h = w.page();
    h.session.join({ address: SERVER, name: "Ada" });
    w.flush();
    h.session.game.advance(0, false);
    expect([h.view(), h.session.picking, h.session.game.controlsLive, w.sim.soldier(h.session.game.localId)?.name]).toEqual([null, null, true, "Ada"]);
  });

  test("leaving from the pick is the menu again, and the server keeps nothing of the client; a link lost under it says so in its place", () => {
    const w = world();
    const h = w.page();
    h.session.join({ address: SERVER, name: "Ada" });
    w.flush();
    h.pick().leave!();
    expect([h.session.screen, h.view(), h.session.picking, h.input.enabled]).toEqual(["menu", null, null, true]);
    w.flush();
    expect([w.dedicated.match.clients, w.sim.state.soldiers.every((s) => s.isBot)]).toEqual([0, true]);
    // Again — and this time the server goes while the player makes up its mind.
    h.session.join({ address: SERVER, name: "Ada" });
    w.flush();
    expect(h.view()?.kind).toBe("pick");
    w.dedicated.close({ code: CLOSE.Away, reason: "The server is shutting down" });
    w.flush();
    expect([h.session.screen, h.view()?.kind, h.session.picking]).toEqual(["failed", "failed", null]);
  });
});
