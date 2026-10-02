/**
 * Snapshots (docs/plan M3.6; sim/snapshot.ts): `Sim.snapshot()` is plain
 * data, and `Sim.loadState(snapshot)` makes a fresh sim go on exactly from
 * it. Every golden script is saved at several ticks and loaded into a fresh
 * sim — as it is, and after a JSON round trip — which then takes the same
 * commands and actions: the same state hash after every tick and the same
 * events, stamps and all. Then matches the scripts do not play: vehicles on
 * Dust Valley, a night at the annex with its doors, lamps and fuse box.
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { HEIST_TEST } from "../src/maps/heist-test";
import { ANNEX, TEST_ANNEX } from "../src/maps/test-annex";
import type { SimAction } from "../src/sim/actions";
import { BUTTON, type Command } from "../src/sim/command";
import type { StampedEvent } from "../src/sim/events";
import { hashValue } from "../src/sim/hash";
import { notPlainData } from "../src/sim/registry";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import { Sim, type CommandSet } from "../src/sim/sim";
import { clonePlain, SNAPSHOT_VERSION, type SimSnapshot } from "../src/sim/snapshot";
import { SCRIPTS } from "./golden";
import type { Script } from "./golden/recorder";
import { addAt, cmd } from "./sim-fixtures";

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** One step of a run: what went in, and what came of it. */
interface Step {
  readonly commands: ReadonlyMap<number, Command>;
  /** The actions taken since the step before (a script's sandbox actions: applied as this tick starts). */
  readonly actions: readonly SimAction[];
  readonly hash: number;
  /** Every event handed out since the step before: the actions', then the tick's. */
  readonly events: readonly StampedEvent[];
}

/** Every event of a sim from now on, each with its stamp, into the list `into()` gives when it happens. */
function listen(sim: Sim, into: () => StampedEvent[]): () => void {
  return sim.events.onAny((type, payload, stamp) => into().push({ type, ...payload, ...stamp } as StampedEvent));
}

interface Run {
  readonly sim: Sim;
  readonly steps: readonly Step[];
  /** Snapshots by the number of steps taken before them. */
  readonly snapshots: ReadonlyMap<number, SimSnapshot>;
  /** The steps taken before the first state that held a −0 (a snapshot was taken there too); -1: none did. */
  readonly negativeZeroAfter: number;
}

/** Does a plain value hold a −0 anywhere (what a JSON round trip turns into 0)? */
function holdsNegativeZero(v: unknown): boolean {
  if (typeof v === "number") return Object.is(v, -0);
  if (v === null || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some(holdsNegativeZero);
  for (const k in v) if (holdsNegativeZero((v as Record<string, unknown>)[k])) return true;
  return false;
}

/** Run `ticks` steps of a sim, recording each, with snapshots after `saveAfter` steps. */
function record(sim: Sim, ticks: number, commands: (t: number) => CommandSet, saveAfter: readonly number[]): Run {
  const steps: Step[] = [];
  const snapshots = new Map<number, SimSnapshot>();
  let events: StampedEvent[] = [];
  let negativeZeroAfter = -1;
  const off = listen(sim, () => events);
  if (saveAfter.includes(0)) snapshots.set(0, sim.snapshot());
  for (let t = 1; t <= ticks; t++) {
    const logged = sim.actionLog.length;
    const cmds = commands(t);
    const actions = sim.actionLog.slice(logged).map((l) => l.action);
    sim.step(cmds);
    steps.push({ commands: new Map(cmds), actions, hash: sim.stateHash(), events });
    events = [];
    if (saveAfter.includes(t)) snapshots.set(t, sim.snapshot());
    else if (negativeZeroAfter < 0 && t < ticks && holdsNegativeZero(sim.state)) {
      negativeZeroAfter = t;
      snapshots.set(t, sim.snapshot());
    }
  }
  off();
  return { sim, steps, snapshots, negativeZeroAfter };
}

/**
 * The most steps a loaded sim is followed for. The hash after its first step already covers every field of the state;
 * four seconds more show what a load lost beside the state (the map's tiles, the world's indices, a waiting action).
 */
const FOLLOW = 256;

/**
 * Load `snapshot` (taken after `from` steps of `run`) into a fresh sim and take the run's next steps, FOLLOW of them
 * at most: where it first differs, or null.
 */
function resume(run: Run, from: number, snapshot: SimSnapshot): string | null {
  // A fresh sim on the same map: another seed, another mode's rules, nobody in it.
  const sim = new Sim(run.sim.map.data, { seed: 0xbad5eed, rules: { godMode: true, friendlyFire: true } });
  sim.loadState(snapshot);
  let events: StampedEvent[] = [];
  listen(sim, () => events);
  const last = Math.min(run.steps.length, from + FOLLOW);
  for (let t = from + 1; t <= last; t++) {
    const step = run.steps[t - 1]!;
    sim.step(step.commands, step.actions);
    if (sim.stateHash() !== step.hash) return `the state differs after step ${t} (loaded after ${from})`;
    if (events.length !== step.events.length) return `step ${t} emitted ${events.length} events, not ${step.events.length} (loaded after ${from})`;
    for (let i = 0; i < events.length; i++) {
      if (hashValue(events[i]) !== hashValue(step.events[i])) return `event ${i} of step ${t} differs (loaded after ${from}): ${JSON.stringify(events[i])} is not ${JSON.stringify(step.events[i])}`;
    }
    events = [];
  }
  return null;
}

/** Several ticks of a run of `ticks`: its start, a third, two thirds, nearly its end. */
const saves = (ticks: number): number[] => [...new Set([0, Math.floor(ticks / 3), Math.floor((2 * ticks) / 3), ticks - 2])].filter((t) => t >= 0 && t < ticks);

/**
 * Every snapshot of a run loaded and followed: what differed (nothing). Each is loaded as it is; every other one —
 * and the one that held a −0 — after a JSON round trip too.
 */
function differences(run: Run): string[] {
  const out: string[] = [];
  let n = 0;
  for (const [from, snap] of run.snapshots) {
    const direct = resume(run, from, snap);
    if (direct) out.push(direct);
    if (n++ % 2 === 0 && from !== run.negativeZeroAfter) continue;
    const wired = resume(run, from, json(snap));
    if (wired) out.push(`after a JSON round trip, ${wired}`);
  }
  return out;
}

/** The longest script is a minute and a half of bots fighting, taken several times over. */
const TIMEOUT_MS = 60_000;

function runScript(script: Script): Run {
  let made: Sim | null = null;
  const scene = script.build((map, opts) => (made = new Sim(map, opts)));
  if (scene.sim !== made) throw new Error(`${script.name}: build() must return the sim start() made`);
  return record(scene.sim, script.ticks, (t) => scene.commands(t), saves(script.ticks));
}

describe("a snapshot is the whole sim as plain data", () => {
  test("it shares nothing with the sim, is JSON-safe plain data, and names its map, its seed and its format", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 44 });
    const none: CommandSet = new Map();
    for (let t = 0; t < 300; t++) sim.step(none);
    const snap = sim.snapshot();
    expect([snap.version, snap.map, snap.seed]).toEqual([SNAPSHOT_VERSION, DUST_YARD.id, 44]);
    expect(notPlainData(snap)).toBeNull();
    expect(hashValue(snap.state)).toBe(sim.stateHash());
    expect(hashValue(json(snap))).toBe(hashValue(snap));
    const before = hashValue(snap);
    for (let t = 0; t < 64; t++) sim.step(none);
    expect(hashValue(snap)).toBe(before);
    expect(sim.stateHash()).not.toBe(hashValue(snap.state));
  });

  test("clonePlain copies plain data whole, keeping each object's keys in order", () => {
    const v = { b: 1, a: [1, { z: null, y: [true, "s"] }], c: { d: -0 } };
    const copy = clonePlain(v);
    expect(copy).toEqual(v);
    expect(Object.keys(copy)).toEqual(["b", "a", "c"]);
    expect(copy.a).not.toBe(v.a);
    expect(copy.a[1]).not.toBe(v.a[1]);
    expect(Object.is(copy.c.d, -0)).toBe(true);
  });

  test("the state object stays the sim's own through a load, and the snapshot stays its owner's", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 9 });
    const none: CommandSet = new Map();
    for (let t = 0; t < 100; t++) sim.step(none);
    const snap = sim.snapshot();
    const kept = hashValue(snap);
    const state = sim.state;
    for (let t = 0; t < 100; t++) sim.step(none);
    sim.loadState(snap);
    expect(sim.state).toBe(state);
    expect(sim.state.tick).toBe(100);
    expect(sim.world.verify()).toEqual([]);
    for (let t = 0; t < 50; t++) sim.step(none);
    // Stepping the loaded sim did not write into the snapshot it was loaded from.
    expect(hashValue(snap)).toBe(kept);
    // Unless the snapshot was handed over for the sim to keep (a replica's load: no copy is made).
    sim.loadState(snap, true);
    expect(sim.state.soldiers).toBe(snap.state.soldiers);
    expect(sim.state).toBe(state);
    expect(sim.stateHash()).toBe(hashValue(snap.state));
  });

  test("a snapshot of another map, or of another format, is refused; so is a load while a tick is handed out", () => {
    const yard = createMatch({ mode: "tdm", map: DUST_YARD, bots: [1, 1], seed: 1 }).sim;
    const heist = createMatch({ mode: "heist", map: HEIST_TEST, seed: 1 }).sim;
    const snap = yard.snapshot();
    expect(() => heist.loadState(snap)).toThrow('a snapshot of map "dust-yard" does not load onto');
    expect(() => yard.loadState({ ...snap, version: 99 })).toThrow("a snapshot of format 99");
    // An entity of a kind this build does not have: refused before anything is replaced.
    const before = yard.stateHash();
    const alien = { ...snap, state: { ...snap.state, tick: 999, entities: [...snap.state.entities, { ...snap.state.entities[0]!, id: 5_000_000, kind: "no-such-kind" }] } };
    expect(() => yard.loadState(alien)).toThrow('Unknown entity kind "no-such-kind"');
    expect(yard.stateHash()).toBe(before);
    let error: unknown = null;
    yard.events.on("spawn", () => {
      try {
        yard.loadState(snap);
      } catch (err) {
        error ??= err;
      }
    });
    yard.dispatch({ type: "addSoldier", init: { name: "late", team: 0, isBot: true } });
    expect(String(error)).toContain("Sim.loadState while a tick or an action is under way, or from a listener");
  });
});

describe("a loaded sim goes on exactly: every golden script, saved and loaded at several ticks", () => {
  for (const script of SCRIPTS) {
    test(
      `${script.name}: the same hash after every tick and the same events, loaded as it is and after a JSON round trip`,
      () => {
        const run = runScript(script);
        expect(run.snapshots.size).toBeGreaterThanOrEqual(4);
        expect(differences(run)).toEqual([]);
      },
      TIMEOUT_MS,
    );
  }

  test("a −0 in the state (a pushed weapon's speed) becomes 0 on a wire, and the sim goes on the same", () => {
    const run = runScript(SCRIPTS.find((s) => s.name === "he-pushes")!);
    const snap = run.snapshots.get(run.negativeZeroAfter)!;
    expect(holdsNegativeZero(snap.state)).toBe(true);
    const wired = json(snap);
    expect(holdsNegativeZero(wired.state)).toBe(false);
    expect(hashValue(wired.state)).toBe(hashValue(snap.state));
    expect(resume(run, run.negativeZeroAfter, wired)).toBeNull();
  });
});

/**
 * A night at the test annex: two bots patrol through its wooden door (its tile opens and shuts: `state.tiles`), one
 * player works the porch's switch, one the door, one pulls the fuses (a held E) — `state.lamps`.
 */
function annexNight(): { sim: Sim; commands: (t: number) => CommandSet } {
  const sim = new Sim(parseMap(TEST_ANNEX), { seed: 31, rules: { godMode: true, gloom: 1, dark: 1, botFlashlights: true } });
  const north = -Math.PI / 2;
  const switcher = addAt(sim, ANNEX.porchSwitch.x, ANNEX.porchSwitch.y, { aim: north });
  const porter = addAt(sim, ANNEX.porchWood.x, ANNEX.porchWood.y, { aim: north });
  const fuses = addAt(sim, ANNEX.fuseBox.x, ANNEX.fuseBox.y, { aim: 0 });
  for (const name of ["patrol", "watch"]) sim.addSoldier({ name, team: 1, isBot: true });
  const use = (on: boolean, aimAngle: number): Command => cmd({ aimAngle, buttons: on ? BUTTON.Use : 0 });
  return {
    sim,
    commands: (t) =>
      new Map([
        [switcher.id, use(t % 96 === 1, north)],
        [porter.id, use(t % 128 === 5, north)],
        [fuses.id, use(t > 150 && t < 420, 0)],
      ]),
  };
}

describe("a loaded sim goes on exactly: matches the scripts do not play", () => {
  const none: CommandSet = new Map();
  const idle = (sim: Sim) => ({ sim, commands: () => none });
  const cases: readonly { name: string; make: () => { sim: Sim; commands: (t: number) => CommandSet }; ticks: number; events: readonly string[] }[] = [
    { name: "a 6 v 6 bot fight on Dust Valley, its vehicles and emplacements", make: () => idle(createMatch({ mode: "tdm", map: DUST_VALLEY, bots: [6, 6], seed: 0xd18 }).sim), ticks: 384, events: ["step"] },
    { name: "a night at the annex: its door opened and shut, its lamps switched, its fuses pulled", make: annexNight, ticks: 520, events: ["door", "tile", "lamp", "busy"] },
    { name: "a heist: the mode's own state, its guards at their posts", make: () => idle(createMatch({ mode: "heist", map: HEIST_TEST, seed: 7 }).sim), ticks: 200, events: [] },
    {
      name: "a deathmatch on Dust Yard at night, in a storm",
      make: () => idle(createMatch({ mode: "dm", map: DUST_YARD, bots: [4], seed: 3, options: { weather: { weather: "storm", weatherIntensity: 0.8, windStrength: 9 }, hour: 22 } }).sim),
      ticks: 640,
      events: ["shot", "hit"],
    },
  ];
  for (const c of cases) {
    test(
      c.name,
      () => {
        const scene = c.make();
        const run = record(scene.sim, c.ticks, scene.commands, saves(c.ticks));
        // Something happened: a match where nothing moves would prove nothing.
        expect(new Set(run.steps.map((s) => s.hash)).size).toBe(c.ticks);
        const heard = new Set(run.steps.flatMap((s) => s.events.map((e) => e.type as string)));
        expect(c.events.filter((type) => !heard.has(type))).toEqual([]);
        expect(differences(run)).toEqual([]);
      },
      TIMEOUT_MS,
    );
  }

  test("a restart after a load is the restart of the sim the snapshot came from (its seed, its mode's knobs)", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 77, options: { modeOptions: { limit: 7 } } });
    for (let t = 0; t < 200; t++) sim.step(none);
    const other = new Sim(sim.map.data, { seed: 5 });
    other.loadState(sim.snapshot());
    expect([other.seed, other.modeOptions]).toEqual([77, sim.modeOptions]);
    sim.reset();
    other.reset();
    expect(other.stateHash()).toBe(sim.stateHash());
    for (let t = 0; t < 200; t++) {
      sim.step(none);
      other.step(none);
    }
    expect(other.stateHash()).toBe(sim.stateHash());
  });

  test("actions that wait for the next tick, and the number the next event gets, come with the snapshot", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 12 });
    for (let t = 0; t < 30; t++) sim.step(none);
    // A listener's action waits for the next tick; an action between two ticks has emitted events of that tick already.
    const off = sim.events.on("spawn", () => void sim.dispatch({ type: "setRules", rules: { friendlyFire: true } }));
    sim.dispatch({ type: "addSoldier", init: { name: "late", team: 1, isBot: true } });
    off();
    const snap = json(sim.snapshot());
    expect(snap.queued).toEqual([{ type: "setRules", rules: { friendlyFire: true } }]);
    expect(snap.seq).toBeGreaterThan(0);
    const other = new Sim(sim.map.data, { seed: 5 });
    other.loadState(snap);
    const a: StampedEvent[] = [];
    const b: StampedEvent[] = [];
    listen(sim, () => a);
    listen(other, () => b);
    for (let t = 0; t < 120; t++) {
      sim.step(none);
      other.step(none);
    }
    expect(other.rules.friendlyFire).toBe(true);
    expect(other.stateHash()).toBe(sim.stateHash());
    expect(b).toEqual(a);
  });
});
