/**
 * A dedicated server and its clients on real sockets of this machine
 * (docs/plan M8a; server/dedicated.ts behind server/ws-host.ts, the game's
 * own join and replica driver in headless clients: tools/net-client.ts):
 *
 * - two clients through a minute of team deathmatch — each replica is what
 *   the server's filter gives its seat, at every state; one's movement
 *   reaches the other;
 * - joining late and leaving; a hello refused; the ready step; a sandbox
 *   action refused;
 * - a hidden enemy never crosses the wire (what is sent is read off the
 *   socket itself).
 *
 * The server has no clock here: each tick is made by the test, in step with
 * its clients (tests/net-fixtures.ts `round`), so a run is the same on a
 * machine of any speed.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { PROTOCOL, type HelloMessage, type JoinMessage, type RefusedMessage, type ServerMessage, type StateMessage } from "../src/net/protocol";
import { dictionary, dictionaryOf, newSession, Wire } from "../src/net/wire";
import { CLOSE, decodeFrame, encodeFrame } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import { MatchServer } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { idleCommand } from "../src/sim/command";
import { contentHash } from "../src/sim/content";
import { hashValue } from "../src/sim/hash";
import { interestFilter, rosterOf } from "../src/sim/interest";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { HeadlessClient, JoinError, wander, type BotScript } from "../tools/net-client";
import { EAST, NEAR, VIEW_YARD, WEST } from "./interest-fixtures";
import { round, settle, stopHosts, testHost, testServer, until, type TestServer } from "./net-fixtures";
import { addAt } from "./sim-fixtures";

const clients: HeadlessClient[] = [];

afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  stopHosts();
});

/** A client joined to `s` as `name`, and — `enter` — ready and in the match. */
async function joined(s: TestServer, name: string, enter = true, token?: string): Promise<HeadlessClient> {
  // (In step: the test makes the server's ticks and the clients' by hand, and each state is shown as it arrives.)
  const c = await HeadlessClient.join(s.url, name, { env: { timed: false }, ...(token ? { token } : {}) });
  clients.push(c);
  if (enter) {
    c.enter();
    await until(() => c.you >= 0, `${name}'s seat`);
  }
  return c;
}

/** Is `c`'s replica what the server's filter gives its seat now? */
// (What the server holds that the client has: its seat's share, others' bodies at their precision — server/match-server.ts.)
const same = (s: TestServer, c: HeadlessClient): boolean => hashValue(c.sim.state) === hashValue(s.dedicated.match.heldBy(s.seat(c.name)));

describe("two clients on a server", () => {
  test("a minute of team deathmatch: each replica is its seat's share at every state, and one's movement reaches the other", async () => {
    const s = testServer({ bots: "3v3", maxPlayers: 4 });
    const a = await joined(s, "Ada");
    const b = await joined(s, "Bo");
    const sim = s.dedicated.match.sim;
    expect([sim.soldier(a.you)!.team, sim.soldier(b.you)!.team]).toEqual([0, 1]);
    expect([a.sim.state.mode.id, a.sim.map.data.def.id, a.match.server?.name]).toEqual(["tdm", "dust-yard", "Scrim server"]);
    const plays: [HeadlessClient, BotScript][] = [
      [a, wander(1)],
      [b, wander(2)],
    ];
    const wrong: string[] = [];
    /** Where Bo's replica held Ada's body, and whether that was where the server had her. */
    const seen: { x: number; y: number }[] = [];
    let moved = 0;
    const from = { x: sim.soldier(a.you)!.x, y: sim.soldier(a.you)!.y };
    const TICKS = 64 * 60;
    for (let t = 0; t < TICKS; t++) {
      await round(s, plays);
      for (const [c] of plays) if (!same(s, c)) wrong.push(`${c.name} at tick ${sim.state.tick}`);
      const truth = sim.soldier(a.you)!;
      moved = Math.max(moved, Math.hypot(truth.x - from.x, truth.y - from.y));
      const hers = b.sim.soldier(a.you);
      if (hers) {
        // (Another's body travels at its place's precision — sim/field-precision.ts: half a step of 1⁄256 m either way.)
        if (Math.abs(hers.x - truth.x) > 0.5 / 256 || Math.abs(hers.y - truth.y) > 0.5 / 256) wrong.push(`Ada in Bo's replica at tick ${sim.state.tick}`);
        seen.push({ x: hers.x, y: hers.y });
      }
    }
    expect(wrong).toEqual([]);
    expect(sim.state.tick).toBe(TICKS);
    // Ada's commands were the server's to take, tick for tick: she went somewhere, and was never left holding her last.
    expect(moved).toBeGreaterThan(5);
    expect([s.dedicated.match.commandsOf(s.seat("Ada"))!.held, s.dedicated.match.commandsOf(s.seat("Bo"))!.held]).toEqual([0, 0]);
    // Bo is her enemy: he knows her body only while he or his side perceives her — often, in a minute on the yard —
    // and then where the server has her; and she was not standing still.
    expect(seen.length).toBeGreaterThan(64);
    expect(seen.length).toBeLessThan(TICKS);
    const xs = seen.map((p) => p.x);
    const ys = seen.map((p) => p.y);
    expect(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))).toBeGreaterThan(3);
    // The fight was a fight: somebody scored.
    expect(sim.state.teams.reduce((n, team) => n + team.score, 0)).toBeGreaterThan(0);
    expect(s.log.some((l) => l.includes('ready: "Ada"'))).toBe(true);
  }, 120_000);

  test("one joins late, at its mode's spawn, and leaves again: the others' rosters show it come and go, and the bot it replaced has its body", async () => {
    const s = testServer({ bots: "2v2", maxPlayers: 3 });
    const a = await joined(s, "Ada");
    const sim = s.dedicated.match.sim;
    const humans = (c: HeadlessClient): string[] => rosterOf(c.sim.state).filter((r) => !r.isBot).map((r) => r.name);
    for (let t = 0; t < 100; t++) await round(s, [[a, wander(3)]]);
    const bots = sim.state.soldiers.filter((x) => x.isBot).map((x) => x.name);
    const late = await joined(s, "Late");
    await round(s, [[a], [late]]);
    const body = sim.soldier(late.you)!;
    // In at a spawn of its side (the other side: Ada plays for the first), alive, protected as every spawn is.
    expect([body.team, body.alive, body.spawnGuard > 0, sim.state.tick]).toEqual([1, true, true, 101]);
    expect(sim.map.data.spawns.some((p) => Math.hypot(p.x - body.x, p.y - body.y) < 3)).toBe(true);
    expect([humans(a), humans(late)]).toEqual([["Ada", "Late"], ["Ada", "Late"]]);
    expect([same(s, a), same(s, late)]).toEqual([true, true]);
    for (let t = 0; t < 30; t++) await round(s, [[a, wander(3)], [late, wander(4)]]);
    expect([same(s, a), same(s, late)]).toEqual([true, true]);
    late.leave();
    await until(() => s.dedicated.match.clients === 1, "the server to hear it leave");
    await round(s, [[a]]);
    expect(humans(a)).toEqual(["Ada"]);
    expect(sim.state.soldiers.filter((x) => x.isBot).map((x) => x.name).sort()).toEqual([...bots].sort());
    expect(same(s, a)).toBe(true);
    expect(s.log.filter((l) => l.startsWith("leave:"))).toHaveLength(1);
    // (Team Deathmatch: the bot whose place it took has its body from now on, where it stands — the sides stay even.)
    expect(s.log.find((l) => l.startsWith("leave:"))).toContain("has its body");
    expect([sim.soldier(body.id) === body, body.isBot, bots.includes(body.name)]).toEqual([true, true, true]);
    // A fourth has no room while three may be connected … and has, once one has gone.
    const b = await joined(s, "Bo");
    const c = await joined(s, "Cy", false);
    await expect(HeadlessClient.join(s.url, "Di")).rejects.toMatchObject({ failure: { kind: "refused", title: "Server full", message: "The server is full." } });
    c.leave();
    await until(() => s.dedicated.match.clients === 2, "room again");
    const d = await joined(s, "Di");
    expect([b.you >= 0, d.you >= 0]).toEqual([true, true]);
  }, 60_000);
});

describe("the door, over a socket", () => {
  /** A raw socket's first messages from the server and its close, after saying `first`. */
  async function knock(s: TestServer, first: unknown): Promise<{ got: unknown[]; code: number }> {
    const ws = new WebSocket(s.url);
    ws.binaryType = "arraybuffer";
    const got: unknown[] = [];
    let code = -1;
    ws.addEventListener("message", (e) => void got.push(decodeFrame(e.data).message));
    ws.addEventListener("close", (e) => (code = e.code));
    await until(() => ws.readyState === WebSocket.OPEN, "the socket");
    ws.send(typeof first === "string" ? first : first instanceof Uint8Array ? new Uint8Array(first) : encodeFrame(first, "reliable"));
    await until(() => code >= 0, "the close");
    return { got, code };
  }
  const hello = (over: Partial<JoinMessage> = {}): JoinMessage => ({ t: "hello", protocol: PROTOCOL, content: contentHash(), name: "Raw", ...over });

  test("a hello of another version is refused with words a player can read, and the socket closed", async () => {
    const s = testServer();
    const protocol = await knock(s, hello({ protocol: PROTOCOL + 1 }));
    expect(protocol.code).toBe(CLOSE.Refused);
    expect(protocol.got).toHaveLength(1);
    expect(protocol.got[0]).toMatchObject({ t: "refused", reason: "protocol" });
    expect((protocol.got[0] as RefusedMessage).message).toContain("different versions");
    const content = await knock(s, hello({ content: 1 }));
    expect([content.code, (content.got[0] as RefusedMessage).reason]).toEqual([CLOSE.Refused, "content"]);
    const nothing = await knock(s, { t: "cmd", tick: 1, commands: [] });
    expect([nothing.code, (nothing.got[0] as RefusedMessage).reason]).toEqual([CLOSE.Refused, "hello"]);
    expect((await knock(s, "not a frame")).code).toBe(CLOSE.Malformed);
    expect((await knock(s, new Uint8Array([0x72, 0xff, 0xff, 0xff]))).code).toBe(CLOSE.Malformed);
    expect([s.dedicated.match.clients, s.log.filter((l) => l.startsWith("refused:")).length]).toEqual([0, 3]);
    // A game of another build — its wire's dictionary is another: its hello says so before anything else — is told so
    // in words any build can read, and nothing of its hello is read.
    const theirs = new Wire(dictionaryOf([...dictionary().words, "a field this server does not have"]));
    const build = await knock(s, new Uint8Array([0x72, ...theirs.pack(hello())]));
    expect(build.code).toBe(CLOSE.Refused);
    expect(build.got[0]).toMatchObject({ t: "refused", reason: "protocol" });
    expect((build.got[0] as RefusedMessage).message).toContain("another build of the game");
    expect(s.dedicated.match.clients).toBe(0);
    // And the game's own join tells its player the same: a server of another version says so itself.
    const fake = testHost({
      onLink: (end) => {
        end.send({ t: "refused", reason: "content", message: "The server and your game hold different content." });
        end.close({ code: CLOSE.Refused, reason: "content" });
      },
    });
    await expect(HeadlessClient.join(fake.url, "Ada")).rejects.toMatchObject({ failure: { kind: "version", title: "Different version", message: "The server and your game hold different content." } });
  });

  test("nobody there, a server that goes away, a server that plays a map this game has not: each is said", async () => {
    const gone = testHost();
    gone.host.stop();
    await settle();
    await expect(HeadlessClient.join(gone.url, "Ada")).rejects.toMatchObject({ failure: { kind: "unreachable", title: "No answer" } });
    await expect(HeadlessClient.join("not an address", "Ada")).rejects.toMatchObject({ failure: { kind: "address" } });
    // A map this game does not have (the game's registry is asked: a test's own list has it not).
    const s = testServer();
    const err = await HeadlessClient.join(s.url, "Ada", { env: { maps: [] } }).then(
      () => null,
      (e: unknown) => e as JoinError,
    );
    expect(err!.failure).toMatchObject({ kind: "version", title: "Different version" });
    expect(err!.failure.message).toContain('"dust-yard", a map this game does not have');
    await until(() => s.dedicated.match.clients === 0, "the refused client to be gone");
    // The server shuts down under a client that plays: it is told why.
    const a = await joined(s, "Ada");
    s.dedicated.close({ code: CLOSE.Away, reason: "The server is shutting down" });
    await until(() => a.lost !== null, "the client to hear of it");
    expect(a.lost).toEqual({ kind: "closed", title: "Server closed", message: "The server is shutting down." });
  });

  test("the admin token makes a client the match's operator; without it a sandbox action is refused on the server", async () => {
    const s = testServer({ adminToken: "sesame", bots: "1v1" });
    const guest = await joined(s, "Guest");
    const admin = await joined(s, "Admin", true, "sesame");
    expect([guest.driver.operator, admin.driver.operator]).toEqual([false, true]);
    const before = s.dedicated.match.sim.stateHash();
    const answers: unknown[] = [];
    guest.driver.request!({ type: "give", id: guest.you, item: "scattergun" }, (r) => void answers.push(["guest give", r]));
    guest.driver.request!({ type: "setRules", rules: { godMode: true } }, (r) => void answers.push(["guest rules", r]));
    guest.driver.request!({ type: "debug", op: "kit.arm", args: [guest.you, "scattergun", null] }, (r) => void answers.push(["guest debug", r]));
    // (Not known as the call returns: a server elsewhere answers later.)
    expect(answers).toEqual([]);
    await until(() => answers.length === 3, "the guest's answers");
    expect(answers).toEqual([
      ["guest give", false],
      ["guest rules", false],
      ["guest debug", undefined],
    ]);
    expect([s.dedicated.match.sim.stateHash(), s.dedicated.match.sim.rules.godMode]).toEqual([before, false]);
    // Pause is not a guest's either.
    guest.driver.timeScale = 0;
    await round(s, [[guest], [admin]]);
    expect(s.dedicated.match.timeScale).toBe(1);
    // The operator's are taken — and what they did is in everyone's state.
    admin.driver.request!({ type: "give", id: admin.you, item: "scattergun" }, (r) => void answers.push(["admin give", r]));
    await until(() => answers.length === 4, "the operator's answer");
    expect(answers[3]).toEqual(["admin give", true]);
    expect(admin.me!.items.some((i) => i.def === "scattergun")).toBe(true);
    admin.driver.timeScale = 0.5;
    await until(() => guest.driver.timeScale === 0.5, "the pace at the guest");
    expect(s.dedicated.match.timeScale).toBe(0.5);
  });
});

describe("the ready step, over a socket", () => {
  test("a client that is still loading has no body in the match: nobody can hurt it, and it is told nothing", async () => {
    // (A server told to run on with nobody playing: the fight it is not in is the bots' own.)
    const s = testServer({ bots: "3v3", idle: "run" });
    const sim = s.dedicated.match.sim;
    const loading = await joined(s, "Slow", false);
    // What it was sent: the match as anyone may know it. Nobody's body is in it.
    expect([loading.you, loading.sim.state.soldiers.length, rosterOf(loading.sim.state).length]).toEqual([-1, 0, 6]);
    const seat = s.seat("Slow");
    const got = s.host.traffic.sent;
    // Ten seconds of a fight it is not in: no soldier of its, so no damage to take; and not a message more.
    for (let t = 0; t < 640; t++) s.dedicated.advance(TICK_DT);
    await settle();
    expect([seat.soldier, seat.waiting, sim.state.soldiers.every((x) => x.isBot), sim.state.soldiers.length]).toEqual([-1, true, true, 6]);
    expect([s.host.traffic.sent, loading.sim.state.tick]).toEqual([got, 0]);
    expect(sim.state.soldiers.some((x) => x.deaths > 0 || x.hp < 100)).toBe(true);
    // Ready: in at a spawn, whole, protected — and from then on it hears every tick.
    loading.enter();
    await until(() => loading.you >= 0, "its seat");
    const me = sim.soldier(loading.you)!;
    expect([me.name, me.isBot, me.hp, me.alive, me.spawnGuard > 0, me.deaths]).toEqual(["Slow", false, 100, true, true, 0]);
    expect(loading.sim.state.tick).toBe(640);
    await round(s, [[loading, wander(5)]]);
    expect([loading.sim.state.tick, same(s, loading)]).toEqual([641, true]);
  });
});

describe("what crosses the wire", () => {
  test("an enemy the client's player cannot perceive is in nothing it is sent; its own client, and one who sees it, are sent it", async () => {
    // The interest tests' yard: `me` west of a tall wall, an enemy behind it, another in plain sight.
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    addAt(sim, NEAR.x, NEAR.y, { team: 1, name: "seen" });
    // (Somewhere no other number in the match is: what is looked for in the frames is these digits.)
    const hidden = addAt(sim, EAST.x + 0.218734, EAST.y + 0.384615, { team: 1, name: "hidden" });
    const filter = interestFilter<SeatView>();
    const server = new MatchServer({ sim, players: [me.id] }, { filter, left: filter.left });
    const seats = [me.id, hidden.id];
    const h = testHost({ onLink: (end) => void server.connect(end as unknown as DoorEnd as never, { soldier: seats.shift() ?? -1 }) });
    /** A socket that keeps everything it is sent: each frame read as the wire's own reader reads it, as its JSON. */
    const tap = async (): Promise<{ frames: string[]; ws: WebSocket }> => {
      const ws = new WebSocket(h.url);
      ws.binaryType = "arraybuffer";
      const frames: string[] = [];
      const read = newSession();
      ws.addEventListener("message", (e) => void frames.push(JSON.stringify(decodeFrame(e.data, read).message)));
      await until(() => frames.length >= 1, "its hello");
      return { frames, ws };
    };
    const mine = await tap();
    const theirs = await tap();
    const marks = (): string[] => [String(hidden.x), String(hidden.y)];
    const sent = (frames: readonly string[], mark: string): boolean => frames.some((f) => f.includes(mark));
    const soldiersIn = (frames: readonly string[]): Set<number> => {
      const ids = new Set<number>();
      for (const f of frames) {
        const m = JSON.parse(f) as ServerMessage;
        const state = (m as HelloMessage | StateMessage).snapshot?.state;
        for (const body of state?.soldiers ?? []) ids.add(body.id);
        for (const e of (m as StateMessage).events ?? []) {
          const of = (e.payload as { soldierId?: number }).soldierId;
          if (of !== undefined) ids.add(of);
        }
      }
      return ids;
    };
    const tick = async (n: number): Promise<void> => {
      for (let i = 0; i < n; i++) server.step();
      await until(() => (JSON.parse(mine.frames.at(-1)!) as StateMessage).tick === sim.state.tick, "the tick at the client");
    };
    await tick(8);
    // Behind the wall he walks about, turns his torch on, raises his scope — and none of it is told.
    const seen: string[] = [...marks()];
    for (let i = 0; i < 40; i++) {
      hidden.y += 0.0123457;
      hidden.aim += 0.01;
      seen.push(...marks());
      sim.emit("scope", { soldierId: hidden.id, level: 1 });
      await tick(1);
    }
    expect(seen.filter((mark) => sent(mine.frames, mark))).toEqual([]);
    expect(soldiersIn(mine.frames).has(hidden.id)).toBe(false);
    expect(mine.frames.length).toBeGreaterThan(40);
    // The roster names him all the same: who is in the match is everyone's to know, where they are is not.
    expect(sent(mine.frames, '"name":"hidden"')).toBe(true);
    // His own client was sent all of it (the control: the marks are what a frame holds of him).
    expect(seen.every((mark) => sent(theirs.frames, mark))).toBe(true);
    expect(soldiersIn(theirs.frames).has(hidden.id)).toBe(true);
    // He steps into my sight: now he crosses the wire.
    Object.assign(hidden, { x: NEAR.x + 0.218734, y: NEAR.y - 1.384615 });
    await tick(4);
    expect(marks().every((mark) => sent(mine.frames, mark))).toBe(true);
    mine.ws.close();
    theirs.ws.close();
    void idleCommand;
  });
});
