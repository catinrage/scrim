/**
 * Events after the step (docs/plan M3.7, defect H5; sim/sim.ts `emit`,
 * core/events.ts): listeners are called once a tick is whole, in emission
 * order, each one isolated; every event comes with its stamp — its tick and
 * its number within it — beside its fields, which stay exactly what was
 * emitted; and a listener can no longer change what a tick computes.
 */
import { describe, expect, test } from "bun:test";
import { Emitter, type EventStamp } from "../src/core/events";
import { BUTTON } from "../src/sim/command";
import type { SimEvent, SimEventMap, SimEventType, StampedEvent } from "../src/sim/events";
import { makeNoise } from "../src/sim/noise";
import type { Sim } from "../src/sim/sim";
import { addAt, cmd, rangeSim } from "./sim-fixtures";

/** No event's own fields use the names of its type and its stamp (a new event that did would not compile here), so one record can hold all three. */
type Clash = { [K in SimEventType]: keyof SimEventMap[K] & ("type" | "tick" | "seq") }[SimEventType];
const NO_CLASH: [Clash] extends [never] ? true : false = true;

/** What a recorder keeps of every event: the event and its stamp in one record. */
function recorder(sim: Sim): StampedEvent[] {
  const out: StampedEvent[] = [];
  sim.events.onAny((type, payload, stamp) => out.push({ type, ...payload, ...stamp } as StampedEvent));
  return out;
}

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
    const heard: SimEvent[] = [];
    const logSeen: number[] = [];
    sim.events.onAny((type, payload) => {
      heard.push({ type, ...payload } as SimEvent);
      logSeen.push(sim.log.length);
    });
    let events = 0;
    for (let t = 0; t < 40; t++) {
      heard.length = 0;
      logSeen.length = 0;
      step();
      // Every call saw the whole tick's log already; and what was handed out is the log, event for event.
      expect(logSeen.every((n) => n === sim.log.length)).toBe(true);
      expect(heard).toEqual(sim.log);
      events += heard.length;
    }
    expect(events).toBeGreaterThan(20);
    expect(sim.state.tick).toBe(40);
  });

  test("a listener gets the event's fields exactly as they were emitted: no type, no stamp among them", () => {
    const sim = rangeSim();
    const me = addAt(sim, 20.5, 4.5);
    const seen: unknown[] = [];
    sim.events.on("noise", (e) => seen.push(e));
    makeNoise(sim, { x: 12, y: 4, reach: 7, by: me.id, source: "test-door" });
    expect(seen).toEqual([{ x: 12, y: 4, z: 0, reach: 7, by: me.id, source: "test-door", sourceId: -1 }]);
    // And the log's record is the event with its type, as ever.
    expect(sim.log.at(-1)).toEqual({ type: "noise", x: 12, y: 4, z: 0, reach: 7, by: me.id, source: "test-door", sourceId: -1 });
  });

  test("a type's own listeners and the listeners of every event get the same event, with the same stamp", () => {
    const { sim, step } = duel();
    const shots: EventStamp[] = [];
    const all: EventStamp[] = [];
    sim.events.on("shot", (_e, at) => shots.push(at));
    sim.events.onAny((type, _payload, at) => {
      if (type === "shot") all.push(at);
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

describe("every event comes with its tick and its number within it", () => {
  test("a step's events are stamped with its tick, numbered from 0 in emission order", () => {
    const { sim, step } = duel();
    const heard = recorder(sim);
    step();
    for (let t = 2; t <= 60; t++) {
      heard.length = 0;
      step();
      expect(heard.length).toBe(sim.log.length);
      expect(heard.every((e) => e.tick === t)).toBe(true);
      expect(heard.map((e) => e.seq)).toEqual(heard.map((_, i) => i));
    }
  });

  test("a listener that ignores the stamp subscribes as before", () => {
    const { sim, step } = duel();
    const stamps: [number, number][] = [];
    const ignoring: number[] = [];
    sim.events.on("shot", (_e, at) => stamps.push([at.tick, at.seq]));
    sim.events.on("shot", (e: SimEventMap["shot"]) => ignoring.push(e.soldierId));
    step(20);
    expect(stamps.length).toBe(ignoring.length);
    expect(stamps.length).toBeGreaterThan(1);
    for (const [tick, seq] of stamps) expect(Number.isInteger(tick) && tick >= 1 && tick <= 20 && Number.isInteger(seq) && seq >= 0).toBe(true);
  });

  test("an action's events carry the tick it takes effect on: the one to come, and the step numbers on from them", () => {
    const { sim, step } = duel();
    step(5);
    const heard = recorder(sim);
    // Between two ticks: applied at once, heard at once, stamped with tick 6.
    const id = sim.dispatch({ type: "addSoldier", init: { name: "late", team: 1, isBot: true, x: 40.5, y: 2.5 } })!;
    expect(heard.map((e) => [e.type, e.tick, e.seq])).toEqual([["spawn", 6, 0]]);
    expect(sim.dispatch({ type: "give", id, item: "longshot" })).toBe(true);
    const before = heard.length;
    expect(before).toBeGreaterThan(1);
    step();
    // The step's own events go on from there, in the same tick.
    expect(heard.length).toBe(before + sim.log.length);
    expect(heard.every((e) => e.tick === 6)).toBe(true);
    expect(heard.map((e) => e.seq)).toEqual(heard.map((_, i) => i));
    // And the same actions handed to the step itself give the same events with the same stamps.
    const twin = duel();
    twin.step(5);
    const again = recorder(twin.sim);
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
    const errors: [string, string, number][] = [];
    sim.events.onError = (error, type, _payload, stamp) => errors.push([String(error), type, stamp.tick]);
    sim.events.on("step", () => {
      throw new Error("no footsteps here");
    });
    let steps = 0;
    sim.events.on("step", () => steps++);
    step(120);
    expect(steps).toBeGreaterThan(2);
    expect(errors.length).toBe(steps);
    expect(errors[0]!.slice(0, 2)).toEqual(["Error: no footsteps here", "step"]);
    expect(errors.every(([, , tick]) => tick >= 1 && tick <= 120)).toBe(true);
  });

  test("a host whose `onError` breaks too stops nothing: every listener still hears every event, and its error is the one thrown", () => {
    const { sim, step } = duel();
    sim.events.onError = () => {
      throw new Error("the error handler broke");
    };
    sim.events.on("step", () => {
      throw new Error("no footsteps here");
    });
    let steps = 0;
    let all = 0;
    sim.events.on("step", () => steps++);
    sim.events.onAny((type) => {
      if (type === "step") all++;
    });
    // (Two handlers of `step`, one of every event.)
    expect(sim.events.listeners).toBe(3);
    let thrown = 0;
    for (let t = 0; t < 120; t++) {
      try {
        step();
      } catch (err) {
        expect(String(err)).toContain("the error handler broke");
        thrown++;
      }
    }
    expect(steps).toBeGreaterThan(2);
    expect(all).toBe(steps);
    // (One throw a tick, however many footsteps fell in it.)
    expect(thrown).toBeGreaterThan(2);
    expect(thrown).toBeLessThanOrEqual(steps);
    expect(sim.state.tick).toBe(120);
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

describe("the emitter on its own", () => {
  test("an event handed in from outside reaches the listeners alone: stamped, never logged, and nothing in the sim hears it", () => {
    const { sim, step } = duel();
    step(4);
    const hash = sim.stateHash();
    const logged = sim.log.length;
    const heard: [SimEventMap["explode"], EventStamp][] = [];
    sim.events.on("explode", (e, at) => heard.push([e, at]));
    const blast = { grenadeId: 9, ownerId: -1, x: 20, y: 4, z: 0.1, radius: 4.5 };
    sim.events.emit("explode", blast);
    expect(heard).toEqual([[blast, { tick: 5, seq: 0 }]]);
    expect(sim.log.length).toBe(logged);
    expect(sim.stateHash()).toBe(hash);
  });

  test("a replica hands its listeners a server's events with the stamps the server gave them", () => {
    const { sim, step } = duel();
    const sent = recorder(sim);
    step(30);
    const replica = new Emitter<SimEventMap>();
    const heard: StampedEvent[] = [];
    const hits: number[] = [];
    replica.onAny((type, payload, stamp) => heard.push({ ...payload, type, tick: stamp.tick, seq: stamp.seq } as StampedEvent));
    replica.on("hit", (_e, at) => hits.push(at.tick));
    for (const e of JSON.parse(JSON.stringify(sent)) as StampedEvent[]) replica.emit(e.type, e, { tick: e.tick, seq: e.seq });
    expect(heard).toEqual(sent);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits).toEqual(sent.filter((e) => e.type === "hit").map((e) => e.tick));
  });

  test("a stopped listener hears no more; one given no stamp counts its own", () => {
    const events = new Emitter<SimEventMap>();
    const seqs: number[] = [];
    const off = events.on("leave", (_e, at) => seqs.push(at.seq));
    events.emit("leave", { soldierId: 1 });
    events.emit("leave", { soldierId: 1 });
    off();
    events.emit("leave", { soldierId: 1 });
    expect(seqs).toEqual([0, 1]);
  });
});
