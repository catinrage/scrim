/**
 * A delta that knows its records (net/delta-plan.ts; docs/plan M8a "the counters that tick"): fields that move by
 * themselves are left out of the patch and stepped by the client; fields the client is not sent are passed over;
 * fields with a precision travel when they have moved more than half a step of it. Checked here on records made for
 * the purpose — every kind of step, to the bit — and then over whole bot matches in every mode, through a real
 * server, the wire and real replicas: tick by tick a client's replica is the state its server holds that it has, and
 * that is what the server would send it whole.
 */
import { describe, expect, test } from "bun:test";
import { ReplicaDriver } from "../src/client/replica-driver";
import { shares } from "../src/client/listen";
import { applyPatch, diffInto, plainOf, shadowOf, type StatePatch } from "../src/net/delta";
import { Plan, ticksBetween, TICKS_MOST, type View } from "../src/net/delta-plan";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage, StateMessage } from "../src/net/protocol";
import { statePlan, stepsSignature } from "../src/net/state-plan";
import { MatchServer } from "../src/server/match-server";
import type { SeatView, ShareFilter } from "../src/server/seat";
import { ENTITY_PRECISION, KIND_PRECISION, SIGHTING_PRECISION, SOLDIER_PRECISION } from "../src/sim/field-precision";
import { hashValue } from "../src/sim/hash";
import { clonePlain } from "../src/sim/snapshot";
import type { SimState } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { MATCHES, type WireMatch } from "./wire-matches";

type Rec = Record<string, unknown>;
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A live record, its shadow under `plan` and a client's copy of it: `tick` sends what changed (through JSON) and applies it. */
function follow(live: Rec, plan: Plan, view?: View) {
  const shadow = shadowOf(live, plan, view);
  const copy = plainOf(shadow) as Rec;
  return {
    copy,
    /** What the server holds that the client has. */
    held: (): Rec => plainOf(shadow) as Rec,
    /** `ticks` ticks went by: the patch that was sent (null: none), applied to the copy. */
    tick(ticks = 1): StatePatch | null {
      const patch = json(diffInto(shadow, live, ticks, view));
      applyPatch(copy, patch, plan, ticks, view);
      if (hashValue(copy) !== hashValue(plainOf(shadow))) expect(copy).toEqual(plainOf(shadow) as Rec);
      return patch;
    },
  };
}

describe("a field that moves by itself", () => {
  const body = new Plan("body", {
    x: { step: { kind: "by", by: "vx" } },
    y: { step: { kind: "by", by: "vy" } },
    walked: { step: { kind: "path", of: ["x", "y"] } },
    age: { step: { kind: "up" } },
    rest: { step: { kind: "up", cap: 2 } },
    fuse: { step: { kind: "down" } },
    beat: { step: { kind: "count" } },
    seenAt: { step: { kind: "up", while: "seen" } },
  });
  const make = (): Rec => ({ id: 1, x: 3, y: 4, vx: 0.37, vy: -1.3, walked: 0, age: 0.5, rest: 1.98, fuse: 0.02, beat: 7, seen: true, seenAt: 9, name: "b" });
  /** One tick as a sim would step it, with the very sums the steps are declared to be. */
  const step = (r: Rec): void => {
    const x0 = r.x as number;
    const y0 = r.y as number;
    r.x = x0 + (r.vx as number) * TICK_DT;
    r.y = y0 + (r.vy as number) * TICK_DT;
    r.walked = (r.walked as number) + Math.hypot((r.x as number) - x0, (r.y as number) - y0);
    r.age = (r.age as number) + TICK_DT;
    r.rest = Math.min(2, (r.rest as number) + TICK_DT);
    r.fuse = Math.max(0, (r.fuse as number) - TICK_DT);
    r.beat = (r.beat as number) + 1;
    if (r.seen) r.seenAt = (r.seenAt as number) + TICK_DT;
  };

  test("is not in the patch while it keeps to its step: the client takes the step itself, to the bit", () => {
    const live = make();
    const f = follow(live, body);
    for (let t = 0; t < 200; t++) {
      step(live);
      expect(f.tick()).toBeNull();
      if (hashValue(f.copy) !== hashValue(live)) expect(f.copy).toEqual(live);
    }
    // Capped, held at 0, and still stepping.
    expect([f.copy.rest, f.copy.fuse, f.copy.beat]).toEqual([2, 0, 207]);
    expect(f.copy.x).toBe(live.x);
  });

  test("is sent the moment it does anything else, and steps on from there", () => {
    const live = make();
    const f = follow(live, body);
    step(live);
    live.fuse = 3;
    live.x = 10;
    expect(f.tick()).toEqual({ o: { x: 10, walked: live.walked as number, fuse: 3 } });
    step(live);
    expect(f.tick()).toBeNull();
    // The field it moves by changed, and the place moved by the new one (as a sim's does: the speed first, then the
    // place): the speed is what is sent, and the place follows it.
    live.vx = -2;
    step(live);
    expect(f.tick()).toEqual({ o: { vx: -2 } });
    step(live);
    expect(f.tick()).toBeNull();
    // It rests while what it moves while is false, and that is the only thing said.
    live.seen = false;
    step(live);
    expect(f.tick()).toEqual({ o: { seen: false } });
    step(live);
    expect(f.tick()).toBeNull();
    expect(f.copy.seenAt).toBe(live.seenAt);
    expect(hashValue(f.copy)).toBe(hashValue(live));
  });

  test("held where it was, it rests: said once, and it takes no step until it is next sent", () => {
    const live = make();
    const f = follow(live, body);
    step(live);
    expect(f.tick()).toBeNull();
    // The record stands still, its speed and all (a body remembered as it was last seen): each field that would have
    // moved is sent once, as the very value the client has, marked: it rests — and then nothing, however long it stands.
    const frozen = { ...live };
    const held = f.tick() as { o: Rec };
    // (What it walked follows its place by itself: no path, no step.)
    const resting = (v: unknown): Rec => ({ s: v });
    expect(held.o).toEqual({ x: resting(frozen.x), y: resting(frozen.y), age: resting(frozen.age), rest: resting(frozen.rest), fuse: resting(frozen.fuse), beat: resting(frozen.beat), seenAt: resting(frozen.seenAt) } as Rec);
    for (let t = 0; t < 50; t++) expect(f.tick()).toBeNull();
    expect(f.copy).toEqual(frozen);
    // It moves again: what moved is sent once more, and from there it steps by itself as before.
    step(live);
    const moved = f.tick() as { o: Rec };
    expect(Object.keys(moved.o).sort()).toEqual(["age", "beat", "fuse", "rest", "seenAt", "x", "y"]);
    for (let t = 0; t < 50; t++) {
      step(live);
      expect(f.tick()).toBeNull();
    }
    expect(hashValue(f.copy)).toBe(hashValue(live));
    // One field alone may rest (a timer that stopped while the rest runs on).
    const beat = live.beat;
    for (let t = 0; t < 5; t++) {
      step(live);
      live.beat = beat;
      expect(f.tick()).toEqual(t === 0 ? { o: { beat: { s: beat as number } } } : null);
    }
    step(live);
    expect(f.tick()).toEqual({ o: { beat: (beat as number) + 1 } });
    step(live);
    expect(f.tick()).toBeNull();
    expect(hashValue(f.copy)).toBe(hashValue(live));
  });

  test("takes as many steps as ticks went by; with none gone by, none — and what changed is sent", () => {
    const live = make();
    const f = follow(live, body);
    // Three ticks at once: each is taken by itself, as the sim took them — the path is the three ticks' own distances.
    for (let i = 0; i < 3; i++) step(live);
    expect(f.tick(3)).toBeNull();
    expect(hashValue(f.copy)).toBe(hashValue(live));
    // A place the patch names is there from the first of the ticks: the path has that tick's leap, then goes on with
    // the other axis' own steps.
    const [x0, y0, walked0] = [live.x as number, live.y as number, live.walked as number];
    step(live);
    live.vx = 0;
    live.x = x0 + 2;
    live.walked = walked0 + Math.hypot(2, (live.y as number) - y0);
    step(live);
    step(live);
    const leapt = f.tick(3) as { o: Rec };
    expect(Object.keys(leapt.o).sort()).toEqual(["vx", "x"]);
    expect(hashValue(f.copy)).toBe(hashValue(live));
    live.vx = 0.37;
    expect(f.tick(0)).toEqual({ o: { vx: 0.37 } });
    live.vy = 0;
    expect(f.tick(0)).toEqual({ o: { vy: 0 } });
    // No tick gone by (something changed between two ticks): nothing steps.
    live.name = "c";
    expect(f.tick(0)).toEqual({ o: { name: "c" } });
    expect(f.copy.age).toBe(live.age);
    step(live);
    const sent = f.tick(0) as { o: Rec };
    // (Everything that moved: its speed along y is 0, its capped timer is at its cap, its fuse has run out.)
    expect(Object.keys(sent.o).sort()).toEqual(["age", "beat", "seenAt", "walked", "x"]);
    expect(hashValue(f.copy)).toBe(hashValue(live));
  });

  test("ticks gone by are a small step forward, or none: a restart, a gap, a tick that is no number", () => {
    expect([ticksBetween(5, 6), ticksBetween(5, 5 + TICKS_MOST), ticksBetween(5, 5), ticksBetween(5, 4), ticksBetween(900, 0), ticksBetween(0, TICKS_MOST + 1), ticksBetween(1.5, 3), ticksBetween(undefined, 3), ticksBetween(Number.NaN, 3)]).toEqual([1, TICKS_MOST, 0, 0, 0, 0, 0, 0, 0]);
  });

  test("a record the patch brings whole is as the server has it: it takes no step that tick", () => {
    const state = { tick: 0, list: [make(), { ...make(), id: 2 }] };
    const plan = new Plan("state", { tick: { step: { kind: "count" } }, list: { each: body } });
    const f = follow(state, plan);
    state.tick++;
    state.list.forEach(step);
    state.list.splice(0, 1);
    state.list.push({ ...make(), id: 3, age: 100 });
    const patch = f.tick() as { o: { list: { k: string; l: number[]; u: unknown[] } } };
    expect(patch.o.list.l).toEqual([2, 3]);
    expect(patch.o.list.u[0]).toBe(3);
    expect(hashValue(f.copy)).toBe(hashValue(state));
    state.tick++;
    state.list.forEach(step);
    expect(f.tick()).toBeNull();
    expect(hashValue(f.copy)).toBe(hashValue(state));
  });

  test("a record that stands still sleeps, and wakes when a patch names it — between two ticks too — or when its list changes", () => {
    const thing = new Plan("thing", { x: { step: { kind: "by", by: "vx" } }, age: { step: { kind: "up", while: "lives" } } });
    const make = (id: number, vx = 0): Rec => ({ id, x: id, vx, age: 0, lives: false, tag: "t" });
    const state = { tick: 0, things: [make(1), make(2), make(3, 0.5), make(4)] };
    const plan = new Plan("state", { tick: { step: { kind: "count" } }, things: { each: thing } });
    const f = follow(state, plan);
    const tick = (ticks = 1): StatePatch | null => {
      if (ticks > 0) {
        state.tick += ticks;
        for (const t of state.things) {
          for (let i = 0; i < ticks; i++) t.x = (t.x as number) + (t.vx as number) * TICK_DT;
          if (t.lives) for (let i = 0; i < ticks; i++) t.age = (t.age as number) + TICK_DT;
        }
      }
      const patch = f.tick(ticks);
      if (hashValue(f.copy) !== hashValue(state)) expect(f.copy).toEqual(state);
      return patch;
    };
    // One moves, three stand: nothing is said, tick after tick, and the copy keeps up.
    for (let t = 0; t < 20; t++) expect(tick()).toBeNull();
    // Between two ticks one that stood is given a speed, another begins to live: said then, and they move from the next tick on.
    state.things[0]!.vx = -2;
    state.things[3]!.lives = true;
    expect(tick(0)).toEqual({ o: { things: { a: [0, { o: { vx: -2 } }, 3, { o: { lives: true } }] } } });
    for (let t = 0; t < 20; t++) expect(tick()).toBeNull();
    // It stops again (said once), stands for long, and is pushed by hand: said, and it stays where it was put.
    state.things[0]!.vx = 0;
    expect(tick()).toEqual({ o: { things: { a: [0, { o: { vx: 0 } }] } } });
    for (let t = 0; t < 20; t++) expect(tick()).toBeNull();
    state.things[0]!.x = 77;
    expect(tick()).toEqual({ o: { things: { a: [0, { o: { x: 77 } }] } } });
    for (let t = 0; t < 5; t++) expect(tick()).toBeNull();
    // The list changes: one goes, one comes moving, one comes at rest — each is where it should be from then on.
    state.things.splice(1, 1);
    state.things.push(make(9, 3), make(10));
    expect(tick()).not.toBeNull();
    for (let t = 0; t < 20; t++) expect(tick()).toBeNull();
    // Several ticks at once, and a field that is no step changing while everything sleeps.
    expect(tick(3)).toBeNull();
    state.things[1]!.tag = "u";
    expect(tick()).toEqual({ o: { things: { a: [1, { o: { tag: "u" } }] } } });
    // The copy filled anew (a root whose keys turned): what was known of it is not, and it keeps up all the same.
    const turned = { things: state.things, tick: state.tick };
    Object.assign(state, turned);
    for (let t = 0; t < 10; t++) tick();
    expect(hashValue(f.copy)).toBe(hashValue(state));
  });

  test("a step may read only fields that have none; a path's axes step before it", () => {
    expect(() => new Plan("bad", { a: { step: { kind: "up" } }, b: { step: { kind: "by", by: "a" } } })).toThrow("steps itself");
    expect(() => new Plan("bad", { walked: { step: { kind: "path", of: ["x", "y"] } }, x: { step: { kind: "up" } }, y: { step: { kind: "up" } } })).toThrow("declared before it");
    // A record without what a step reads: the field does not move, on either side.
    const live: Rec = { x: 1, walked: 2, seenAt: 3 };
    const f = follow(live, body);
    expect(f.tick()).toBeNull();
    expect(f.copy).toEqual({ x: 1, walked: 2, seenAt: 3 });
  });
});

describe("a field the client is not sent", () => {
  const item = new Plan("item", { uid: {}, def: {}, secret: { skip: true } }, "skip");
  const plan = new Plan(
    "soldier",
    {
      id: {},
      hp: {},
      mind: { skip: true, rest: () => null },
      dice: { skip: true, rest: () => 0 },
      own: { skip: true },
      items: { each: item },
    },
    "skip",
  );
  const make = (): Rec => ({ id: 1, hp: 100, mind: { mode: "patrol", path: [1, 2, 3] }, dice: 12345, own: 7, items: [{ uid: 1, def: "gun", secret: 9, later: true }], unclassed: "x" });

  test("is at rest in the client's copy, or not there — and never walked: it may be anything, change at will", () => {
    const live = make();
    const f = follow(live, plan);
    expect(f.copy).toEqual({ id: 1, hp: 100, mind: null, dice: 0, items: [{ uid: 1, def: "gun" }] });
    expect(Object.keys(f.copy)).toEqual(["id", "hp", "mind", "dice", "items"]);
    live.mind = { mode: "engage", path: [] };
    live.dice = 1;
    live.own = 8;
    live.unclassed = "y";
    (live.items as Rec[])[0]!.secret = 1;
    expect(f.tick()).toBeNull();
    live.hp = 60;
    (live.items as Rec[]).push({ uid: 2, def: "knife", secret: 3 });
    expect(f.tick()).toEqual({ o: { hp: 60, items: { k: "uid", l: [1, 2], u: [2, { s: { uid: 2, def: "knife" } }] } } });
    expect(f.copy).toEqual({ id: 1, hp: 60, mind: null, dice: 0, items: [{ uid: 1, def: "gun" }, { uid: 2, def: "knife" }] });
  });

  test("a record whose keys change goes whole, cut the same way", () => {
    const state = { list: [make()] };
    const f = follow(state, new Plan("state", { list: { each: plan } }));
    state.list[0]!.status = [1];
    const patch = f.tick() as { o: { list: { a: unknown[] } } };
    expect(patch.o.list.a).toEqual([0, { s: { id: 1, hp: 100, mind: null, dice: 0, items: [{ uid: 1, def: "gun" }] } }]);
  });

  test("with no plan every field is the client's, to the bit: plain data", () => {
    const live = make();
    const shadow = shadowOf(live);
    expect(plainOf(shadow)).toEqual(live);
    live.dice = 1;
    expect(diffInto(shadow, live)).toEqual({ o: { dice: 1 } });
  });
});

describe("a field with a precision", () => {
  const plan = new Plan("body", {
    x: { precision: 8, step: { kind: "by", by: "vx" } },
    vx: { precision: 4 },
    aim: { precision: 10 },
    name: { precision: 4 },
  });

  test("is sent when the client's has come more than half a step from it, rounded — and is never further off", () => {
    const live: Rec = { x: 10.123456, vx: 3.21, aim: 0.5, name: "n", hp: 0.123456789 };
    const f = follow(live, plan);
    // Rounded from the first: what is sent whole is what the client may hold. What has no precision is to the bit.
    expect(f.copy).toEqual({ x: Math.round(10.123456 * 256) / 256, vx: 3.1875, aim: 0.5, name: "n", hp: 0.123456789 });
    let sentX = 0;
    let sentAim = 0;
    for (let t = 0; t < 640; t++) {
      live.x = (live.x as number) + (live.vx as number) * TICK_DT;
      live.aim = 0.5 + Math.sin(t / 50) * 0.3;
      const o = (f.tick() as { o: Rec } | null)?.o ?? {};
      if (o.x !== undefined) sentX++;
      if (o.aim !== undefined) sentAim++;
      // What was sent is a short number: whole steps of its precision.
      if (typeof o.x === "number") expect(Number.isInteger(o.x * 256)).toBe(true);
      if (typeof o.aim === "number") expect(Number.isInteger(o.aim * 1024)).toBe(true);
      expect(Math.abs((f.copy.x as number) - (live.x as number))).toBeLessThanOrEqual(0.5 / 256);
      expect(Math.abs((f.copy.aim as number) - (live.aim as number))).toBeLessThanOrEqual(0.5 / 1024);
    }
    // The place rides its (rounded) speed: a correction now and then, not a value a tick. The aim swings: most ticks.
    expect(sentX).toBeLessThan(160);
    expect(sentX).toBeGreaterThan(0);
    expect(sentAim).toBeGreaterThan(300);
    // A value that stands still within half a step is never sent again.
    live.aim = (f.copy.aim as number) + 0.4 / 1024;
    live.vx = (f.copy.vx as number) + 0.02;
    live.x = f.copy.x as number;
    live.vx = 0;
    f.tick();
    live.aim = (f.copy.aim as number) - 0.3 / 1024;
    expect(f.tick()).toBeNull();
  });

  test("what is no number travels as it is", () => {
    const live: Rec = { x: null, vx: "fast", aim: Number.NaN, name: "n" };
    const f = follow(live, plan);
    expect(f.copy.x).toBeNull();
    live.x = 1.00001;
    live.aim = 2;
    live.name = "m";
    expect(f.tick()).toEqual({ o: { aim: 2, name: "m", x: 1.00001 } });
    live.aim = Number.NaN;
    expect(Number.isNaN((f.tick() as { o: Rec }).o.aim)).toBe(false);
  });
});

// ---------------------------------------------------------------- whole matches

interface Client {
  readonly seat: SeatView;
  readonly driver: ReplicaDriver;
  /** Its replica's state. */
  readonly state: () => SimState;
}

/** A server for `match` with a real client — a replica behind the wire — at every soldier and one that only watches; `shared`: the share the filter last answered each seat. */
function serve(match: WireMatch, precise: boolean) {
  const inner = shares(true);
  const shared = new Map<number, SimState>();
  const filter: ShareFilter = (seat, whole, sim) => {
    const share = inner.filter!(seat, whole, sim);
    shared.set(seat.id, share.state as SimState);
    return share;
  };
  const server = new MatchServer(match.recipe, { filter, left: inner.left!, known: true, precise });
  const ids = [...server.sim.state.soldiers.map((s) => s.id), -1];
  const messages: StateMessage[] = [];
  const clients: Client[] = ids.map((soldier) => {
    const link = loopback<ClientMessage, ServerMessage>({ copy: "wire" });
    const driver = new ReplicaDriver(link.client, { map: () => server.sim.map.data });
    const seat = server.connect(link.server, { soldier, operator: false });
    return { seat, driver, state: () => driver.sim.state as SimState };
  });
  // (What goes down the first client's link, to count what the steps leave out.)
  const first = loopback<ClientMessage, ServerMessage>();
  first.client.receive((m) => void (m.t === "state" && messages.push(m)));
  server.connect(first.server, { soldier: ids[0]!, operator: false });
  const send = (tick: number): void => {
    const driven = match.drive?.(server.sim, tick);
    if (!driven) return;
    for (const [id, command] of driven) {
      const at = ids.indexOf(id);
      if (at >= 0) (clients[at]!.driver as unknown as { link: { send(m: ClientMessage, lane: string): void } }).link.send({ t: "cmd", tick, commands: [[id, command]] }, "unreliable");
    }
  };
  return { server, clients, shared, messages, send };
}

const view = (seat: SeatView): View => ({ you: seat.soldier });
const within = (a: unknown, b: unknown, places: number): boolean => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 0.5 / 2 ** places + 1e-12;

/** Record `got` against `want`: the fields of `places` within half a step, every other field the same. */
function near(got: Rec, want: Rec, places: Readonly<Record<string, number | undefined>>, what: string): void {
  for (const key in want) {
    const p = places[key];
    const ok = p !== undefined && typeof want[key] === "number" ? within(got[key], want[key], p) : hashValue(got[key]) === hashValue(want[key]);
    if (!ok) expect({ what, key, got: got[key] }).toEqual({ what, key, got: want[key] });
  }
  expect(Object.keys(got)).toEqual(Object.keys(want));
}

describe("over whole bot matches, in every mode", () => {
  for (const match of MATCHES) {
    test(`${match.name}: each client's replica is what the server holds that it has, and that is what it would be sent whole — tick by tick`, () => {
      const { server, clients, shared, messages, send } = serve(match, false);
      const plan = statePlan({ known: true });
      const ticks = match.seconds * 64;
      for (let t = 1; t <= ticks; t++) {
        send(t);
        server.step();
        for (const c of clients) {
          const held = hashValue(server.heldBy(c.seat));
          if (hashValue(c.state()) !== held) throw new Error(`tick ${t}: the replica of the client at soldier ${c.seat.soldier} is not what the server holds that it has`);
          // What it would be sent whole, now: its share as the plan cuts it.
          const whole = plainOf(shadowOf(shared.get(c.seat.id)!, plan, view(c.seat)));
          if (hashValue(whole) !== held) expect(server.heldBy(c.seat)).toEqual(whole as SimState);
        }
      }
      // What moved by itself was not sent: the clock is in no patch, and a body's place in few.
      const patches = messages.map((m) => m.patch).filter((p) => p !== undefined && p !== null) as { o: Rec }[];
      expect(messages.length).toBe(ticks);
      expect(patches.filter((p) => p.o.tick !== undefined || p.o.time !== undefined).length).toBe(0);
      const text = JSON.stringify(patches);
      const places = (text.match(/"x":/g) ?? []).length;
      const aims = (text.match(/"aim":/g) ?? []).length;
      expect(places).toBeLessThan(aims);
    }, 180_000);
  }

  for (const match of [MATCHES[0]!, MATCHES[2]!]) {
    test(`${match.name}, at precision: each replica is what the server holds that it has; its own soldier to the bit, the rest within half a step`, () => {
      const { server, clients, shared, send } = serve(match, true);
      const exact = statePlan({ known: true });
      const ticks = Math.min(match.seconds, 8) * 64;
      let rounded = 0;
      for (let t = 1; t <= ticks; t++) {
        send(t);
        server.step();
        for (const c of clients) {
          const got = c.state();
          if (hashValue(got) !== hashValue(server.heldBy(c.seat))) throw new Error(`tick ${t}: the replica of the client at soldier ${c.seat.soldier} is not what the server holds that it has`);
          // The truth it is near: its share, cut and to the bit.
          const truth = plainOf(shadowOf(shared.get(c.seat.id)!, exact, view(c.seat))) as SimState;
          expect(got.soldiers.map((s) => s.id)).toEqual(truth.soldiers.map((s) => s.id));
          for (const [i, s] of truth.soldiers.entries()) {
            const mine = s.id === c.seat.soldier;
            near(got.soldiers[i] as unknown as Rec, s as unknown as Rec, mine ? {} : SOLDIER_PRECISION, `tick ${t}, ${mine ? "its own soldier" : "another's body"}`);
            if (!mine && got.soldiers[i]!.aim !== s.aim) rounded++;
          }
          expect(got.entities.map((e) => e.id)).toEqual(truth.entities.map((e) => e.id));
          for (const [i, e] of truth.entities.entries()) near(got.entities[i] as unknown as Rec, e as unknown as Rec, { ...ENTITY_PRECISION, ...KIND_PRECISION[e.kind] }, `tick ${t}, a ${e.kind}`);
          for (const [i, r] of truth.sightings.entries()) near(got.sightings[i] as unknown as Rec, r as unknown as Rec, SIGHTING_PRECISION, `tick ${t}, a sighting`);
          // Everything else of the state: to the bit.
          const rest = (st: SimState): Rec => ({ ...st, soldiers: null, entities: null, sightings: null });
          if (hashValue(rest(got)) !== hashValue(rest(truth))) expect(rest(got)).toEqual(rest(truth));
        }
      }
      // (It did round: others' bodies are not the truth to the bit.)
      expect(rounded).toBeGreaterThan(100);
    }, 180_000);
  }

  test("what steps is one value: two builds that would step differently differ by it", () => {
    const signature = stepsSignature() as Record<string, Rec>;
    expect(Object.keys(signature)).toEqual(["state", "soldier", "entity", "kinds", "sighting"]);
    expect(signature.state).toEqual({ tick: { kind: "count" }, time: { kind: "up" } });
    const other = clonePlain(signature);
    (other.soldier as Rec).hp = { kind: "down" };
    expect(hashValue(other)).not.toBe(hashValue(signature));
  });
});
