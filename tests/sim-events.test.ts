/**
 * Events after the step (docs/plan M3.7, defect H5; sim/event-channel.ts):
 * listeners are called once a tick is whole, in emission order, each one
 * isolated; every event carries its tick and its number within it; and a
 * listener can no longer change what a tick computes.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { EventChannel } from "../src/sim/event-channel";
import type { LoggedEvent, SimEventMap, SimEventType } from "../src/sim/events";
import type { Sim } from "../src/sim/sim";
import { addAt, cmd, rangeSim } from "./sim-fixtures";

/** No event's own fields use the names of its type and its stamp (a new event that did would not compile here). */
type Clash = { [K in SimEventType]: keyof SimEventMap[K] & ("type" | "tick" | "seq") }[SimEventType];
const NO_CLASH: [Clash] extends [never] ? true : false = true;

/** A duel on the range: a rifleman firing at a bot that hears, sees and shoots back. */
function duel(): { sim: Sim; step: (n?: number) => void } {
  const sim = rangeSim({ rules: { infiniteAmmo: true } });
  const me = addAt(sim, 5.5, 4.5, { primary: "carbine" });
  addAt(sim, 30.5, 4.5, { team: 1, isBot: true, aim: Math.PI, primary: "carbine" });
  const fire = cmd({ buttons: BUTTON.Fire, aimAngle: 0, aimDist: 25, moveX: 1 });
  return {
    sim,
    step: (n = 1) => {
      for (let i = 0; i < n; i++) sim.step(new Map([[me.id, fire]]));
    },
  };
}

describe("listeners run once the tick is whole", () => {
  test("a listener is called after the step's last event was emitted, with the events in the order they were", () => {
    expect(NO_CLASH).toBe(true);
    const { sim, step } = duel();
    const heard: LoggedEvent[] = [];
    const logSeen: number[] = [];
    sim.events.onAny((e) => {
      heard.push(e);
      logSeen.push(sim.log.length);
    });
    for (let t = 0; t < 40; t++) {
      heard.length = 0;
      logSeen.length = 0;
      step();
      // Every call saw the whole tick's log already; and what was handed out is the log, event for event.
      expect(logSeen.every((n) => n === sim.log.length)).toBe(true);
      expect(heard.length).toBe(sim.log.length);
      expect(heard.every((e, i) => e === sim.log[i])).toBe(true);
    }
    expect(sim.state.tick).toBe(40);
  });

  test("a type's own listeners and the listeners of every event get the same event", () => {
    const { sim, step } = duel();
    const shots: number[] = [];
    const all: number[] = [];
    sim.events.on("shot", (e) => shots.push(e.seq));
    sim.events.onAny((e) => {
      if (e.type === "shot") all.push(e.seq);
    });
    step(30);
    expect(shots.length).toBeGreaterThan(2);
    expect(all).toEqual(shots);
  });

  test("stepping the sim from a listener is refused", () => {
    const { sim, step } = duel();
    let error: unknown = null;
    sim.events.on("shot", () => {
      try {
        sim.step(new Map());
      } catch (err) {
        error ??= err;
      }
    });
    step(10);
    expect(String(error)).toContain("Sim.step while a tick runs");
    expect(sim.state.tick).toBe(10);
  });
});

describe("every event carries its tick and its number within it", () => {
  test("a step's events are stamped with its tick, numbered from 0 in emission order", () => {
    const { sim, step } = duel();
    step();
    for (let t = 2; t <= 60; t++) {
      step();
      expect(sim.log.every((e) => e.tick === t)).toBe(true);
      expect(sim.log.map((e) => e.seq)).toEqual(sim.log.map((_, i) => i));
    }
  });

  test("a listener gets the stamp with the event's own fields, and may ignore it", () => {
    const { sim, step } = duel();
    const stamps: [number, number][] = [];
    const ignoring: number[] = [];
    sim.events.on("shot", (e) => stamps.push([e.tick, e.seq]));
    sim.events.on("shot", (e: SimEventMap["shot"]) => ignoring.push(e.soldierId));
    step(20);
    expect(stamps.length).toBe(ignoring.length);
    expect(stamps.length).toBeGreaterThan(1);
    for (const [tick, seq] of stamps) expect(Number.isInteger(tick) && tick >= 1 && tick <= 20 && Number.isInteger(seq) && seq >= 0).toBe(true);
  });

  test("an action's events carry the tick it takes effect on: the one to come, and the step numbers on from them", () => {
    const { sim, step } = duel();
    step(5);
    const heard: LoggedEvent[] = [];
    sim.events.onAny((e) => heard.push(e));
    // Between two ticks: applied at once, heard at once, stamped with tick 6.
    const id = sim.dispatch({ type: "addSoldier", init: { name: "late", team: 1, isBot: true, x: 40.5, y: 2.5 } })!;
    expect(heard.map((e) => [e.type, e.tick, e.seq])).toEqual([["spawn", 6, 0]]);
    expect(sim.dispatch({ type: "give", id, item: "longshot" })).toBe(true);
    const before = heard.length;
    expect(heard.slice(1).every((e) => e.tick === 6)).toBe(true);
    expect(heard.map((e) => e.seq)).toEqual(heard.map((_, i) => i));
    step();
    // The step's own events go on from there, in the same tick.
    expect(sim.log[0]).toBe(heard[before]!);
    expect(heard.every((e) => e.tick === 6)).toBe(true);
    expect(heard.map((e) => e.seq)).toEqual(heard.map((_, i) => i));
    // And the same action handed to the step itself gives the same stamps.
    const twin = duel();
    twin.step(5);
    const again: LoggedEvent[] = [];
    twin.sim.events.onAny((e) => again.push(e));
    const me = twin.sim.state.soldiers[0]!;
    twin.sim.step(new Map([[me.id, cmd({ buttons: BUTTON.Fire, aimAngle: 0, aimDist: 25, moveX: 1 })]]), [
      { type: "addSoldier", init: { name: "late", team: 1, isBot: true, x: 40.5, y: 2.5 } },
      { type: "give", id, item: "longshot" },
    ]);
    expect(again).toEqual(heard);
    expect(twin.sim.stateHash()).toBe(sim.stateHash());
  });
});

describe("each listener is isolated", () => {
  test("one that throws stops neither the others nor the sim: the tick is whole, and what it threw is thrown once all have run", () => {
    const calm = duel();
    const broken = duel();
    let before = 0;
    let after = 0;
    broken.sim.events.on("shot", () => before++);
    broken.sim.events.on("shot", () => {
      throw new Error("a listener broke");
    });
    broken.sim.events.on("shot", () => after++);
    let thrown = 0;
    for (let t = 0; t < 80; t++) {
      calm.step();
      try {
        broken.step();
      } catch (err) {
        expect(String(err)).toContain("a listener broke");
        thrown++;
      }
      // The bots heard every shot, the spawn guards ended, everyone moved: the state is the undisturbed sim's.
      expect(broken.sim.stateHash()).toBe(calm.sim.stateHash());
    }
    expect(thrown).toBeGreaterThan(3);
    expect(before).toBeGreaterThanOrEqual(thrown);
    expect(after).toBe(before);
    expect(broken.sim.state.tick).toBe(80);
  });

  test("a host that takes the errors (`onError`) gets each one with its event, and the step never throws", () => {
    const { sim, step } = duel();
    const errors: [string, string][] = [];
    sim.events.onError = (error, event) => errors.push([String(error), event.type]);
    sim.events.on("step", () => {
      throw new Error("no footsteps here");
    });
    let steps = 0;
    sim.events.on("step", () => steps++);
    step(120);
    expect(steps).toBeGreaterThan(2);
    expect(errors.length).toBe(steps);
    expect(errors[0]).toEqual(["Error: no footsteps here", "step"]);
  });

  test("an action a listener dispatches waits for the next tick, even between two ticks", () => {
    const { sim, step } = duel();
    step(3);
    let answer: unknown = "unset";
    sim.events.on("spawn", () => {
      answer = sim.dispatch({ type: "setRules", rules: { armour: true } });
    });
    sim.dispatch({ type: "addSoldier", init: { name: "late", team: 1, isBot: true, x: 40.5, y: 2.5 } });
    expect(answer).toBeUndefined();
    expect(sim.rules.armour).toBe(false);
    step();
    expect(sim.rules.armour).toBe(true);
    expect(sim.actionLog.at(-1)).toEqual({ tick: 4, action: { type: "setRules", rules: { armour: true } } });
  });
});

describe("the channel on its own", () => {
  test("an event handed in from outside reaches the listeners alone: stamped, never logged, and nothing in the sim hears it", () => {
    const { sim, step } = duel();
    step(4);
    const hash = sim.stateHash();
    const logged = sim.log.length;
    const heard: LoggedEvent[] = [];
    sim.events.on("explode", (e) => heard.push({ ...e, type: "explode" }));
    sim.events.emit("explode", { grenadeId: 9, ownerId: -1, x: 20, y: 4, z: 0.1, radius: 4.5 });
    expect(heard).toMatchObject([{ type: "explode", grenadeId: 9, tick: 5, x: 20 }]);
    expect(sim.log.length).toBe(logged);
    expect(sim.stateHash()).toBe(hash);
  });

  test("a replica hands its listeners a server's events as they were stamped (`publish`)", () => {
    const { sim, step } = duel();
    const sent: LoggedEvent[] = [];
    sim.events.onAny((e) => sent.push(e));
    step(30);
    const replica = new EventChannel();
    const heard: LoggedEvent[] = [];
    const hits: number[] = [];
    replica.onAny((e) => heard.push(e));
    replica.on("hit", (e) => hits.push(e.tick));
    for (const e of JSON.parse(JSON.stringify(sent)) as LoggedEvent[]) replica.publish(e);
    expect(heard).toEqual(sent);
    expect(hits).toEqual(sent.filter((e) => e.type === "hit").map((e) => e.tick));
  });

  test("a stopped listener hears no more", () => {
    const channel = new EventChannel();
    let n = 0;
    const off = channel.on("leave", () => n++);
    channel.emit("leave", { soldierId: 1 });
    off();
    channel.emit("leave", { soldierId: 1 });
    expect(n).toBe(1);
  });
});
