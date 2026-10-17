/**
 * Scripts' part of the state (M10 SC2; sim/scripts/): the determinism contract a script is given (env.ts: time, its
 * own dice, smath, data in the state), who may know a key (shown.ts), the scripts hearing the sim's events inside the
 * tick (bus.ts), and what is let go when soldiers leave and the match restarts.
 */
import { describe, expect, test } from "bun:test";
import { GROUPS, projectState } from "../src/sim/field-groups";
import { applyDamage } from "../src/sim/damage/damage";
import { lobbyState } from "../src/sim/interest/lobby";
import type { Json } from "../src/sim/scripts/types";
import { blow } from "./damage-fixtures";
import { addAt, rangeSim, runTicks } from "./sim-fixtures";
import { testScript, withTestScripts } from "./test-scripts";

describe("a script's env", () => {
  test("its data is the state's — copied in and out —, written only while the sim is under way or as it is attached", () => {
    const sim = rangeSim();
    let env!: Parameters<Parameters<typeof testScript>[1]>[0]["env"];
    withTestScripts(sim, testScript("test-env", (api) => {
      env = api.env;
      env.set("list", [1, 2]);
    }));
    const got = env.get("list") as number[];
    got.push(3);
    expect(env.get("list")).toEqual([1, 2]);
    expect(sim.state.scripts!.bags["test-env"]!.data).toEqual({ list: [1, 2] });
    // Between two ticks: refused — nothing pushes values into the state from outside.
    expect(() => env.set("x", 1)).toThrow(/outside a tick/);
    expect(() => env.random()).toThrow(/outside a tick/);
    // Not JSON: refused.
    sim.hooks.preStep.add(() => {
      expect(() => env.set("f", () => 1)).toThrow();
      expect(() => env.set("n", Number.NaN)).toThrow();
      env.set("tick", env.tick());
      env.soldierSet(7, "kills", 2);
    });
    runTicks(sim, 1);
    expect([env.get("tick"), env.soldierGet(7, "kills"), env.get("missing"), env.get("toString")]).toEqual([1, undefined, undefined, undefined]);
  });

  test("its dice are its own stream: they move neither the game's nor another script's, and repeat for the same seed", () => {
    const draws = (other: boolean): number[] => {
      const sim = rangeSim({ seed: 11 });
      const out: number[] = [];
      const mods = [testScript("test-dice", (api) => void api.hook("preStep", () => void out.push(api.env.random())))];
      if (other) mods.unshift(testScript("test-other", (api) => void api.hook("preStep", () => void api.env.range(0, 9))));
      withTestScripts(sim, ...mods);
      const rng = [sim.state.rng, sim.state.rngBots, sim.state.rngCosmetic];
      runTicks(sim, 5);
      expect([sim.state.rng, sim.state.rngBots, sim.state.rngCosmetic]).toEqual(rng);
      return out;
    };
    const a = draws(false);
    expect(new Set(a).size).toBe(5);
    expect(draws(true)).toEqual(a);
  });
});

describe("who may know a script's key", () => {
  test("the server's unless shown; public data to everyone; a soldier's key by the groups it is known by", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    withTestScripts(sim, testScript("test-show", (api) => {
      api.env.set("secret", 1);
      api.env.set("round", 3);
      api.env.show("round", "public");
      api.env.soldierSet(s.id, "class", "medic");
      api.env.soldierSet(s.id, "cash", 50);
      api.env.show("class", "presence");
      api.env.show("cash", "owner");
    }));
    const bag = (groups: number): Json => (projectState(sim.state, groups).scripts?.bags["test-show"] ?? null) as Json;
    expect(bag(GROUPS.public)).toMatchObject({ rng: 0, data: { round: 3 }, soldiers: {} });
    expect(bag(GROUPS.public | GROUPS.presence)).toMatchObject({ data: { round: 3 }, soldiers: { [s.id]: { class: "medic" } } });
    expect(bag(GROUPS.public | GROUPS.presence | GROUPS.owner)).toMatchObject({ soldiers: { [s.id]: { class: "medic", cash: 50 } } });
    // The server's own: everything, its dice too.
    expect(projectState(sim.state, GROUPS.server | GROUPS.public).scripts).toEqual(sim.state.scripts);
    // The lobby: what is public alone.
    expect(lobbyState(sim, { things: new Map(), tiles: [], lamps: [] } as never).scripts?.bags["test-show"]?.data).toEqual({ round: 3 });
  });
});

describe("the scripts hear the sim's events", () => {
  test("inside the tick as it ends, in order, with their stamps — an action's between two ticks at the next one's end; a batch once a tick", () => {
    const sim = rangeSim();
    const a = addAt(sim, 5.5, 4.5);
    const heard: string[] = [];
    const batches: number[] = [];
    withTestScripts(sim, testScript("test-ear", (api) => {
      api.on("hit", (e, at) => void heard.push(`hit ${e.targetId} @${at.tick}`));
      api.onAny((type, _e, at) => void (type === "spawn" && heard.push(`spawn @${at.tick}`)));
      api.onBatch((events) => void batches.push(events.length));
      // What it does on hearing is the tick's: it is written into the state there.
      api.on("death", (e) => api.env.set("last", e.victimId));
    }));
    applyDamage(sim, a.id, blow({ damage: 30 }));
    expect(heard).toEqual([]);
    expect(sim.state.scripts!.events.map((e) => e.type)).toEqual(["hit"]);
    sim.addSoldier({ name: "b", team: 1 });
    runTicks(sim, 1);
    expect(heard).toEqual([`hit ${a.id} @1`, "spawn @1"]);
    expect(sim.state.scripts!.events).toEqual([]);
    applyDamage(sim, a.id, blow({ damage: 500 }));
    runTicks(sim, 1);
    expect(sim.state.scripts!.bags["test-ear"]!.data.last).toBe(a.id);
    expect(batches[0]).toBe(2);
  });

  test("a listener that throws stops nobody; what it threw goes to the host, or out once the pass is over", () => {
    const sim = rangeSim();
    const a = addAt(sim, 5.5, 4.5);
    const heard: number[] = [];
    withTestScripts(sim, testScript("test-throw", (api) => {
      api.on("hit", () => {
        throw new Error("boom");
      });
      api.on("hit", (e) => void heard.push(e.damage));
    }));
    applyDamage(sim, a.id, blow({ damage: 5 }));
    expect(() => runTicks(sim, 1)).toThrow("boom");
    expect(heard).toEqual([5]);
    const errors: unknown[] = [];
    sim.scripts.bus.onError = (e) => void errors.push((e as Error).message);
    applyDamage(sim, a.id, blow({ damage: 6 }));
    runTicks(sim, 1);
    expect([heard, errors]).toEqual([[5, 6], ["boom"]]);
  });
});

describe("what scripts keep, and what goes", () => {
  test("a soldier's record goes once it has left; a restart lets go of every soldier's, the script's own data stays; detached, its hooks go", () => {
    const sim = rangeSim();
    const a = addAt(sim, 5.5, 4.5);
    let hooked = 0;
    const off = withTestScripts(sim, testScript("test-keep", (api) => {
      api.env.set("own", true);
      api.env.soldierSet(a.id, "k", 1);
      api.hook("preStep", () => void hooked++);
    }));
    const bag = () => sim.state.scripts!.bags["test-keep"]!;
    runTicks(sim, 1);
    expect(bag().soldiers[a.id]).toEqual({ k: 1 });
    sim.reset();
    expect([bag().soldiers, bag().data]).toEqual([{}, { own: true }]);
    off();
    runTicks(sim, 2);
    expect([hooked, sim.scripts.any, sim.hooks.preStep.size]).toEqual([1, false, 0]);
    expect(() => sim.scripts.attach(testScript("test-keep", () => {}))).not.toThrow();
    expect(() => sim.scripts.attach(testScript("test-keep", () => {}))).toThrow(/attached already/);
  });
});
