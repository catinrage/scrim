/**
 * The replica's driver (client/replica-driver.ts): a `SimDriver` whose sim is
 * never stepped. Its two ways of being paced — a server in this process,
 * stepped inside the client's frame, and a server elsewhere, whose word
 * comes when the link brings it — what it does with a listener that throws
 * and with a link that breaks its promises, and replays through the server:
 * recorded as it steps, played back for clients that only watch.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { mapById } from "../src/maps";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type ServerMessage } from "../src/net/protocol";
import { ReplicaDriver } from "../src/client/replica-driver";
import { MatchServer } from "../src/server/match-server";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import { createMatch, type MatchRecipe } from "../src/sim/recipe";
import { encodeReplay, parseReplay, playReplay, replayMatch, type ReplayRecipe } from "../src/sim/replay";
import type { CommandSet } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { hear, join, serve, type Heard } from "./server-fixtures";

const NONE: CommandSet = new Map();
const YARD: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [1, 2], seed: 8, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: true } } };
const only = (id: number, command: Partial<Command>): CommandSet => new Map([[id, { ...idleCommand(), ...command }]]);
/** What a player does on tick `t`: runs about, turns, fires in bursts. */
const playing = (id: number, t: number): CommandSet => only(id, { moveX: t % 80 < 50 ? 1 : -1, moveY: t % 60 < 20 ? 1 : 0, aimAngle: t * 0.04, aimDist: 6, buttons: t % 40 < 15 ? BUTTON.Fire : 0 });

describe("a server in this process", () => {
  test("the frame steps it: a command sampled in a frame is in the state that frame shows, and so is what it did", () => {
    const { server, driver, replica } = serve(YARD);
    const me = driver.you;
    const shots: number[] = [];
    replica.events.on("shot", (e, at) => {
      if (e.soldierId === me) shots.push(at.tick);
    });
    // The trigger goes down in this frame's command: the shot is heard, and its round is out of the magazine, before `advance` returns.
    expect(driver.advance(TICK_DT, () => only(me, { buttons: BUTTON.Fire }))).toBe(1);
    expect(shots).toEqual([1]);
    expect(replica.soldier(me)!.shotCount).toBe(1);
    expect(replica.stateHash()).toBe(server.sim.stateHash());
  });

  test("the view is the replica, and it is the same sim for the whole match: its records too, while they are there", () => {
    const { driver, replica } = serve(YARD);
    const me = replica.soldier(driver.you)!;
    const state = replica.state;
    const soldiers = replica.state.soldiers;
    for (let t = 1; t <= 200; t++) driver.advance(TICK_DT, () => playing(driver.you, t));
    expect(driver.view).toBe(replica);
    expect(driver.sim.state).toBe(state);
    expect(replica.state.soldiers).toBe(soldiers);
    expect(replica.soldier(driver.you)).toBe(me);
    expect(me.x).not.toBe(0);
    expect(replica.world.verify()).toEqual([]);
  });

  test("a listener that throws stops nobody: every listener hears every event, the server plays on, and the game's own call is told", () => {
    const { server, driver, replica } = serve(YARD);
    const other = join(server, { seat: { soldier: -1, operator: false } });
    const heard: string[] = [];
    replica.events.on("flashlight", () => {
      heard.push("first");
      throw new Error("a broken system");
    });
    replica.events.on("flashlight", () => void heard.push("second"));
    const elsewhere: Heard[] = [];
    hear(other.driver.sim, () => elsewhere);
    expect(() => driver.advance(TICK_DT, () => only(driver.you, { buttons: BUTTON.Flashlight }))).toThrow("a broken system");
    expect(heard).toEqual(["first", "second"]);
    // The tick was made and sent whole, to everyone.
    expect([server.sim.state.tick, replica.state.tick, other.driver.sim.state.tick]).toEqual([1, 1, 1]);
    expect(elsewhere.some((e) => e.type === "flashlight")).toBe(true);
    expect(replica.stateHash()).toBe(server.sim.stateHash());
    // And the next frame is a frame like any other.
    expect(driver.advance(TICK_DT, () => NONE)).toBe(1);
  });
});

describe("a server elsewhere (a link that delivers later)", () => {
  /** A server stepped by the test, and a client whose driver is not handed it: all it knows comes over the link, on `flush`. */
  function remote() {
    const made = serve(YARD, { remote: true, link: { deferred: true, copy: "json" } });
    return { ...made, me: made.driver.you };
  }

  test("the hello comes over the link; states are shown as they arrive, in order, every event once", () => {
    const link = loopback<ClientMessage, ServerMessage>({ deferred: true, copy: "json" });
    const server = new MatchServer(YARD);
    const driver = new ReplicaDriver(link.client, { map: (id) => parseMap(mapById(id)), timed: false });
    server.connect(link.server, { soldier: server.players[0]!, operator: true });
    expect(driver.joined).toBe(false);
    expect(() => driver.sim).toThrow("no hello");
    link.flush();
    expect(driver.joined).toBe(true);
    const replica = driver.sim;
    const truth: Heard[] = [];
    const heard: Heard[] = [];
    hear(server.sim, () => truth);
    hear(replica, () => heard);
    // The server runs on its own clock; three of its ticks are on the way when the client next looks.
    for (let t = 0; t < 3; t++) server.step();
    expect(replica.state.tick).toBe(0);
    link.flush();
    expect(replica.state.tick).toBe(3);
    expect(driver.advance(0, () => NONE)).toBe(3);
    expect(driver.advance(0, () => NONE)).toBe(0);
    for (let t = 0; t < 120; t++) {
      server.step();
      if (t % 3 === 0) link.flush();
    }
    link.flush();
    expect(replica.stateHash()).toBe(server.sim.stateHash());
    expect(heard.map((e) => `${e.tick}.${e.seq} ${e.type}`)).toEqual(truth.map((e) => `${e.tick}.${e.seq} ${e.type}`));
    expect(heard.length).toBeGreaterThan(10);
  });

  test("the client's commands go out at its own 64 Hz, stamped; the server takes them as its ticks come", () => {
    const { server, driver, link, me } = remote();
    // A frame of three client ticks: three command messages on their way, none taken yet.
    expect(driver.advance(TICK_DT * 3, () => only(me, { moveX: 1 }))).toBe(0);
    expect(link.stats.up).toBe(3);
    link.flush();
    for (let t = 0; t < 3; t++) server.step();
    link.flush();
    expect(driver.advance(0, () => NONE)).toBe(3);
    expect(driver.ack).toBe(3);
    expect(driver.sim.soldier(me)!.vx).toBeGreaterThan(0);
    expect(driver.sim.soldier(me)!.x).toBe(server.sim.soldier(me)!.x);
  });

  test("an action's answer is not known when `dispatch` returns; what it did arrives with the server's next word", () => {
    const { server, driver, link, replica } = remote();
    const heard: Heard[] = [];
    hear(replica, () => heard);
    expect(driver.dispatch({ type: "addSoldier", init: { name: "Late", team: 1, isBot: true } })).toBeUndefined();
    expect(server.sim.state.soldiers.some((s) => s.name === "Late")).toBe(false);
    link.flush();
    expect(server.sim.state.soldiers.some((s) => s.name === "Late")).toBe(true);
    expect(replica.state.soldiers.some((s) => s.name === "Late")).toBe(true);
    expect(heard.map((e) => e.type)).toEqual(["spawn"]);
    // The pace is the server's word too: asked for, and the client's once the server says so.
    driver.timeScale = 0.5;
    expect(driver.timeScale).toBe(1);
    link.flush();
    expect([driver.timeScale, server.timeScale]).toEqual([0.5, 0.5]);
    expect(driver.authority()).toBeUndefined();
  });

  test("a link that hands a reliable message over out of turn is found out", () => {
    const link = loopback<ClientMessage, ServerMessage>();
    const server = new MatchServer(YARD);
    const driver = new ReplicaDriver(link.client, { map: () => server.sim.map.data, server });
    server.connect(link.server, { operator: true });
    link.server.send({ t: "clock", n: 7, scale: 1 });
    expect(() => driver.advance(0, () => NONE)).toThrow("came after its message 1");
  });

  test("a server of another build's protocol is not joined: whoever asks for the replica is told why", () => {
    const link = loopback<ClientMessage, ServerMessage>();
    const server = new MatchServer(YARD);
    const driver = new ReplicaDriver(link.client, { map: () => server.sim.map.data });
    // (A hello as a server of the next protocol would send it.)
    link.server.send({ t: "hello", n: 1, protocol: PROTOCOL + 1, you: -1, operator: false, scale: 1, snapshot: server.sim.snapshot(), step: 0 });
    expect(driver.joined).toBe(false);
    expect(() => driver.sim).toThrow(`speaks protocol ${PROTOCOL + 1}`);
    expect(() => driver.sim).toThrow("no hello");
  });
});

describe("replays through the server", () => {
  const recipe: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 31, options: { players: [{ name: "P", team: 0 }] } };

  /** A match on a recording server, played for `ticks` by a client that runs, fires and asks for things. */
  function recorded(ticks: number) {
    const { server, driver } = serve({ ...recipe, map: DUST_YARD }, { record: recipe, link: { copy: "json" } });
    for (let t = 1; t <= ticks; t++) {
      if (t === 60) driver.dispatch({ type: "give", id: driver.you, item: "scattergun" });
      if (t === 130) driver.dispatch({ type: "setRules", rules: { friendlyFire: true } });
      driver.advance(TICK_DT, () => playing(driver.you, t));
    }
    // An action taken after the last step is the replay's too.
    driver.dispatch({ type: "setTimeOfDay", hour: 4 });
    const replay = driver.recording()!;
    return { replay, hash: server.sim.stateHash(), you: driver.you };
  }

  test("a server records the match it steps: the commands it took, the actions it was asked for, the hashes on the way", () => {
    const { replay, hash } = recorded(300);
    expect(replay.steps).toBe(300);
    expect(replay.final).toBe(hash);
    expect(replay.actions.map(([step, a]) => `${step} ${a.type}`)).toEqual(["60 give", "130 setRules", "301 setTimeOfDay"]);
    expect(replay.commands.length).toBeGreaterThan(100);
    // It plays on a plain sim, headless, to every recorded hash.
    expect(playReplay(parseReplay(encodeReplay(replay)), mapById)).toMatchObject({ ok: true, steps: 300, final: hash });
    // A server that was not asked to keeps none.
    expect(serve(YARD).driver.recording()).toBeNull();
  }, 60_000);

  test("a server plays one back: its ticks take the recorded inputs, its clients only watch, and at the end the world stands", () => {
    const { replay, hash } = recorded(200);
    const { server, driver, replica } = serve(replayMatch(replay, mapById), { playback: parseReplay(encodeReplay(replay)), seat: { soldier: -1, operator: true } });
    expect(server.playback).toMatchObject({ step: 0, steps: 200, over: false, differsAt: -1, problems: [] });
    let frames = 0;
    while (!server.playback!.over && frames < 1000) {
      // The page's own keys are pressed all the while, and its panels ask for things: a replay takes none of it.
      if (frames === 50) expect(driver.dispatch({ type: "setRules", rules: { godMode: true } })).toBe(false);
      driver.advance(1 / 60, () => only(1, { moveX: -1, buttons: BUTTON.Fire }));
      frames++;
    }
    expect(server.playback).toMatchObject({ step: 200, over: true, differsAt: -1 });
    expect([server.sim.stateHash(), replica.stateHash()]).toEqual([hash, hash]);
    expect(replica.rules.godMode).toBe(false);
    expect(replica.state.env!.hour).toBe(4);
    // Over: the world stands, however long the page stays open.
    for (let f = 0; f < 30; f++) expect(driver.advance(1 / 60, () => NONE)).toBe(0);
    expect(driver.alpha).toBe(1);
    expect(replica.state.tick).toBe(200);
  }, 60_000);

  test("slow motion and pause are the viewer's; a replay that is not this build's is told the step it parts at", () => {
    const { replay } = recorded(200);
    const other = { ...replay, hashes: replay.hashes.map((h, i) => (i === 1 ? h ^ 1 : h)) };
    const { server, driver } = serve(replayMatch(other, mapById), { playback: other, seat: { soldier: -1, operator: true } });
    const frames = (n: number): void => {
      for (let f = 0; f < n; f++) driver.advance(TICK_DT, () => NONE);
    };
    frames(10);
    driver.timeScale = 0.5;
    frames(10);
    expect(server.playback!.step).toBe(15);
    driver.timeScale = 0;
    frames(10);
    expect(server.playback!.step).toBe(15);
    driver.timeScale = 1;
    frames(200);
    expect(server.playback).toMatchObject({ over: true, differsAt: 2 * other.hashEvery });
  }, 60_000);

  test("createMatch on the replay's recipe is what the server replays on: the same players", () => {
    const { replay, you } = recorded(10);
    expect(createMatch({ ...replay.recipe, map: DUST_YARD }).players).toEqual([you]);
  });
});
