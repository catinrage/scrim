/**
 * The world's entity store and the tick's phases (foundation §3.3, P1.1):
 * spawn, remove, compaction, `all(kind)`, phase order, id order within a
 * phase, and the same-tick rules — with test kinds of our own.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { hashValue } from "../src/sim/hash";
import { Sim } from "../src/sim/sim";
import { MAP_IDS, PHASE, PHASES, type Entity, type EntityKindDef, type Phase } from "../src/sim/world/entity";
import { interactable } from "../src/sim/world/interact";
import { addTestKind, entityKinds, kindOf } from "../src/sim/world/kinds";
import { cmd, emptySlot, of, RANGE, runTicks } from "./sim-fixtures";
import { addPickup, pickups, racks } from "./world-fixtures";
import { withTestKind } from "./test-kinds";

interface Probe extends Entity {
  tag: string;
  steps: number;
}

/** Every step of a probe, as "<kind>:<tag>@<tick>" (only this file's sims are traced; the kinds are registered while it runs). */
const trace: string[] = [];
const ours = new WeakSet<object>();
/** What a probe does when it steps, by tag (spawn others, remove one …). */
const actions = new Map<string, (sim: Sim, e: Probe) => void>();

function probeKind(id: string, phase: Phase | undefined): EntityKindDef<Probe> {
  return withTestKind<Probe>({
    id,
    ...(phase !== undefined ? { phase } : {}),
    layers: 0,
    extent: () => 0,
    interpolate: false,
    roundScoped: false,
    begin: (ctx) => void (ours.has(ctx) && trace.push(`${id}:begin@${ctx.state.tick}`)),
    step: (ctx, e) => {
      e.steps++;
      trace.push(`${id}:${e.tag}@${ctx.state.tick}`);
      actions.get(e.tag)?.(ctx as Sim, e);
    },
  });
}

const CONTROL = probeKind("test-control", PHASE.Control);
const LOOSE = probeKind("test-loose", PHASE.Loose);
const PROJECTILE = probeKind("test-projectile", PHASE.Projectile);
const INERT = probeKind("test-inert", undefined);

const at = (x: number, y: number) => ({ x, y, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1 });
/** The store's probes (the range's rack and its weapon are in it too). */
const probes = (sim: Sim): Entity[] => sim.state.entities.filter((e) => e.kind.startsWith("test-"));
const probe = (sim: Sim, kind: EntityKindDef<Probe>, tag: string, x = 5, y = 4): Probe => sim.world.spawn(kind, { ...at(x, y), tag, steps: 0 });

function fresh(): Sim {
  trace.length = 0;
  actions.clear();
  const sim = new Sim(RANGE, { seed: 3 });
  ours.add(sim);
  return sim;
}

describe("the entity store", () => {
  test("spawn takes the next id (shared with soldiers), writes the header first, and announces it", () => {
    const sim = fresh();
    const s = sim.addSoldier({ name: "a", team: 0, x: 4.5, y: 4.5 });
    const seen: unknown[] = [];
    sim.events.on("entity", (e) => seen.push(e));
    const e = sim.world.spawn(LOOSE, { x: 6, y: 4, z: 0.5, vx: 1, vy: 0, vz: 0, angle: 0.3, owner: s.id, team: 0, tag: "a", steps: 0 });
    expect(e.id).toBe(s.id + 1);
    expect(sim.state.nextId).toBe(e.id + 1);
    expect(Object.keys(e)).toEqual(["id", "kind", "x", "y", "z", "vx", "vy", "vz", "angle", "owner", "team", "dead", "tag", "steps"]);
    expect(e.kind).toBe("test-loose");
    expect(probes(sim).at(-1)).toBe(e);
    // (An event carries its type and its stamp beside its own fields: the tick, and its number within it.)
    expect(seen).toMatchObject([{ entityId: e.id, kind: "test-loose", x: 6, y: 4, z: 0.5, owner: s.id }]);
    expect(sim.world.get(e.id)).toBe(e);
    expect(kindOf(e)).toBe(LOOSE);
  });

  test("all(kind) lists the live entities of a kind in id order, and keeps its list while nothing changes", () => {
    const sim = fresh();
    const a = probe(sim, LOOSE, "a");
    probe(sim, CONTROL, "x");
    const b = probe(sim, LOOSE, "b");
    const list = sim.world.all(LOOSE);
    expect(list.map((e) => e.tag)).toEqual(["a", "b"]);
    expect(sim.world.all(LOOSE)).toBe(list);
    expect(sim.world.all(PROJECTILE)).toEqual([]);
    sim.world.remove(a, "test");
    expect(sim.world.all(LOOSE)).toEqual([b]);
    expect(list.map((e) => e.tag)).toEqual(["a", "b"]);
  });

  test("a removal outside a step compacts at once: dead is never true between ticks", () => {
    const sim = fresh();
    const a = probe(sim, LOOSE, "a");
    const b = probe(sim, LOOSE, "b");
    const ended: unknown[] = [];
    sim.events.on("entityEnd", (e) => ended.push(e));
    sim.world.remove(a, "expired");
    sim.world.remove(a, "again");
    expect(ended).toMatchObject([{ entityId: a.id, kind: "test-loose", reason: "expired" }]);
    expect(a.dead).toBe(true);
    expect(probes(sim)).toEqual([b]);
    expect(sim.state.entities).not.toContain(a);
    expect(sim.world.get(a.id)).toBeUndefined();
  });

  test("a removal during a step waits for the end of its phase; nothing removed steps, nothing dead outlives the tick", () => {
    const sim = fresh();
    const a = probe(sim, LOOSE, "a");
    const b = probe(sim, LOOSE, "b");
    const c = probe(sim, PROJECTILE, "c");
    let during: readonly Entity[] = [];
    actions.set("a", (s) => {
      s.world.remove(b, "test");
      s.world.remove(c, "test");
      during = probes(s);
      expect(s.world.get(b.id)).toBeUndefined();
      expect(s.world.all(LOOSE)).toEqual([a]);
    });
    sim.step(new Map());
    expect(during).toEqual([a, b, c]);
    expect(b.steps + c.steps).toBe(0);
    expect(probes(sim)).toEqual([a]);
    expect(sim.state.entities.some((e) => e.dead)).toBe(false);
  });

  test("reset() empties the store (and forgets what it indexed)", () => {
    const sim = fresh();
    const a = probe(sim, LOOSE, "a");
    sim.reset();
    expect(sim.world.get(a.id)).toBeUndefined();
    expect(sim.world.all(LOOSE)).toEqual([]);
  });

  test("entities are plain data: the state hashes the same after a JSON round trip", () => {
    const sim = fresh();
    probe(sim, LOOSE, "a");
    probe(sim, CONTROL, "b", 7.25, 3.5);
    sim.step(new Map());
    expect(hashValue(JSON.parse(JSON.stringify(sim.state)))).toBe(sim.stateHash());
  });

  test("test kinds must say so, and a kind id is taken once", () => {
    const base = { layers: 0, extent: () => 0, interpolate: false, roundScoped: false };
    expect(() => addTestKind({ id: "dummy2", ...base })).toThrow(/test-/);
    expect(() => addTestKind({ id: "test-loose", ...base })).toThrow(/Duplicate/);
    expect(addTestKind(LOOSE)).toBe(LOOSE);
    expect(entityKinds()["test-loose"]).toBe(LOOSE);
    expect(() => kindOf({ ...at(0, 0), id: 1, kind: "nobody", dead: false })).toThrow(/Unknown entity kind "nobody"/);
  });
});

describe("the tick's phases", () => {
  test("the phases, in order", () => {
    expect(PHASES).toEqual([10, 20, 21, 30, 35, 40, 50, 60, 90]);
    expect(PHASE).toEqual({ Control: 10, Loose: 20, Spawners: 21, Static: 30, Deployed: 35, Status: 40, Projectile: 50, Area: 60, Mode: 90 });
  });

  test("kinds step by phase, their entities in id order within it, after each kind of the phase begins", () => {
    const sim = fresh();
    probe(sim, PROJECTILE, "p1");
    probe(sim, LOOSE, "l1");
    probe(sim, CONTROL, "c1");
    probe(sim, INERT, "never");
    probe(sim, LOOSE, "l2");
    sim.step(new Map());
    expect(trace).toEqual(["test-control:begin@1", "test-control:c1@1", "test-loose:begin@1", "test-loose:l1@1", "test-loose:l2@1", "test-projectile:begin@1", "test-projectile:p1@1"]);
  });

  test("the world steps after the soldiers have moved", () => {
    const sim = fresh();
    const s = sim.addSoldier({ name: "a", team: 0, x: 10.5, y: 4.5 });
    let seen = NaN;
    actions.set("c", () => (seen = s.x));
    probe(sim, CONTROL, "c");
    sim.step(new Map([[s.id, cmd({ moveX: 1 })]]));
    expect(seen).toBe(s.x);
    expect(s.x).toBeGreaterThan(10.5);
  });

  test("made during the tick: it steps in its own phase if that has not started yet, else from the next tick", () => {
    const sim = fresh();
    const made: Record<string, Probe> = {};
    actions.set("maker", (s, e) => {
      if (e.steps !== 1) return;
      made.later = probe(s, PROJECTILE, "later");
      made.earlier = probe(s, CONTROL, "earlier");
      made.same = probe(s, LOOSE, "same");
    });
    probe(sim, LOOSE, "maker");
    sim.step(new Map());
    expect(trace.filter((t) => !t.includes("begin") && !t.includes("maker"))).toEqual(["test-projectile:later@1"]);
    trace.length = 0;
    sim.step(new Map());
    expect(trace.filter((t) => !t.includes("begin") && !t.includes("maker"))).toEqual(["test-control:earlier@2", "test-loose:same@2", "test-projectile:later@2"]);
    expect([made.later!.steps, made.earlier!.steps, made.same!.steps]).toEqual([2, 1, 1]);
  });

  test("the same commands give the same entities, tick by tick", () => {
    const run = (): number[] => {
      const sim = fresh();
      actions.set("spawner", (s, e) => {
        if (e.steps % 3 === 0) probe(s, PROJECTILE, "shell", e.steps, 4);
      });
      actions.set("shell", (s, e) => {
        if (e.steps > 2) s.world.remove(e, "spent");
      });
      probe(sim, LOOSE, "spawner");
      const out: number[] = [];
      for (let i = 0; i < 20; i++) {
        sim.step(new Map());
        out.push(sim.stateHash());
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});

describe("what the map places: racks and their weapons", () => {
  test("a rack takes an id from the map's range and sorts after the rest; its weapon takes the next id, as before the store", () => {
    const sim = fresh();
    const [rack] = racks(sim);
    const [weapon] = pickups(sim);
    expect(rack!.id).toBe(MAP_IDS);
    expect(weapon!.id).toBe(1);
    expect([rack!.pickup, weapon!.rack]).toEqual([weapon!.id, rack!.id]);
    expect(sim.state.nextMapId).toBe(MAP_IDS + 1);
    // Soldiers and what they make come next, as if the rack took no id; the store stays in id order.
    const s = sim.addSoldier({ name: "a", team: 0, x: 4.5, y: 4.5 });
    expect(s.id).toBe(2);
    const later = probe(sim, LOOSE, "later");
    expect(later.id).toBe(3);
    expect(sim.state.entities.map((e) => e.id)).toEqual([1, 3, MAP_IDS]);
    sim.reset();
    expect(racks(sim).map((r) => r.id)).toEqual([MAP_IDS]);
    expect(pickups(sim).map((p) => p.id)).toEqual([1]);
  });

  test("E takes the nearest weapon in reach; of two as near, the one let go of last", () => {
    const sim = fresh();
    const s = sim.addSoldier({ name: "a", team: 0, x: 20.5, y: 4.5 });
    emptySlot(s, 0);
    const first = addPickup(sim, "carbine", 21.3, 4.5);
    const second = addPickup(sim, "scattergun", 21.3, 4.5);
    addPickup(sim, "longshot", 21.6, 4.5);
    expect(interactable(sim, s)).toBe(second);
    first.x = 21.2;
    expect(interactable(sim, s)).toBe(first);
    first.z = 0.8;
    expect(interactable(sim, s)).toBe(second);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "pickup")).toEqual([expect.objectContaining({ dropId: second.id, weapon: "scattergun" })]);
    expect(of(log, "entityEnd")).toEqual([expect.objectContaining({ entityId: second.id, kind: "pickup", reason: "picked-up" })]);
  });
});
