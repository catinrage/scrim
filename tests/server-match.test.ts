/**
 * A match's server (server/match-server.ts; docs/plan principle 1, D1): it
 * steps the authoritative sim, takes its clients' commands and actions, and
 * sends each client the state it may have and the events since its last
 * message. Checked here with real clients at the other end of loopback links
 * (client/replica-driver.ts): the hello, commands by their stamp, actions and
 * who may take them, the clock, the filter's seam, several clients, a sim
 * written to behind the server's back, and the end.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { COMMANDS_MOST, REPEATS_MOST, type ClientMessage, type ServerMessage, type StateMessage } from "../src/net/protocol";
import { loopback } from "../src/net/loopback";
import { AHEAD_MOST } from "../src/server/command-buffer";
import { MatchServer } from "../src/server/match-server";
import type { ClientShare, SeatView } from "../src/server/seat";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { projectState, GROUPS } from "../src/sim/field-groups";
import { hashValue } from "../src/sim/hash";
import { createMatch, type MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import type { SimState } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { hear, join, serve, type Heard } from "./server-fixtures";

const NONE: CommandSet = new Map();
/** A sandbox on Dust Yard: a player and a bot a side, the bots standing still. */
const YARD: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [1, 1], seed: 4, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } } };
const only = (id: number, command: Partial<Command>): CommandSet => new Map([[id, { ...idleCommand(), ...command }]]);

/** A link's server end with a client that only keeps what it is sent. */
function rawClient(server: MatchServer, seat = { soldier: -1, operator: false }) {
  const link = loopback<ClientMessage, ServerMessage>();
  const got: ServerMessage[] = [];
  link.client.receive((m) => void got.push(m));
  const seated = server.connect(link.server, seat);
  return { link, got, seat: seated, states: () => got.filter((m): m is StateMessage => m.t === "state") };
}

describe("the hello", () => {
  test("a client is sent who it is and the match whole, at once: its replica is the server's state, and shares nothing with it", () => {
    const { server, driver, replica } = serve(YARD);
    const me = server.players[0]!;
    expect([driver.you, driver.operator, driver.timeScale]).toEqual([me, true, 1]);
    expect(replica).not.toBe(server.sim);
    expect(replica.state).not.toBe(server.sim.state);
    expect(replica.stateHash()).toBe(server.sim.stateHash());
    expect(replica.soldier(me)).not.toBe(server.sim.soldier(me));
    expect(replica.state.soldiers.map((s) => s.name)).toEqual(server.sim.state.soldiers.map((s) => s.name));
    expect([replica.seed, replica.state.mode.id, replica.map.data.def.id]).toEqual([4, "sandbox", "dust-yard"]);
    // Writing into the replica leaves the server's sim as it is.
    replica.state.soldiers[0]!.hp = 1;
    expect(server.sim.state.soldiers[0]!.hp).toBe(100);
    expect(server.clients).toBe(1);
  });

  test("a replica is never stepped", () => {
    const { replica } = serve(YARD);
    expect(() => replica.step(NONE)).toThrow("never stepped");
  });
});

describe("commands", () => {
  test("a tick takes the client's commands for it; the state that comes back says which it took", () => {
    const { server, driver, replica } = serve(YARD);
    const me = driver.you;
    const x = replica.soldier(me)!.x;
    for (let t = 0; t < 32; t++) driver.advance(TICK_DT, () => only(me, { moveX: 1 }));
    expect(server.sim.state.tick).toBe(32);
    expect(replica.soldier(me)!.x).toBeGreaterThan(x + 1);
    expect(replica.soldier(me)!.x).toBe(server.sim.soldier(me)!.x);
    // The client's own tick, stamped on its commands, comes back as the last one taken.
    expect(driver.ack).toBe(32);
  });

  test("stamped with the tick they are for: a tick takes its own; one that comes after its tick is waited for and run as it comes; a copy and one far ahead are dropped", () => {
    const server = new MatchServer(YARD);
    const me = server.players[0]!;
    const { link, seat, states } = rawClient(server, { soldier: me, operator: false });
    const cmd = (tick: number, moveX: number): ClientMessage => ({ t: "cmd", tick, commands: [[me, { ...idleCommand(), moveX }]] });
    const took = (): number | undefined => server.sim.soldier(me)!.lastCommand?.moveX;
    // For tick 2 — twice: the first is the one kept — and then for tick 1: each waits for its own tick, however they came.
    link.client.send(cmd(2, -1), "unreliable");
    link.client.send(cmd(2, 0.5), "unreliable");
    link.client.send(cmd(1, 1), "unreliable");
    server.step();
    expect([states().at(-1)!.step, states().at(-1)!.ack, took()]).toEqual([1, 1, 1]);
    server.step();
    expect([states().at(-1)!.step, states().at(-1)!.ack, took()]).toEqual([2, 2, -1]);
    // Nothing came for tick 3: the soldier waits for it (no step, nothing held), and the state says it is a tick behind.
    server.step();
    expect([states().at(-1)!.ack, states().at(-1)!.held, states().at(-1)!.pending]).toEqual([2, 0, 1]);
    // What comes for a tick already made runs as it comes; what is stamped half a second ahead is refused.
    link.client.send(cmd(3, 1), "unreliable");
    link.client.send(cmd(5 + AHEAD_MOST, 1), "unreliable");
    server.step();
    expect([states().at(-1)!.ack, took()]).toEqual([3, 1]);
    const stats = server.commandsOf(seat)!;
    expect(stats).toMatchObject({ ack: 3, held: 0, waited: 1, late: 1, copies: 1, refused: 1 });
    expect([stats.depth, stats.pending]).toEqual([0, 1]);
    // And the client is told how they came: the one for tick 3 with no time to spare — that tick had just been made.
    expect([states().at(-1)!.of, states().at(-1)!.lead]).toEqual([3, 0]);
  });

  test("a message repeats the commands of the ticks before it: one lost loses none, and none is taken twice", () => {
    const server = new MatchServer(YARD);
    const me = server.players[0]!;
    const { link, seat } = rawClient(server, { soldier: me, operator: false });
    const one = (tick: number): [number, Command][] => [[me, { ...idleCommand(), aimDist: tick }]];
    const took: (number | undefined)[] = [];
    // Each message carries its tick's commands and the two before; every third never arrives.
    for (let tick = 1; tick <= 30; tick++) {
      if (tick % 3 !== 0) link.client.send({ t: "cmd", tick: tick + 1, commands: one(tick + 1), back: [one(tick), one(tick - 1)] }, "unreliable");
      server.step();
      took.push(server.sim.soldier(me)!.lastCommand?.aimDist);
    }
    // (The first message is for tick 2 and brings tick 1's: it came as tick 1 was made.)
    expect(took).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(server.commandsOf(seat)).toMatchObject({ ack: 30, held: 0, late: 0 });
  });

  test("a command lost on the way: the soldier holds what it held for a while, then stands (the sim's own rule)", () => {
    let lose = false;
    const { server, driver } = serve(YARD, { link: { lose: (_m, toward) => lose && toward === "server" } });
    const me = driver.you;
    const hold = server.sim.rules.commandHold;
    for (let t = 0; t < 20; t++) driver.advance(TICK_DT, () => only(me, { moveX: 1 }));
    lose = true;
    for (let t = 0; t < hold; t++) driver.advance(TICK_DT, () => only(me, { moveX: 1 }));
    expect(server.sim.soldier(me)!.vx).toBeGreaterThan(1);
    for (let t = 0; t < 40; t++) driver.advance(TICK_DT, () => only(me, { moveX: 1 }));
    expect(server.sim.soldier(me)!.vx).toBe(0);
    expect(driver.ack).toBe(20);
  });

  test("a guest drives its own soldier and no other; an operator drives any (a puppet, a body nobody is at)", () => {
    const server = new MatchServer({ ...YARD, options: { ...YARD.options, players: [{ name: "P", team: 0 }, { name: "Q", team: 1 }] } });
    const [p, q] = server.players as [number, number];
    const host = join(server, { seat: { soldier: p, operator: true } });
    const guest = join(server, { seat: { soldier: q, operator: false } });
    const both = (): CommandSet => new Map([[p, { ...idleCommand(), moveX: 1 }], [q, { ...idleCommand(), moveX: 1 }]]);
    // The guest names both: only its own is taken.
    guest.driver.advance(0, () => NONE);
    for (let t = 0; t < 10; t++) {
      guest.link.client.send({ t: "cmd", tick: server.steps + 1, commands: [...both()] }, "unreliable");
      server.step();
    }
    expect([server.sim.soldier(p)!.vx, server.sim.soldier(q)!.vx > 0]).toEqual([0, true]);
    const bot = server.sim.state.soldiers.find((s) => s.isBot)!;
    for (let t = 0; t < 10; t++) host.driver.advance(TICK_DT, () => new Map([[bot.id, { ...idleCommand(), moveX: -1 }], [p, { ...idleCommand(), moveY: 1 }]]));
    expect(server.sim.soldier(bot.id)!.vx).toBeLessThan(0);
    expect(server.sim.soldier(p)!.vy).toBeGreaterThan(0);
  });

  test("what is no command is dropped, whoever sent it", () => {
    const server = new MatchServer(YARD);
    const { link, states } = rawClient(server, { soldier: server.players[0]!, operator: true });
    const one = [[1, idleCommand()]];
    const bad = [
      { t: "cmd", tick: 1, commands: [[1, null]] },
      { t: "cmd", tick: "x", commands: [] },
      { t: "cmd", tick: 2, commands: "all" },
      { t: "cmd", tick: 1.5, commands: one },
      // More soldiers than a tick's commands may name, more repeats than a message may carry, a repeat that is none.
      { t: "cmd", tick: 1, commands: Array.from({ length: COMMANDS_MOST + 1 }, () => [1, idleCommand()]) },
      { t: "cmd", tick: 1, commands: one, back: Array.from({ length: REPEATS_MOST + 1 }, () => one) },
      { t: "cmd", tick: 1, commands: one, back: [[[1, 7]]] },
      { t: "nonsense" },
      null,
      7,
    ];
    for (const m of bad) link.client.send(m as unknown as ClientMessage, "unreliable");
    server.step();
    expect(states().at(-1)!.ack).toBe(-1);
    expect(server.sim.state.tick).toBe(1);
    // What a client saw as it sampled them comes along, and is nothing to the server yet (lag compensation's: M8b).
    link.client.send({ t: "cmd", tick: 2, commands: [[server.players[0]!, idleCommand()]], seen: 0.5 }, "unreliable");
    server.step();
    expect(states().at(-1)!.ack).toBe(2);
  });
});

describe("actions", () => {
  test("an operator's action takes effect on the server and comes back: its answer, the state that shows it, its events", () => {
    const { server, driver, replica } = serve(YARD, { link: { copy: "json" } });
    const events: Heard[] = [];
    const truth: Heard[] = [];
    hear(replica, () => events);
    hear(server.sim, () => truth);
    const logged = server.sim.actionLog.length;
    const id = driver.dispatch({ type: "addSoldier", init: { name: "Late", team: 1, isBot: true } });
    expect(id).toBeGreaterThan(0);
    // Between two ticks: at once, logged for the tick to come.
    expect(server.sim.actionLog.slice(logged)).toEqual([{ tick: 1, action: { type: "addSoldier", init: { name: "Late", team: 1, isBot: true } } }]);
    expect(server.sim.soldier(id!)!.name).toBe("Late");
    expect(replica.soldier(id!)!.name).toBe("Late");
    expect(replica.stateHash()).toBe(server.sim.stateHash());
    // Its event, with the stamp the server's sim gave it: the tick to come, and its number after the match's own making.
    expect(events).toEqual(JSON.parse(JSON.stringify(truth)) as Heard[]);
    expect(events.map((e) => [e.type, e.tick])).toEqual([["spawn", 1]]);
    expect(events[0]!.seq).toBeGreaterThan(0);
    expect(driver.dispatch({ type: "give", id: driver.you, item: "scattergun" })).toBe(true);
    expect(replica.soldier(driver.you)!.items.some((i) => i.def === "scattergun")).toBe(true);
    expect(driver.dispatch({ type: "removeSoldier", id: 9999 })).toBe(false);
    // An action that is none is refused as the sim refuses it.
    expect(driver.dispatch({ type: "give", id: driver.you, item: "no-such-item" })).toBe(false);
    expect(server.sim.state.tick).toBe(0);
  });

  test("the replica's own mutators ask the server: `replica.addSoldier` is the action, answered", () => {
    const { server, replica } = serve(YARD);
    const late = replica.addSoldier({ name: "Late", team: 0, isBot: true });
    expect(server.sim.soldier(late.id)!.name).toBe("Late");
    expect(late).toBe(replica.soldier(late.id)!);
    expect(replica.removeSoldier(late.id)).toBe(true);
    expect(server.sim.soldier(late.id)).toBeUndefined();
  });

  test("asked from a listener, an action waits for the state being shown: no answer yet, and it is there before the next tick", () => {
    const { server, driver, replica } = serve(YARD);
    const answers: unknown[] = [];
    const order: string[] = [];
    replica.events.on("flashlight", () => {
      order.push("flashlight");
      answers.push(driver.dispatch({ type: "addSoldier", init: { name: "Called", team: 0, isBot: true } }));
    });
    replica.events.on("spawn", () => void order.push("spawn"));
    driver.advance(TICK_DT, () => only(driver.you, { buttons: BUTTON.Flashlight }));
    expect(answers).toEqual([undefined]);
    // The tick's events were heard whole before the action's.
    expect(order).toEqual(["flashlight", "spawn"]);
    expect(server.sim.state.soldiers.at(-1)!.name).toBe("Called");
    expect(replica.state.soldiers.at(-1)!.name).toBe("Called");
    // Taken between the two ticks: logged for the next one, as a local sim logs an action dispatched from a listener.
    expect(server.sim.actionLog.at(-1)).toMatchObject({ tick: 2, action: { type: "addSoldier" } });
    expect(replica.stateHash()).toBe(server.sim.stateHash());
  });

  test("a guest runs nothing: its actions are refused, with the answer a refusal gives", () => {
    const server = new MatchServer(YARD);
    const guest = join(server, { seat: { soldier: server.players[0]!, operator: false } });
    const before = server.sim.stateHash();
    expect(guest.driver.dispatch({ type: "setRules", rules: { godMode: true } })).toBe(false);
    expect(guest.driver.dispatch({ type: "addSoldier", init: { name: "X", team: 0 } })).toBe(-1);
    expect(guest.driver.dispatch({ type: "reset" })).toBe(false);
    expect(server.sim.stateHash()).toBe(before);
  });

  test("a debug operation that throws on the server throws from the client's dispatch, and the server plays on", () => {
    // (A debug operation is its page's harness's alone: server/policy.ts.)
    const { server, driver } = serve(YARD, { harness: true });
    expect(() => driver.dispatch({ type: "debug", op: "mines.plant", args: ["ap-mine", 9999, 5, 5, 0] })).toThrow("No soldier 9999 to own the mine");
    // An operation there is none of answers nothing, as it does on a sim in the page.
    expect(driver.dispatch({ type: "debug", op: "no-such-op", args: [] })).toBeUndefined();
    driver.advance(TICK_DT, () => NONE);
    expect(server.sim.state.tick).toBe(1);
  });
});

describe("the clock", () => {
  test("pause and slow motion are requests the server honours from its operator: the ticks follow, and every client is told", () => {
    const { server, driver } = serve(YARD);
    const watcher = join(server, { seat: { soldier: -1, operator: false } });
    const advance = (n: number): number => {
      let made = 0;
      for (let i = 0; i < n; i++) made += driver.advance(TICK_DT, () => NONE);
      return made;
    };
    expect(advance(8)).toBe(8);
    driver.timeScale = 0.5;
    expect([driver.timeScale, server.timeScale, watcher.driver.timeScale]).toEqual([0.5, 0.5, 0.5]);
    expect(advance(8)).toBe(4);
    driver.timeScale = 0;
    expect(advance(64)).toBe(0);
    expect(server.sim.state.tick).toBe(12);
    // Paused, the match still takes its operator's actions, and shows them.
    expect(driver.dispatch({ type: "setTimeOfDay", hour: 3 })).toBe(true);
    expect(driver.sim.state.env!.hour).toBe(3);
    driver.timeScale = 0.25;
    expect(advance(8)).toBe(2);
    driver.timeScale = 1;
    expect(advance(8)).toBe(8);
    // A watcher's word on the clock is not taken.
    watcher.driver.timeScale = 0;
    expect([server.timeScale, driver.timeScale, watcher.driver.timeScale]).toEqual([1, 1, 1]);
  });

  test("a frame's time makes the ticks due, a remainder carried: alpha is the server's, and resync drops what was left", () => {
    const { driver } = serve(YARD);
    expect(driver.advance(TICK_DT * 2.5, () => NONE)).toBe(2);
    expect(driver.alpha).toBeCloseTo(0.5, 6);
    driver.resync();
    expect(driver.alpha).toBe(0);
    // A long hitch: eight ticks at most, the rest dropped (sim/fixed-step.ts).
    expect(driver.advance(1, () => NONE)).toBe(8);
  });

  test("each tick's commands are asked for just before it, never one for the frame", () => {
    const { server, driver } = serve(YARD);
    const asked: number[] = [];
    driver.advance(TICK_DT * 3 + 1e-6, () => {
      asked.push(driver.sim.state.tick);
      return NONE;
    });
    // The replica already showed each tick when the next one's commands were sampled.
    expect(asked).toEqual([0, 1, 2]);
    expect(server.sim.state.tick).toBe(3);
  });
});

describe("what a client is sent", () => {
  test("`stateFor(client)` is the one seam: the filter is asked once a client a send, and its share is what arrives", () => {
    const asked: SeatView[] = [];
    let hide = -1;
    const filter = (seat: SeatView, whole: ClientShare): ClientShare => {
      asked.push({ id: seat.id, soldier: seat.soldier, operator: seat.operator });
      if (seat.operator) return whole;
      // A guest: no server-only fields, the hidden soldier left out, and no event that names it.
      const cut = projectState(whole.state, GROUPS.public | GROUPS.presence | GROUPS.owner) as SimState;
      return { state: { ...cut, soldiers: cut.soldiers.filter((s) => s.id !== hide) }, events: whole.events.filter((e) => (e.payload as { soldierId?: number }).soldierId !== hide) };
    };
    const { server, driver, replica } = serve(YARD, { filter });
    const guest = join(server, { seat: { soldier: -1, operator: false } });
    const bot = server.sim.state.soldiers.find((s) => s.isBot)!;
    hide = bot.id;
    const heard: Heard[] = [];
    hear(guest.driver.sim, () => heard);
    asked.length = 0;
    driver.advance(TICK_DT, () => only(bot.id, { buttons: BUTTON.Flashlight }));
    expect(asked).toEqual([
      { id: 1, soldier: driver.you, operator: true },
      { id: 2, soldier: -1, operator: false },
    ]);
    // The operator has everything; the guest's replica is the cut, and stays the cut's equal.
    expect(replica.stateHash()).toBe(server.sim.stateHash());
    expect(guest.driver.sim.soldier(bot.id)).toBeUndefined();
    expect(guest.driver.sim.state.soldiers.every((s) => s.bot === undefined && s.shotCount === undefined)).toBe(true);
    expect((guest.driver.sim.state as Partial<SimState>).rng).toBeUndefined();
    expect(heard.some((e) => e.type === "flashlight")).toBe(false);
    expect(hashValue(guest.driver.sim.state)).toBe(hashValue(server.stateFor({ id: 2, soldier: -1, operator: false }).state));
    for (let t = 0; t < 20; t++) driver.advance(TICK_DT, () => only(driver.you, { moveX: 1 }));
    expect(hashValue(guest.driver.sim.state)).toBe(hashValue(server.stateFor({ id: 2, soldier: -1, operator: false }).state));
  });

  test("a client joins between two ticks, never inside one: its hello is the match whole, nothing half-told", () => {
    const { server, driver, replica } = serve(YARD);
    let refused = "";
    // (A listener of the first client's runs inside the server's send of the tick: here, as its torch goes on.)
    replica.events.onAny(() => {
      if (refused) return;
      try {
        server.connect(loopback<ClientMessage, ServerMessage>().server);
      } catch (err) {
        refused = (err as Error).message;
      }
    });
    driver.advance(TICK_DT, () => only(driver.you, { buttons: BUTTON.Flashlight }));
    expect(refused).toContain("joins between two");
    expect(server.clients).toBe(1);
    // Between two ticks it is taken, and starts from the state as it stands.
    const late = join(server, { seat: { soldier: -1, operator: false } });
    expect(late.driver.sim.state.tick).toBe(1);
  });

  test("two clients: each hears every event once, in order, with the server's stamps; one that joins later hears nothing from before", () => {
    const { server, driver, replica } = serve({ ...YARD, options: { ...YARD.options, rules: { botsAi: true } } }, { link: { copy: "json" } });
    const truth: Heard[] = [];
    const first: Heard[] = [];
    hear(server.sim, () => truth);
    hear(replica, () => first);
    for (let t = 0; t < 100; t++) driver.advance(TICK_DT, () => only(driver.you, { moveX: 1, buttons: t % 20 < 10 ? BUTTON.Fire : 0 }));
    const before = truth.length;
    expect(before).toBeGreaterThan(5);
    const late = join(server, { seat: { soldier: -1, operator: false }, link: { copy: "clone" } });
    const second: Heard[] = [];
    hear(late.driver.sim, () => second);
    expect(late.driver.sim.stateHash()).toBe(server.sim.stateHash());
    for (let t = 0; t < 100; t++) driver.advance(TICK_DT, () => only(driver.you, { moveY: 1, buttons: t % 20 < 10 ? BUTTON.Fire : 0 }));
    const stamps = (list: readonly Heard[]): string[] => list.map((e) => `${e.tick}.${e.seq} ${e.type}`);
    expect(stamps(first)).toEqual(stamps(truth));
    expect(stamps(second)).toEqual(stamps(truth.slice(before)));
    expect(hashValue(first.map((e) => e.payload))).toBe(hashValue(truth.map((e) => e.payload)));
    // A tick's stamps rise within it, and no stamp comes twice.
    expect(new Set(stamps(truth).map((s) => s.split(" ")[0])).size).toBe(truth.length);
    expect([replica.stateHash(), late.driver.sim.stateHash()]).toEqual([server.sim.stateHash(), server.sim.stateHash()]);
  });

  test("a body taken over takes its player's seat along: the server knows whose eyes a client has", () => {
    const seen: number[] = [];
    const { server, driver, replica } = serve(YARD, { filter: (seat, whole) => (seen.push(seat.soldier), whole) });
    const from = driver.you;
    const to = server.sim.state.soldiers.find((s) => s.isBot && s.team === 0)!.id;
    const heard: Heard[] = [];
    hear(replica, () => heard);
    expect(driver.dispatch({ type: "takeControl", from, to })).toBe(true);
    expect(heard.map((e) => e.type)).toEqual(["control"]);
    driver.advance(TICK_DT, () => NONE);
    expect(seen.at(-1)).toBe(to);
    expect([server.sim.soldier(from)!.isBot, server.sim.soldier(to)!.isBot]).toEqual([true, false]);
  });
});

describe("a sim written to behind the server's back (a test, the debug API)", () => {
  test("an action dispatched straight to it, or an event emitted on it, shows as `dirty`; `sync` sends it, events in order", () => {
    const { server, driver, replica } = serve(YARD);
    const heard: Heard[] = [];
    hear(replica, () => heard);
    expect(server.dirty).toBe(false);
    const late = server.sim.addSoldier({ name: "Poked", team: 1, isBot: true });
    server.sim.events.emit("explode", { grenadeId: 99, ownerId: late.id, x: 5, y: 5, z: 0, radius: 4 });
    expect(server.dirty).toBe(true);
    expect(replica.soldier(late.id)).toBeUndefined();
    driver.sync(false);
    expect(server.dirty).toBe(false);
    expect(replica.soldier(late.id)!.name).toBe("Poked");
    expect(heard.map((e) => e.type)).toEqual(["spawn", "explode"]);
    // A rule changed by an action that emits nothing is seen too.
    server.sim.dispatch({ type: "setRules", rules: { godMode: true } });
    expect(server.dirty).toBe(true);
    driver.advance(0, () => NONE);
    expect(replica.rules.godMode).toBe(true);
  });

  test("a field written by hand shows no such way: once the authoritative sim was handed out, every frame compares the whole state", () => {
    const { server, driver, replica } = serve(YARD);
    const me = driver.you;
    server.sim.soldier(me)!.hp = 7;
    expect(server.dirty).toBe(false);
    driver.advance(0, () => NONE);
    expect(replica.soldier(me)!.hp).toBe(100);
    const authority = driver.authority()!;
    expect(authority).toBe(server.sim);
    driver.advance(0, () => NONE);
    expect(replica.soldier(me)!.hp).toBe(7);
    authority.soldier(me)!.hp = 55;
    driver.advance(0, () => NONE);
    expect(replica.soldier(me)!.hp).toBe(55);
    expect(replica.stateHash()).toBe(server.sim.stateHash());
  });
});

describe("the end", () => {
  test("closing the driver closes its link and ends its server: no listener is left on either sim, and nothing steps", () => {
    const { server, driver, replica, link } = serve(YARD);
    replica.events.on("spawn", () => {});
    server.sim.events.on("spawn", () => {});
    driver.advance(TICK_DT, () => NONE);
    expect(replica.events.listeners).toBe(1);
    expect(server.sim.events.listeners).toBe(2);
    driver.close();
    expect([link.client.open, link.server.open, server.ended, server.clients]).toEqual([false, false, true, 0]);
    expect([replica.events.listeners, server.sim.events.listeners]).toEqual([0, 0]);
    expect(driver.advance(1, () => NONE)).toBe(0);
    expect(server.advance(1)).toBe(0);
    expect(server.sim.state.tick).toBe(1);
    expect(driver.dispatch({ type: "reset" })).toBeUndefined();
    expect(() => server.connect(loopback<ClientMessage, ServerMessage>().server)).toThrow("has ended");
    driver.close();
  });

  test("a client that leaves is forgotten, and whoever kept something for it is told (`left`); the match goes on for the others", () => {
    const left: number[] = [];
    const { server, driver, replica } = serve(YARD, { left: (seat) => void left.push(seat.id) });
    const guest = join(server, { seat: { soldier: -1, operator: false } });
    expect(server.clients).toBe(2);
    guest.link.client.close();
    expect(server.clients).toBe(1);
    expect(left).toEqual([2]);
    driver.advance(TICK_DT, () => NONE);
    expect([server.sim.state.tick, replica.state.tick, guest.driver.sim.state.tick]).toEqual([1, 1, 0]);
    // The match ends: the one still there has left too, and each was told of once.
    server.close();
    expect(left).toEqual([2, 1]);
    expect(server.clients).toBe(0);
  });
});
