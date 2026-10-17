/**
 * A bad script does not hurt its match (M10 SC3: src/script/host/script.ts): an endless loop in a hook is stopped at
 * its budget and the blow lands as it would have; after `maxErrors` failures the script is taken off and the match
 * goes on; one that runs out of memory is stopped at once; a listener's throw is counted and the others still hear;
 * a tick's budget spent skips the rest of the tick's calls without counting them; a script whose loading throws is
 * not attached; and the failures are counted in the match's state (a snapshot carries them).
 */
import { describe, expect, test } from "bun:test";
import { createMatch } from "../src/sim/recipe";
import { mapById } from "../src/maps";
import { applyDamage } from "../src/sim/damage/damage";
import { hostedMatch, hostOn, run, source } from "./script-host-fixtures";

const RECIPE = { mode: "tdm", map: "dust-yard", bots: [3, 3], seed: 0x15 } as const;

/** A blow of `damage` on soldier `id` of `sim`'s, from the world, inside a tick of its own (a postStep hook is one). */
const blow = (damage: number, x = 0, y = 0) => ({ attackerId: -1, source: "world", damage, angle: 0, x, y, z: 1, type: "bullet", penetration: 0, byId: -1, fromAbove: false });

describe("a script that runs away", () => {
  test("an endless loop in its damage hook: the blow lands as it would have, the failure is counted, and at maxErrors the script is off — the match goes on", async () => {
    /** Blows dealt inside the tick, as the sim deals them, on the first soldier: what each took. */
    const blows = (sim: import("../src/sim/sim").Sim): number[] => {
      const dealt: number[] = [];
      const id = sim.state.soldiers[0]!.id;
      sim.hooks.postStep.add((ctx) => {
        const s = ctx.state.soldiers.find((x) => x.id === id)!;
        if (s.alive && ctx.state.tick % 8 === 0) dealt.push(applyDamage(ctx, s.id, blow(5, s.x, s.y)));
      });
      return dealt;
    };
    const h = await hostedMatch(RECIPE, [source("spin", `import { hook } from "scrim"; hook("damage", (p) => { for (;;) {} });`)], { maxErrors: 3 });
    const plain = createMatch({ ...RECIPE, map: mapById(RECIPE.map) }).sim;
    const sim = h.sim;
    const dealt = blows(sim);
    const plainDealt = blows(plain);
    run(sim, 64);
    run(plain, 64);
    const bag = sim.state.scripts!.bags.spin!;
    expect(bag.host!.errors).toBe(3);
    expect(bag.host!.off).toBe("3 failures");
    expect(sim.scripts.has("spin")).toBe(false);
    // Every blow landed whole (a stopped hook changes nothing): as in the same match with no script.
    expect(dealt.length).toBeGreaterThan(4);
    expect(dealt).toEqual(plainDealt);
    expect(h.lines().some((l) => l.includes("ran past its budget"))).toBe(true);
    expect(h.lines().some((l) => l.includes("stopped: 3 failures; the match goes on without it"))).toBe(true);
    run(sim, 64 * 3);
    expect(sim.state.tick).toBe(64 * 4);
  });

  test("a memory blow-up stops the script at once (its memory never comes back); the match goes on", async () => {
    const code = `import { every } from "scrim"; const keep = []; every(0.1, () => { for (let i = 0; i < 1e6; i++) keep.push("x".repeat(1000) + i); });`;
    const h = await hostedMatch(RECIPE, [source("hog", code)], { memory: 8 * 1024 * 1024, budgets: { call: 1e9, tick: 1e9 } });
    run(h.sim, 64);
    const part = h.sim.state.scripts!.bags.hog!.host!;
    expect([part.errors, part.off]).toEqual([1, "out of memory"]);
    expect(h.sim.scripts.has("hog")).toBe(false);
    run(h.sim, 64);
    expect(h.sim.state.tick).toBe(128);
  });

  test("a tick's budget spent: the rest of the tick's calls are skipped, not counted — the next tick has its own", async () => {
    // As each tick begins it spins through all of the tick's budget (a failure); as it ends it would count — skipped.
    const code = `import { hook, store } from "scrim";
      hook("preStep", () => { for (;;) {} });
      hook("postStep", () => store.set("n", (store.get("n") ?? 0) + 1));`;
    const h = await hostedMatch(RECIPE, [source("greedy", code)], { budgets: { call: 40, tick: 40 }, maxErrors: 100 });
    run(h.sim, 8);
    const bag = h.sim.state.scripts!.bags.greedy!;
    expect(bag.data.n).toBeUndefined();
    expect(bag.host!.errors).toBe(8);
    expect(h.sim.scripts.has("greedy")).toBe(true);
  });

  test("a listener that throws is counted; the script's other listeners still hear the event", async () => {
    const code = `import { on, store } from "scrim";
      on("spawn", () => { throw new Error("my bad"); });
      on("spawn", (e) => store.set("heard", (store.get("heard") ?? 0) + 1));`;
    const { sim } = createMatch({ mode: "tdm", map: mapById("dust-yard"), bots: [1, 1], seed: 3 });
    const h = await hostOn(sim, [source("half", code)]);
    sim.dispatch({ type: "addSoldier", init: { name: "Late", team: 0, isBot: true } });
    run(sim, 2);
    const bag = sim.state.scripts!.bags.half!;
    expect(bag.data.heard).toBe(1);
    expect(bag.host!.errors).toBe(1);
    expect(h.lines().some((l) => l.includes("Error: my bad"))).toBe(true);
  });

  test("a script whose loading throws is not attached, and says so; the match goes on with the others", async () => {
    const h = await hostedMatch(RECIPE, [source("broken", `import { on } from "scrim"; on("death", () => {}); null.boom;`), source("fine", `import { store } from "scrim"; store.set("ok", true);`)]);
    expect(h.sim.scripts.has("broken")).toBe(false);
    expect(h.sim.scripts.has("fine")).toBe(true);
    expect(h.lines().find((l) => l.includes("broken error: did not load"))).toContain("TypeError");
    run(h.sim, 32);
    expect(h.sim.state.tick).toBe(32);
  });

  test("its failures are the match's state: a snapshot carries them, and the reloaded match stops it at the same failure", async () => {
    const code = `import { every } from "scrim"; every(0.25, () => { throw new Error("again"); });`;
    const a = await hostedMatch(RECIPE, [source("flaky", code)], { maxErrors: 4 });
    run(a.sim, 40);
    const snap = a.sim.snapshot();
    expect(a.sim.state.scripts!.bags.flaky!.host!.errors).toBe(2);
    const b = await hostedMatch(RECIPE, [source("flaky", code)], { maxErrors: 4 });
    b.sim.loadState(snap);
    for (let i = 0; i < 64; i++) {
      a.sim.step(new Map());
      b.sim.step(new Map());
      expect(b.sim.stateHash()).toBe(a.sim.stateHash());
    }
    expect(a.sim.state.scripts!.bags.flaky!.host!.off).toBe("4 failures");
    expect(b.sim.scripts.has("flaky")).toBe(false);
  });
});
