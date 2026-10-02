/**
 * Prediction's seam (sim/soldier-step.ts, sim/predict.ts; docs/plan D1, the
 * network spike's answer 3): a client takes its own soldier's step on a
 * replica — a never-stepped sim loaded from the server's states — with a
 * context that keeps the step's events, spawns, blows and dice to itself.
 *
 * A busy player's every step is predicted on a replica beside the server
 * that then takes it: nothing in the replica but the soldier is written, and
 * the soldier comes out as the server's does, to the bit, unless something
 * outside its step touched it (a blow, a status, a death).
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { ANNEX, TEST_ANNEX } from "../src/maps/test-annex";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { applyStatus } from "../src/sim/damage/status";
import { debugAction } from "../src/sim/debug-ops";
import { PICKUP, RACK } from "../src/sim/drops";
import { hashValue } from "../src/sim/hash";
import { parseMap } from "../src/sim/map-parser";
import { saidAtOnce, SERVERS_WORD } from "../src/client/net/prediction-events";
import { BODY as SHOWN_BODY, HANDS as SHOWN_HANDS, HELD, UNSHOWN } from "../src/client/net/prediction-record";
import type { SimEventType } from "../src/sim/events";
import { InertContext, predictSoldier } from "../src/sim/predict";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { createMatch } from "../src/sim/recipe";
import { Sim } from "../src/sim/sim";
import type { SimState, Soldier } from "../src/sim/state";
import { World } from "../src/sim/world/world";
import { clonePlain } from "../src/sim/snapshot";
import { addAt, cmd, rangeSim, SLOT } from "./sim-fixtures";
import { shipped } from "./test-defs";

/** The replica's state less soldier `id`: what a prediction of that soldier must leave as it was. */
const restOf = (state: SimState, id: number): number => hashValue({ ...state, soldiers: state.soldiers.filter((s) => s.id !== id) });

/** A busy player's command for tick `t`: it runs about, turns, crouches, fires, reloads, switches, throws, drops and presses E. */
function busy(t: number): Command {
  const phase = Math.floor(t / 64) % 12;
  const at = t % 64;
  const c: Command = { ...idleCommand(0), aimAngle: (t * 0.013) % (Math.PI * 2), aimDist: 10, moveX: Math.cos(t * 0.01), moveY: Math.sin(t * 0.017) };
  let buttons = 0;
  if (phase === 1 || phase === 2 || phase === 7) buttons |= t % 3 === 0 ? 0 : BUTTON.Fire;
  if (phase === 3 && at === 1) buttons |= BUTTON.Reload;
  if (phase === 4) buttons |= BUTTON.Crouch;
  if (phase === 5 && at === 1) c.slot = SLOT.grenades;
  if (phase === 5 && at > 20 && at < 50) buttons |= BUTTON.Fire;
  if (phase === 6 && at === 1) c.slot = SLOT.sidearm;
  if (phase === 8 && at === 1) buttons |= BUTTON.Drop;
  if (phase === 9 && t % 16 === 1) buttons |= BUTTON.Use;
  if (phase === 10 && at === 1) c.slot = SLOT.primary;
  if (phase === 11) buttons |= BUTTON.Walk | (at < 30 ? BUTTON.Alt : 0);
  if (t % 97 === 3) buttons |= BUTTON.Flashlight;
  c.buttons = buttons;
  return c;
}

/** The fields of a soldier that its own step without its hands writes. */
const BODY = ["x", "y", "vx", "vy", "aim", "aimDist", "aimZ", "crouch", "walking", "stride", "foot", "flashlight", "buttons"] as const;

/**
 * Every field of a soldier a client's prediction knows what to do with (client/net/prediction-record.ts): shown in
 * the replica's record — its body, its hands, what it holds — or deliberately left the server's.
 */
const ACCOUNTED: ReadonlySet<string> = new Set<string>([...SHOWN_BODY, ...SHOWN_HANDS, ...HELD, ...UNSHOWN]);

/** Has a client's prediction decided what to do with an event of this type (client/net/prediction-events.ts)? */
const classed = (type: string): boolean => saidAtOnce(type as SimEventType) || SERVERS_WORD.has(type as SimEventType);

/** The fields of soldier record `after` that are not what they were in `before`. */
function written(before: Record<string, unknown>, after: Record<string, unknown>, into: Set<string>): void {
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) if (hashValue(before[k] ?? null) !== hashValue(after[k] ?? null)) into.add(k);
}

interface Outcome {
  predicted: number;
  /** Predicted steps after which every field of the soldier was the server's. */
  exact: number;
  /** Predicted steps after which the body's fields (BODY) were the server's. */
  bodyExact: number;
  /** Steps whose prediction wrote something in the replica besides the soldier. */
  leaks: number;
  events: Set<string>;
  /** The server emitted these during the run (what the scenario exercised). */
  served: Set<string>;
  /** The soldier's fields a predicted step changed. */
  wrote: Set<string>;
}

/** A busy player among bots on Dust Yard: each tick predicted on a replica, then taken by the server. */
function playAndPredict(hands: boolean, ticks: number): Outcome {
  const { sim: server, players } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [3, 4], seed: 5, options: { players: [{ name: "me", team: 0 }] } });
  const id = players[0]!;
  const replica = new Sim(server.map.data, { seed: 1 });
  replica.loadState(server.snapshot());
  const ctx = new InertContext(replica);
  let heard = 0;
  replica.events.onAny(() => heard++);
  const served = new Set<string>();
  server.events.onAny((type) => served.add(type));
  const out: Outcome = { predicted: 0, exact: 0, bodyExact: 0, leaks: 0, events: new Set(), served, wrote: new Set() };
  for (let t = 1; t <= ticks; t++) {
    const command = busy(t);
    replica.loadState(server.snapshot(), true);
    ctx.refresh();
    const rest = restOf(replica.state, id);
    const was = clonePlain(replica.soldier(id)!) as unknown as Record<string, unknown>;
    const did = predictSoldier(ctx, id, command, t, hands);
    if (restOf(replica.state, id) !== rest) out.leaks++;
    written(was, replica.soldier(id)! as unknown as Record<string, unknown>, out.wrote);
    server.step(new Map([[id, command]]));
    if (!did) continue;
    out.predicted++;
    const mine = replica.soldier(id)! as unknown as Record<string, unknown>;
    const truth = server.soldier(id)! as unknown as Record<string, unknown>;
    if (hashValue(mine) === hashValue(truth)) out.exact++;
    if (BODY.every((k) => Object.is(mine[k], truth[k]))) out.bodyExact++;
  }
  for (const e of ctx.events) out.events.add(e.type);
  // The replica's own listeners heard nothing of the predictions, and its log holds none of their events.
  expect(heard).toBe(0);
  expect(replica.log).toEqual([]);
  return out;
}

describe("a soldier's step predicted on a replica", () => {
  test("its aim, stance and movement alone: nothing but the soldier is written, and its body is the server's to the bit", () => {
    const out = playAndPredict(false, 64 * 10);
    expect(out.predicted).toBeGreaterThan(500);
    expect(out.leaks).toBe(0);
    // All but the ticks something outside its step moved it (the tick it died: its speed is taken).
    expect(out.bodyExact / out.predicted).toBeGreaterThan(0.995);
    expect([...out.events].sort()).toEqual(expect.arrayContaining(["flashlight", "stance", "step"]));
    expect(out.served.has("shot")).toBe(true);
    expect(out.events.has("shot")).toBe(false);
  }, 60_000);

  test("its hands too: still nothing but the soldier is written, and every field of it is the server's in 99 steps of 100", () => {
    // Twice round everything the busy player does (twelve seconds each).
    const out = playAndPredict(true, 64 * 24);
    expect(out.predicted).toBeGreaterThan(1200);
    expect(out.leaks).toBe(0);
    expect(out.bodyExact / out.predicted).toBeGreaterThan(0.995);
    // What is left is what reaches it from outside its step: a blow, a status dosed on it, its death, what E took up.
    expect(out.exact / out.predicted).toBeGreaterThan(0.99);
    // The play was busy: it fired, reloaded, switched, threw, dropped a gun — and so did its prediction, to itself.
    for (const type of ["shot", "bullet", "reload", "switch", "pin", "throw", "drop"]) {
      expect({ type, served: out.served.has(type), predicted: out.events.has(type) }).toEqual({ type, served: true, predicted: true });
    }
    // Shots landed on the server; a prediction's blows are cancelled before they say so.
    expect(out.served.has("hit")).toBe(true);
    expect(out.events.has("hit")).toBe(false);
    // Whatever its step wrote of the soldier, a client's prediction has a place for: shown, or left the server's.
    expect([...out.wrote].filter((k) => !ACCOUNTED.has(k))).toEqual([]);
    // And whatever it said: heard at once as the prediction's own, or the server's word (client/net/prediction-events.ts).
    expect([...out.events].filter((type) => !classed(type))).toEqual([]);
    for (const k of ["fireCooldown", "reloadTimer", "reloadStage", "burst", "spread", "hand", "items", "drawTimer", "grenadeHold"]) expect({ k, wrote: out.wrote.has(k) }).toEqual({ k, wrote: true });
  }, 60_000);
});

describe("what the inert context keeps to itself", () => {
  /** A replica of a range with me, an enemy at point blank and a rack in reach. */
  function scene(): { replica: Sim; ctx: InertContext; me: Soldier; foe: Soldier } {
    const server = rangeSim({ rules: { infiniteAmmo: false } });
    const me = addAt(server, 3.5, 6.5, { primary: "carbine" });
    const foe = addAt(server, 6.5, 6.5, { team: 1 });
    for (let t = 0; t < 40; t++) server.step(new Map([[me.id, cmd()], [foe.id, cmd()]]));
    const replica = new Sim(server.map.data, { seed: 2 });
    replica.loadState(server.snapshot());
    return { replica, ctx: new InertContext(replica), me: replica.soldier(me.id)!, foe: replica.soldier(foe.id)! };
  }

  test("a blow: a predicted burst at an enemy at point blank spends the rounds and hurts nobody", () => {
    const { replica, ctx, me, foe } = scene();
    const mag = me.items.find((it) => it.uid === me.hand)!.mag;
    const rest = restOf(replica.state, me.id);
    for (let t = 41; t <= 60; t++) predictSoldier(ctx, me.id, cmd({ buttons: BUTTON.Fire, aimAngle: 0, aimDist: 3 }), t, true);
    expect(me.items.find((it) => it.uid === me.hand)!.mag).toBeLessThan(mag);
    expect(me.shotCount).toBeGreaterThan(0);
    expect([foe.hp, foe.lastHit]).toEqual([100, null]);
    expect(restOf(replica.state, me.id)).toBe(rest);
    expect(ctx.events.filter((e) => e.type === "shot").length).toBe(me.shotCount);
    expect(ctx.events.some((e) => e.type === "hit" || e.type === "death")).toBe(false);
  });

  test("a spawn and the dice: a predicted throw and a predicted drop put nothing into the world and move no counter", () => {
    const { replica, ctx, me } = scene();
    const before = { entities: replica.state.entities.length, nextId: replica.state.nextId, dice: [replica.state.rng, replica.state.rngBots, replica.state.rngCosmetic] };
    let t = 41;
    const step = (c: Partial<Command>, n = 1): void => {
      for (let i = 0; i < n; i++) predictSoldier(ctx, me.id, cmd({ aimAngle: -1.2, aimDist: 8, ...c }), t++, true);
    };
    step({ buttons: BUTTON.Drop });
    step({});
    step({ slot: SLOT.grenades });
    step({}, 40);
    step({ buttons: BUTTON.Fire }, 20);
    step({}, 5);
    expect(ctx.events.map((e) => e.type)).toEqual(expect.arrayContaining(["drop", "pin", "throw"]));
    // The gun left its hands and a grenade its belt …
    expect(me.items.some((it) => it.def === "carbine")).toBe(false);
    // … and nothing joined the world: no weapon on the floor, no grenade in the air, no id taken, no draw made.
    expect(replica.world.all(PROJECTILE)).toEqual([]);
    expect(replica.world.all(PICKUP).filter((d) => d.rack < 0)).toEqual([]);
    expect({ entities: replica.state.entities.length, nextId: replica.state.nextId, dice: [replica.state.rng, replica.state.rngBots, replica.state.rngCosmetic] }).toEqual(before);
    // The context's own counters moved instead.
    expect(ctx.state.nextId).toBeGreaterThan(before.nextId);
    expect(ctx.state.rngCosmetic).not.toBe(before.dice[2]);
  });

  test("E acts on nothing: the rack in reach keeps its gun, and the hands what they held", () => {
    const { replica, ctx, me } = scene();
    const rack = replica.world.all(RACK)[0]!;
    expect(Math.hypot(rack.x - me.x, rack.y - me.y)).toBeLessThan(1.2);
    const held = me.hand;
    const rest = restOf(replica.state, me.id);
    predictSoldier(ctx, me.id, cmd({ buttons: BUTTON.Use }), 41, true);
    predictSoldier(ctx, me.id, cmd(), 42, true);
    expect([rack.pickup >= 0, me.hand]).toEqual([true, held]);
    expect(restOf(replica.state, me.id)).toBe(rest);
    expect(ctx.events.some((e) => e.type === "pickup")).toBe(false);
  });

  test("a round through smoke carves nothing in a prediction", () => {
    const { replica, ctx, me } = scene();
    replica.dispatch(debugAction("areas.add", { x: 5, y: 6.5, age: 5 }));
    ctx.refresh();
    const cloud = replica.world.sightBlockers()[0]!;
    for (let t = 41; t <= 50; t++) predictSoldier(ctx, me.id, cmd({ buttons: BUTTON.Fire, aimAngle: 0, aimDist: 3 }), t, true);
    expect(me.shotCount).toBeGreaterThan(0);
    expect(cloud.carves).toEqual([]);
  });

  test("a soldier that is down, or seated, or not there is not predicted", () => {
    const { ctx, me } = scene();
    me.alive = false;
    expect(predictSoldier(ctx, me.id, cmd({ moveX: 1 }), 41)).toBe(false);
    me.alive = true;
    me.seat = 7;
    expect(predictSoldier(ctx, me.id, cmd({ moveX: 1 }), 41)).toBe(false);
    me.seat = -1;
    expect(predictSoldier(ctx, 999, cmd({ moveX: 1 }), 41)).toBe(false);
    expect(predictSoldier(ctx, me.id, cmd({ moveX: 1 }), 41)).toBe(true);
  });

  test("an inert store answers every query and changes nothing: a spawn is made and not kept, a removal does nothing", () => {
    const { replica } = scene();
    const inert = new World(replica, true);
    const count = replica.state.entities.length;
    const rack = replica.world.all(RACK)[0]!;
    expect(inert.get(rack.id)).toBe(rack);
    expect(inert.all(RACK)).toEqual(replica.world.all(RACK));
    inert.remove(rack, "expired");
    expect(rack.dead).toBe(false);
    const made = inert.spawn(PICKUP, { x: 1, y: 1, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, item: rack as never, spin: 0, age: 0, rack: -1 });
    expect(made.kind).toBe("pickup");
    expect(inert.get(made.id)).toBeUndefined();
    expect(replica.state.entities.length).toBe(count);
  });
});

/** The paths at which two plain values differ (an array's items under one name). */
function differences(a: unknown, b: unknown, path: string, out: Set<string>): Set<string> {
  if (a === b) return out;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return out.add(path);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], Array.isArray(a) ? `${path}[]` : `${path}.${k}`, out);
  return out;
}

/** A place to try an item in: a sim with the player in it, armed with it, and where it aims. */
interface Scene {
  readonly name: string;
  make(item: string): { server: Sim; me: number; aim: number; aimDist: number } | null;
}

const LEAK_YARD = parseMap({
  id: "test-leak-yard",
  name: "Leak yard",
  map: ["HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH", "H............................H", "H.A........................B.H", "H............................H", "H......................D.....H", "H............................H", "H............................H", "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH"],
});
const ANNEX_MAP = parseMap(TEST_ANNEX);

const SCENES: readonly Scene[] = [
  {
    name: "an enemy behind a raised shield in front, another behind, an ally beside, smoke",
    make(item) {
      const server = new Sim(LEAK_YARD, { seed: 3, rules: { infiniteAmmo: true, friendlyFire: true } });
      const me = server.addSoldier({ name: "me", team: 0, x: 10.5, y: 4.5, aim: 0 });
      const front = server.addSoldier({ name: "front", team: 1, x: 12, y: 4.5, aim: Math.PI });
      server.addSoldier({ name: "behind", team: 1, x: 8.2, y: 4.5, aim: 0 });
      server.addSoldier({ name: "ally", team: 0, x: 11.2, y: 5.6, aim: 0 });
      server.dispatch(debugAction("kit.arm", front.id, "riot-shield"));
      server.dispatch(debugAction("areas.add", { x: 14.5, y: 4.5, age: 5 }));
      return server.dispatch(debugAction("kit.arm", me.id, item)) === -1 ? null : { server, me: me.id, aim: 0, aimDist: 1.6 };
    },
  },
  {
    name: "a stunned enemy at arm's length, a gun on the floor, a vehicle, a mine, a fire",
    make(item) {
      const server = new Sim(LEAK_YARD, { seed: 4, rules: { infiniteAmmo: true } });
      const me = server.addSoldier({ name: "me", team: 0, x: 10.5, y: 3.5, aim: 0 });
      const front = server.addSoldier({ name: "front", team: 1, x: 11.4, y: 3.5, aim: Math.PI });
      applyStatus(server, front, "stunned", 1, { source: "taser", by: me.id, hold: 30 });
      server.spawnVehicle("pickup", 15.5, 3.5, Math.PI / 2);
      server.dispatch(debugAction("mines.plant", "ap-mine", front.id, 12.4, 3.5, 0));
      server.dispatch(debugAction("areas.start", "fire", 13.2, 3.5, front.id));
      const dropper = server.addSoldier({ name: "dropper", team: 1, x: 10.9, y: 3.2, aim: 0, primary: "carbine" });
      server.step(new Map([[dropper.id, cmd({ buttons: BUTTON.Drop })]]));
      return server.dispatch(debugAction("kit.arm", me.id, item)) === -1 ? null : { server, me: me.id, aim: 0, aimDist: 1 };
    },
  },
  {
    name: "at the annex's porch: a switch and a door in reach",
    make(item) {
      const server = new Sim(ANNEX_MAP, { seed: 5, rules: { infiniteAmmo: true } });
      const me = server.addSoldier({ name: "me", team: 0, x: ANNEX.porchSwitch.x - 0.9, y: ANNEX.porchSwitch.y, aim: -Math.PI / 2 });
      server.addSoldier({ name: "foe", team: 1, x: ANNEX.porchSwitch.x + 1.2, y: ANNEX.porchSwitch.y, aim: Math.PI });
      return server.dispatch(debugAction("kit.arm", me.id, item)) === -1 ? null : { server, me: me.id, aim: -Math.PI / 2, aimDist: 1.2 };
    },
  },
];

/** What its hands do, by the step: Fire held, Alt held, E tapped then held, V and G tapped, bursts — looking behind it now and then, then walking on. */
function tryEverything(k: number, aim: number, aimDist: number): Command {
  let buttons = 0;
  if (k < 60) buttons = BUTTON.Fire;
  else if (k < 70) buttons = 0;
  else if (k < 110) buttons = BUTTON.Alt;
  else if (k < 120) buttons = k % 2 === 0 ? BUTTON.Use : 0;
  else if (k < 130) buttons = k % 2 === 0 ? BUTTON.Gadget : 0;
  else if (k < 180) buttons = BUTTON.Use;
  else if (k < 190) buttons = k % 2 === 0 ? BUTTON.Drop : 0;
  else buttons = k % 12 < 6 ? BUTTON.Fire : BUTTON.Fire | BUTTON.Alt;
  const walking = k >= 200;
  return cmd({ aimAngle: k % 80 > 60 ? aim + Math.PI : aim, aimDist, buttons, moveX: walking ? Math.cos(aim) : 0, moveY: walking ? Math.sin(aim) : 0 });
}

const TRY_STEPS = 240;

describe("every item of the content in a predicted soldier's hands", () => {
  for (const scene of SCENES) {
    test(
      `${scene.name}: fired, alt-fired, used and dropped, it writes nothing in the replica but the soldier`,
      () => {
        const leaks: string[] = [];
        const wrote = new Set<string>();
        const said = new Set<string>();
        let tried = 0;
        let acted = 0;
        for (const def of shipped(ITEMS.all)) {
          const made = scene.make(def.id);
          if (!made) continue;
          tried++;
          const { server, me } = made;
          for (let t = 0; t < 4; t++) server.step(new Map());
          const replica = new Sim(server.map.data, { seed: 1 });
          replica.loadState(server.snapshot());
          const ctx = new InertContext(replica);
          const rest = (sim: Sim): object => ({ ...sim.state, soldiers: sim.state.soldiers.filter((s) => s.id !== me) });
          const before = clonePlain(rest(replica));
          const from = server.state.tick + 1;
          const mine = replica.soldier(me)! as unknown as Record<string, unknown>;
          for (let k = 0; k < TRY_STEPS; k++) {
            const was = clonePlain(mine);
            predictSoldier(ctx, me, tryEverything(k, made.aim, made.aimDist), from + k, true);
            written(was, mine, wrote);
          }
          for (const e of ctx.events) said.add(e.type);
          const leaked = differences(before, rest(replica), "state", new Set());
          if (leaked.size > 0) leaks.push(`${def.id}: ${[...leaked].join(", ")}`);
          // The same hands on the server do change the world, for most items: the scene is not an empty room.
          const others = (): number => hashValue(server.state.soldiers.filter((s) => s.id !== me).map((s) => [s.hp, s.vx, s.vy, s.status.length, s.items.map((it) => it.mag)]));
          const world = (): unknown[] => [others(), server.state.entities.length, hashValue(server.state.lamps), hashValue(server.state.tiles)];
          const was = world();
          for (let k = 0; k < TRY_STEPS; k++) server.step(new Map([[me, tryEverything(k, made.aim, made.aimDist)]]));
          if (hashValue(world()) !== hashValue(was)) acted++;
        }
        expect(leaks).toEqual([]);
        // And of the soldier, nothing a client's prediction has no place for (client/net/prediction-record.ts).
        expect([...wrote].filter((k) => !ACCOUNTED.has(k))).toEqual([]);
        // … and nothing said that a prediction has not decided on: its own to say at once, or the server's word.
        expect([...said].filter((type) => !classed(type))).toEqual([]);
        expect(tried).toBeGreaterThan(60);
        expect(acted).toBeGreaterThan(tried / 2);
      },
      60_000,
    );
  }
});
