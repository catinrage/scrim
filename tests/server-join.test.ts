/**
 * Joining a server (docs/plan M8a): the door (server/door.ts), the seats
 * (server/seating.ts) and the ready step in the match's server
 * (server/match-server.ts), over loopback links — no socket, no clock: who is
 * let in and who is told why not; a client that waits is sent what anyone may
 * know and nothing more, and has no body in the match; ready, its player
 * takes a bot's place on the smaller side; leaving, it gives it back; and
 * what a client that does not run the match may and may not ask.
 */
import { describe, expect, test } from "bun:test";
import { ReplicaDriver } from "../src/client/replica-driver";
import { DUST_YARD } from "../src/maps/dust-yard";
import { loopback } from "../src/net/loopback";
import type { Closing } from "../src/net/link";
import { PROTOCOL, type ClientMessage, type HelloMessage, type JoinMessage, type RefusedMessage, type ServerMessage, type StateMessage } from "../src/net/protocol";
import { CLOSE } from "../src/net/ws-link";
import { judgeHello, knock, type DoorEnd, type DoorOptions } from "../src/server/door";
import { MatchServer } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { cleanName, freeName, Seating, sideFor } from "../src/server/seating";
import { BUTTON, idleCommand } from "../src/sim/command";
import { contentHash } from "../src/sim/content";
import { hashValue } from "../src/sim/hash";
import { interestFilter, rosterOf } from "../src/sim/interest";
import type { MatchRecipe } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";

const CONTENT = contentHash();
const DOOR: DoorOptions = { content: CONTENT, room: () => true };
const hello = (over: Partial<JoinMessage> = {}): JoinMessage => ({ t: "hello", protocol: PROTOCOL, content: CONTENT, name: "Ada", ...over });
/** Team deathmatch on the yard, two bots a side, fighting. */
const TDM: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 11, options: { players: [] } };

describe("the door", () => {
  test("a hello of this server's protocol and content is let in, under a name the roster can take", () => {
    expect(judgeHello(hello(), DOOR)).toEqual({ admitted: { name: "Ada", operator: false } });
    expect(judgeHello(hello({ name: "  Grace   Brewster   Hopper, rear admiral  " }), DOOR).admitted!.name).toBe("Grace Brewster Hopper, r");
    for (const name of ["", "   ", undefined, 7]) expect(judgeHello(hello({ name: name as string }), DOOR).admitted!.name).toBe("Player");
    expect([cleanName("a\n\tb"), freeName("Ada", new Set(["Ada", "Ada 2"]))]).toEqual(["a b", "Ada 3"]);
  });

  test("another protocol, other content, no room, a server that is closing, or no hello at all: refused, in words a player can read", () => {
    const refused = (message: unknown, o: Partial<DoorOptions> = {}): RefusedMessage => judgeHello(message, { ...DOOR, ...o }).refused!;
    expect(refused(hello({ protocol: PROTOCOL + 1 }))).toMatchObject({ t: "refused", reason: "protocol" });
    expect(refused(hello({ protocol: PROTOCOL + 1 })).message).toContain("The server is the older one");
    expect(refused(hello({ protocol: PROTOCOL - 1 })).message).toContain("Your game is the older one");
    expect(refused(hello({ content: CONTENT ^ 1 })).reason).toBe("content");
    expect(refused(hello({ content: CONTENT ^ 1 })).message).toContain("different content");
    expect(refused(hello(), { room: () => false })).toEqual({ t: "refused", reason: "full", message: "The server is full." });
    expect(refused(hello(), { closing: () => true }).reason).toBe("closing");
    for (const none of [null, 7, "hello", { t: "cmd", tick: 1, commands: [] }, { t: "hello" }]) expect(refused(none).reason).toBe("hello");
    // (A version is judged before the room: a build that cannot play here is told so, full or not.)
    expect(refused(hello({ protocol: 0 }), { room: () => false }).reason).toBe("protocol");
  });

  test("the admin token makes its client the operator; with none configured nobody is", () => {
    const withToken: DoorOptions = { ...DOOR, adminToken: "open sesame" };
    expect(judgeHello(hello({ token: "open sesame" }), withToken).admitted!.operator).toBe(true);
    for (const token of ["open sesam", "open sesame!", "", undefined]) expect(judgeHello(hello({ token }), withToken).admitted!.operator).toBe(false);
    expect(judgeHello(hello({ token: "" }), { ...DOOR, adminToken: "" }).admitted!.operator).toBe(false);
    expect(judgeHello(hello({ token: "anything" }), DOOR).admitted!.operator).toBe(false);
  });

  test("knocking: let in, the link is the match's; refused, the client is told why and the link closed; silent, it is closed in time", () => {
    const door = (o: Partial<DoorOptions> = {}) => {
      const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ copy: "json" });
      const got: (ServerMessage | RefusedMessage)[] = [];
      const closed: Closing[] = [];
      const admitted: string[] = [];
      const waits: { fn: () => void; ms: number; off: boolean }[] = [];
      link.client.receive((m) => void got.push(m));
      link.client.onClose((why) => void closed.push(why));
      const later: DoorOptions["later"] = (fn, ms) => {
        const wait = { fn, ms, off: false };
        waits.push(wait);
        return () => void (wait.off = true);
      };
      knock(link.server as DoorEnd, { ...DOOR, later, ...o }, (who) => void admitted.push(who.name));
      return { link, got, closed, admitted, waits };
    };
    const ok = door();
    ok.link.client.send(hello({ name: "Ada" }));
    expect([ok.admitted, ok.got, ok.closed, ok.waits[0]!.off]).toEqual([["Ada"], [], [], true]);
    // What it says after its hello is not the door's to judge again.
    ok.link.client.send(hello({ name: "Again" }));
    expect(ok.admitted).toEqual(["Ada"]);

    const full = door({ room: () => false });
    full.link.client.send(hello());
    expect(full.got).toEqual([{ t: "refused", reason: "full", message: "The server is full." }]);
    expect([full.closed, full.admitted]).toEqual([[{ code: CLOSE.Refused, reason: "full" }], []]);

    const silent = door({ helloWaitMs: 1234 });
    expect(silent.waits.map((w) => w.ms)).toEqual([1234]);
    silent.waits[0]!.fn();
    expect([silent.closed, silent.got]).toEqual([[{ code: CLOSE.Silent, reason: "No hello" }], []]);
  });
});

describe("the seats", () => {
  test("a player joins the side with the fewest players, then the fewest soldiers, then the first", () => {
    const side = (teams: number, ...roster: [team: number, isBot: boolean][]): number => sideFor(roster.map(([team, isBot]) => ({ team, isBot })), teams);
    expect(side(2)).toBe(0);
    expect(side(2, [0, true], [1, true])).toBe(0);
    expect(side(2, [0, false], [0, true], [1, true], [1, true])).toBe(1);
    // A heist's first player is a thief (the guards are the bots); its second a guard.
    expect(side(2, [1, true], [1, true], [1, true])).toBe(0);
    expect(side(2, [0, false], [1, true], [1, true], [1, true])).toBe(1);
    expect(side(1, [0, true], [0, false])).toBe(0);
    expect(side(0)).toBe(-1);
  });

  test("it takes the place of that side's newest bot, at its mode's spawn; leaving, that bot has its body from now on", () => {
    const server = new MatchServer(TDM);
    const sim = server.sim;
    const seating = new Seating();
    const names = (): string[] => sim.state.soldiers.map((s) => `${s.team}:${s.name}${s.isBot ? "" : "*"}`);
    const before = names();
    const newest = sim.state.soldiers.filter((s) => s.team === 0).at(-1)!;
    const a = seating.join(sim, 1, "Ada")!;
    expect(a).toMatchObject({ team: 0, name: "Ada", replaced: newest.name });
    expect(sim.soldier(newest.id)).toBeUndefined();
    const body = sim.soldier(a.soldier)!;
    expect([body.isBot, body.alive, body.spawnGuard > 0]).toEqual([false, true, true]);
    // The next goes to the other side; a third to the first again; a name taken is told apart.
    const b = seating.join(sim, 2, "Ada")!;
    const c = seating.join(sim, 3, "Cy")!;
    expect([b.team, b.name, c.team, seating.count]).toEqual([1, "Ada 2", 0, 3]);
    expect(sim.state.soldiers.filter((s) => s.isBot)).toHaveLength(1);
    // A side with no bot left grows.
    const d = seating.join(sim, 4, "Di")!;
    const e = seating.join(sim, 5, "Eve")!;
    expect([d.replaced !== null, e.replaced, sim.state.soldiers.length]).toEqual([true, null, 5]);
    // Leaving (Team Deathmatch: a bot takes the body, its mode's `gone`, and the sides stay even): the bot whose place
    // each took has its body from now on, where it stands, under the bot's own name; one who took nobody's place goes.
    expect(seating.leave(sim, 5, e.soldier)).toBeNull();
    expect(sim.soldier(e.soldier)).toBeUndefined();
    for (const [client, seated] of [[4, d], [3, c], [2, b], [1, a]] as const) {
      expect(seating.leave(sim, client, seated.soldier)).toBe(seated.replaced);
      expect(sim.soldier(seated.soldier)).toMatchObject({ isBot: true, name: seated.replaced, team: seated.team });
    }
    expect([names().sort(), seating.count]).toEqual([[...before].sort(), 0]);
    // Where a mode's body goes with its player (the sandbox's `gone: "out"`), the bot comes back as it was, with its own gun.
    const sandbox = new MatchServer({ ...TDM, mode: "sandbox" }).sim;
    const own = new Seating();
    const was = sandbox.state.soldiers.filter((s) => s.team === 0).at(-1)!;
    const x = own.join(sandbox, 1, "Ada")!;
    expect(own.leave(sandbox, 1, x.soldier)).toBe(was.name);
    expect([sandbox.soldier(x.soldier), sandbox.state.soldiers.find((s) => s.name === was.name)!.spawnPrimary]).toEqual([undefined, was.spawnPrimary]);
    // Leaving twice does nothing.
    expect(seating.leave(sim, 1, a.soldier)).toBeNull();
    expect(names()).toHaveLength(4);
  });
});

/** A server as a dedicated one is made: the interest filter for every client, a player seated as its client is ready, its bot back as it leaves. */
function hosted(recipe: MatchRecipe = TDM) {
  const filter = interestFilter<SeatView>();
  const seating = new Seating();
  const log: string[] = [];
  const server = new MatchServer(recipe, {
    filter,
    seated: (seat, sim) => {
      const s = seating.join(sim, seat.id, seat.name ?? "");
      log.push(`in ${seat.id} ${s?.name}`);
      return s?.soldier ?? -1;
    },
    left: (seat, sim) => {
      filter.left(seat);
      if (!server.ended) seating.leave(sim, seat.id, seat.soldier);
      log.push(`out ${seat.id}`);
    },
    info: () => ({ name: "Test", mapHash: 7, players: seating.count, maxPlayers: 8 }),
  });
  /** A client let in to wait, as the door lets it in: every message it is sent kept, and a real driver on a real replica. */
  const join = (name: string, operator = false) => {
    const link = loopback<ClientMessage, ServerMessage>({ copy: "json" });
    const got: ServerMessage[] = [];
    const end = link.client;
    const driver = new ReplicaDriver(
      {
        get open() {
          return end.open;
        },
        send: (m, lane) => end.send(m, lane),
        receive: (handler) => end.receive((m, lane) => (got.push(m), handler(m, lane))),
        onClose: (h) => end.onClose(h),
        close: (why) => end.close(why),
      },
      { map: () => server.sim.map.data },
    );
    const seat = server.connect(link.server, { soldier: -1, operator, waiting: true, name });
    return { link, got, driver, seat, states: () => got.filter((m): m is StateMessage => m.t === "state") };
  };
  return { server, sim: server.sim as Sim, seating, filter, log, join };
}

describe("the ready step", () => {
  test("a client let in waits: it is sent what anyone may know, once — nobody's body — and nothing of what happens meanwhile", () => {
    const h = hosted();
    const a = h.join("Ada");
    const first = a.got[0] as HelloMessage;
    expect(first).toMatchObject({ t: "hello", n: 1, you: -1, operator: false, waiting: true, server: { name: "Test", mapHash: 7, players: 0, maxPlayers: 8 } });
    const state = first.snapshot.state;
    expect([state.soldiers, state.sightings, state.pings]).toEqual([[], [], []]);
    expect([state.rng, state.nextId]).toEqual([0, 0]);
    expect(rosterOf(state).map((r) => r.name)).toEqual(h.sim.state.soldiers.map((s) => s.name));
    expect([state.mode.id, first.snapshot.map, state.tick]).toEqual(["tdm", "dust-yard", 0]);
    expect([a.driver.joined, a.driver.waiting, a.driver.you]).toEqual([true, true, -1]);
    // The match plays on: the bots fight, and the one who waits is told nothing — it has no body to be shot at, and no eyes.
    for (let t = 0; t < 400; t++) h.server.advance(TICK_DT);
    expect(h.sim.state.tick).toBe(400);
    expect(a.got).toHaveLength(1);
    expect(h.sim.state.soldiers.every((s) => s.isBot)).toBe(true);
    expect([h.seating.count, h.log]).toEqual([0, []]);
    // Whatever else it says is not heard: it has one thing to say.
    a.link.client.send({ t: "cmd", tick: h.server.steps + 1, commands: [[h.sim.state.soldiers[0]!.id, { ...idleCommand(), moveX: 1 }]] }, "unreliable");
    a.link.client.send({ t: "act", tick: 1, seq: 1, action: { type: "setRules", rules: { godMode: true } } });
    h.server.advance(TICK_DT);
    expect([a.got.length, h.sim.rules.godMode]).toEqual([1, false]);
  });

  test("ready, its player takes a bot's place: the match whole as that player may know it, and who it is; then it plays", () => {
    const h = hosted();
    const a = h.join("Ada");
    for (let t = 0; t < 200; t++) h.server.advance(TICK_DT);
    const replaced = h.sim.state.soldiers.filter((s) => s.team === 0).at(-1)!.name;
    a.driver.enter();
    expect([a.driver.waiting, h.log]).toEqual([false, ["in 1 Ada"]]);
    const me = h.sim.state.soldiers.find((s) => s.name === "Ada")!;
    expect([me.isBot, me.team, a.seat.soldier, a.seat.waiting]).toEqual([false, 0, me.id, false]);
    expect(h.sim.state.soldiers.some((s) => s.name === replaced)).toBe(false);
    // One message: the state whole, with who it is. Its replica is what the filter gives its seat, and its own body is in it.
    const state = a.states();
    expect(state).toHaveLength(1);
    expect([state[0]!.you, state[0]!.snapshot !== undefined, state[0]!.tick]).toEqual([me.id, true, 200]);
    expect(a.driver.you).toBe(me.id);
    expect(a.driver.sim.soldier(me.id)!.name).toBe("Ada");
    expect(hashValue(a.driver.sim.state)).toBe(hashValue(h.server.stateFor(a.seat).state));
    // Saying it twice changes nothing.
    a.link.client.send({ t: "ready" });
    expect(h.log).toEqual(["in 1 Ada"]);
    // It plays: its commands move its soldier, tick after tick, and its replica follows by patches.
    for (let t = 0; t < 32; t++) {
      a.driver.advance(TICK_DT, () => new Map([[me.id, { ...idleCommand(me.aim), moveY: -1 }]]));
      h.server.advance(TICK_DT);
    }
    expect(Math.hypot(h.sim.soldier(me.id)!.vx, h.sim.soldier(me.id)!.vy)).toBeGreaterThan(1);
    expect(a.states().slice(1).every((m) => m.snapshot === undefined && m.you === undefined)).toBe(true);
    expect(hashValue(a.driver.sim.state)).toBe(hashValue(h.server.stateFor(a.seat).state));
    // (Each tick took the commands stamped for it: the last, the server's 232nd.)
    expect([a.driver.ack, h.server.commandsOf(a.seat)!.held]).toEqual([232, 0]);
  });

  test("the others are told who came and who went: the roster has the player's row, then the bot's again", () => {
    const h = hosted();
    const a = h.join("Ada");
    a.driver.enter();
    const b = h.join("Bo");
    const rows = (d: ReplicaDriver): string[] => rosterOf(d.sim.state).map((r) => `${r.name}${r.isBot ? "" : "*"}`).sort();
    h.server.advance(TICK_DT);
    // (Bo waits: Ada's roster has no row of his yet.)
    expect(rows(a.driver).filter((n) => n.endsWith("*"))).toEqual(["Ada*"]);
    const gone = h.sim.state.soldiers.filter((s) => s.team === 1 && s.isBot).at(-1)!.name;
    b.driver.enter();
    expect(rows(a.driver).filter((n) => n.endsWith("*"))).toEqual(["Ada*", "Bo*"]);
    expect(rows(a.driver)).not.toContain(gone);
    expect([h.sim.soldier(b.seat.soldier)!.team, h.server.clients]).toEqual([1, 2]);
    // Bo leaves: his soldier is gone from the match and from Ada's roster, and the bot is back.
    b.link.client.close();
    expect([h.server.clients, h.log.at(-1), h.seating.count]).toEqual([1, "out 2", 1]);
    expect(rows(a.driver).filter((n) => n.endsWith("*"))).toEqual(["Ada*"]);
    expect(rows(a.driver)).toContain(gone);
    expect(hashValue(a.driver.sim.state)).toBe(hashValue(h.server.stateFor(a.seat).state));
    // One who leaves while it waits leaves nothing behind.
    const c = h.join("Cy");
    c.link.client.close();
    expect([h.server.clients, h.seating.count, h.sim.state.soldiers.filter((s) => !s.isBot).map((s) => s.name)]).toEqual([1, 1, ["Ada"]]);
  });

  test("a client that leaves in the middle of a send is taken out once the send is over, between two ticks", () => {
    const h = hosted();
    const a = h.join("Ada");
    const b = h.join("Bo");
    a.driver.enter();
    b.driver.enter();
    const before = h.sim.state.soldiers.length;
    // Ada's link closes as she hears the tick's events: inside the server's own send.
    let closed = false;
    a.driver.sim.events.onAny(() => {
      if (closed) return;
      closed = true;
      a.link.client.close();
    });
    h.sim.emit("mode", { mode: "tdm", what: "start", winner: -1, match: 1 });
    h.server.advance(TICK_DT);
    expect(closed).toBe(true);
    expect([h.server.clients, h.sim.state.soldiers.length, h.sim.state.soldiers.some((s) => s.name === "Ada")]).toEqual([1, before, false]);
    // Bo's replica holds what the filter gives him now: the bot back in Ada's place.
    expect(hashValue(b.driver.sim.state)).toBe(hashValue(h.server.stateFor(b.seat).state));
  });
});

describe("who may do what", () => {
  test("a client that does not run the match: its sandbox and debug actions and its word on the clock are refused on the server", () => {
    const h = hosted();
    const a = h.join("Ada");
    a.driver.enter();
    const me = a.driver.you;
    const before = h.sim.stateHash();
    const answers: unknown[] = [];
    const ask = (action: Parameters<ReplicaDriver["request"]>[0]): void => a.driver.request(action, (result, error) => void answers.push(error ?? result));
    ask({ type: "give", id: me, item: "scattergun" });
    ask({ type: "setRules", rules: { godMode: true } });
    ask({ type: "addSoldier", init: { name: "Friend", team: 0, isBot: true } });
    ask({ type: "spawnVehicle", def: "pickup", x: 10, y: 10, angle: 0 });
    ask({ type: "reset" });
    ask({ type: "teleport", id: me, x: 5, y: 5 });
    ask({ type: "debug", op: "kit.arm", args: [me, "scattergun", null] });
    ask({ type: "setTimeOfDay", hour: 3 });
    ask({ type: "takeControl", from: me, to: h.sim.state.soldiers.find((s) => s.isBot)!.id });
    expect(answers).toEqual([false, false, -1, -1, false, false, undefined, false, false]);
    expect(h.sim.stateHash()).toBe(before);
    // The clock is not its to set: neither by its driver (which does not even ask) nor by a message of its own making.
    a.driver.timeScale = 0;
    a.link.client.send({ t: "clock", tick: 1, scale: 0 });
    a.link.client.send({ t: "clock", tick: 1, scale: 0.25, resync: true });
    expect([h.server.timeScale, a.driver.timeScale]).toEqual([1, 1]);
    expect(h.server.advance(TICK_DT)).toBe(1);
  });

  test("what is its own and harms nobody it may ask: the kit its soldier wears — not another's", () => {
    const h = hosted();
    const a = h.join("Ada");
    a.driver.enter();
    const me = a.driver.you;
    const other = h.sim.state.soldiers.find((s) => s.id !== me)!;
    const was = other.skin;
    const answers: unknown[] = [];
    a.driver.request({ type: "setSkin", id: me, skin: 2 }, (r) => void answers.push(r));
    a.driver.request({ type: "setSkin", id: other.id, skin: was === 2 ? 1 : 2 }, (r) => void answers.push(r));
    expect(answers).toEqual([true, false]);
    expect([h.sim.soldier(me)!.skin, h.sim.soldier(other.id)!.skin]).toEqual([2, was]);
    expect(a.driver.sim.soldier(me)!.skin).toBe(2);
  });

  test("a command drives its own client's soldier and no other's — an operator's word for another player's soldier is not taken", () => {
    const h = hosted();
    const admin = h.join("Admin", true);
    const a = h.join("Ada");
    admin.driver.enter();
    a.driver.enter();
    const [op, me] = [admin.driver.you, a.driver.you];
    const bot = h.sim.state.soldiers.find((s) => s.isBot)!.id;
    expect(admin.driver.operator).toBe(true);
    const run = { ...idleCommand(), moveX: 1 };
    for (let t = 0; t < 10; t++) {
      // Ada names everyone; the operator names everyone too, standing still.
      const tick = h.server.steps + 1;
      a.link.client.send({ t: "cmd", tick, commands: [[me, run], [op, run], [bot, run]] }, "unreliable");
      admin.link.client.send({ t: "cmd", tick, commands: [[op, idleCommand()], [me, idleCommand()], [bot, { ...idleCommand(), buttons: BUTTON.Crouch }]] }, "unreliable");
      h.server.step();
    }
    expect(h.sim.soldier(me)!.vx).toBeGreaterThan(1);
    expect(h.sim.soldier(op)!.vx).toBe(0);
    // A bot is nobody's player: the operator's puppet.
    expect(h.sim.soldier(bot)!.crouch).toBeGreaterThan(0);
    // An operator's actions are taken, here as in its own page.
    let given: unknown;
    admin.driver.request({ type: "give", id: op, item: "scattergun" }, (r) => (given = r));
    expect(given).toBe(true);
  });

  test("a restart deals the soldiers' ids again: each client's player keeps its place in the roster, and is told who it is now", () => {
    const h = hosted();
    const admin = h.join("Admin", true);
    const a = h.join("Ada");
    admin.driver.enter();
    a.driver.enter();
    const before = [admin.driver.you, a.driver.you];
    const names = (): (string | undefined)[] => [admin.seat.soldier, a.seat.soldier].map((id) => h.sim.soldier(id)?.name);
    expect(names()).toEqual(["Admin", "Ada"]);
    for (let t = 0; t < 20; t++) h.server.advance(TICK_DT);
    admin.driver.request({ type: "reset" });
    expect(h.sim.state.tick).toBe(0);
    expect(names()).toEqual(["Admin", "Ada"]);
    expect([admin.driver.you, a.driver.you]).toEqual([admin.seat.soldier, a.seat.soldier]);
    // (They joined after the bots, in the places of two that left: the roster deals them other ids than they had.)
    expect([admin.driver.you, a.driver.you]).not.toEqual(before);
    for (const c of [admin, a]) expect(hashValue(c.driver.sim.state)).toBe(hashValue(h.server.stateFor(c.seat).state));
    // The host's own restart does the same.
    h.server.advance(TICK_DT);
    h.server.restart();
    expect([h.sim.state.tick, names()]).toEqual([0, ["Admin", "Ada"]]);
    // Leaving after a restart still brings the right bot back.
    const bots = h.sim.state.soldiers.filter((s) => s.isBot).length;
    a.link.client.close();
    expect(h.sim.state.soldiers.filter((s) => s.isBot).length).toBe(bots + 1);
  });
});
