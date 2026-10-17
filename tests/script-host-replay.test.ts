/**
 * A match with hosted scripts replays exactly (M10 SC3): the replay carries each script's code, its runtime and what it
 * was handed (its input), and `ScriptHost.resolver` makes it again from that alone; a script attached in the middle of
 * the match (`host.add`: a `script` action) and one taken off (`host.remove`) are inputs the replay plays; a snapshot
 * taken mid-match — the scripts' stores, players' data, named timers, rules in it — reloads to the same hashes; a stop
 * by the wall clock's backstop is recorded as an input.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { ScriptHost } from "../src/script/host/host";
import { SCRIPT_RUNTIME } from "../src/script/host/load";
import { encodeReplay, parseReplay, playReplay, ReplayRecorder, replayProblems, type ReplayRecipe } from "../src/sim/replay";
import { example, hostedMatch, NONE, run, source } from "./script-host-fixtures";

const RECIPE: ReplayRecipe = { mode: "dm", map: "dust-yard", bots: [6], seed: 0x5c3 };

/** A busy script: dice, store, players' data, a named timer and an anonymous one, a hook that changes blows, a rule. */
const BUSY = `import { after, defineRule, dice, every, hook, on, player, players, store, timer, math } from "scrim";
  const scale = defineRule("busy.scale", { value: 1.5, min: 0.5, max: 3 });
  timer("wave", (n) => { store.set("waves", (store.get("waves") ?? 0) + 1); for (const p of players.alive()) if (dice.chance(0.3)) p.damage(3 + n); after(1.5, "wave", (n + 1) % 5); });
  after(1, "wave", 0);
  every(0.75, () => store.set("sine", Math.round(math.sin(store.get("ticks") ?? 0) * 1000)));
  hook("damage", (p) => ({ damage: Math.round(p.damage * scale.value) }));
  hook("postStep", (s) => store.set("ticks", s.tick));
  on("death", (e) => { const k = player(e.killerId); if (k) k.data.set("kills", (k.data.get("kills") ?? 0) + 1); });`;

/** Record `steps` of the match `h` hosts. */
function record(h: { sim: import("../src/sim/sim").Sim }, steps: number, here = false): ReplayRecorder {
  const recorder = new ReplayRecorder(h.sim, RECIPE, undefined, here);
  for (let i = 0; i < steps; i++) {
    h.sim.step(NONE);
    recorder.record(NONE);
  }
  return recorder;
}

describe("a match with hosted scripts", () => {
  test("replays exactly: its refs carry code, runtime and input, and the resolver makes the scripts again from them alone", async () => {
    const h = await hostedMatch(RECIPE, [source("busy", BUSY), example("gun-game.ts")]);
    const replay = parseReplay(encodeReplay(record(h, 64 * 30).replay()));
    expect(replay.scripts!.map((r) => [r.id, r.runtime, r.source !== undefined, r.input !== undefined])).toEqual([
      ["busy", SCRIPT_RUNTIME, true, true],
      ["gun-game", SCRIPT_RUNTIME, true, true],
    ]);
    // It did something.
    expect(h.sim.state.scripts!.bags.busy!.data.waves).toBeGreaterThan(5);
    const resolve = await ScriptHost.resolver(replay.scripts!);
    expect(replayProblems(replay, resolve)).toEqual([]);
    expect(playReplay(replay, mapById, undefined, resolve)).toMatchObject({ ok: true, differsAt: -1, final: replay.final });
  });

  test("a script attached in the middle of the match, and one taken off, are inputs the replay plays", async () => {
    const h = await hostedMatch(RECIPE, [source("busy", BUSY)]);
    const recorder = new ReplayRecorder(h.sim, RECIPE);
    const step = (n: number): void => {
      for (let i = 0; i < n; i++) {
        h.sim.step(NONE);
        recorder.record(NONE);
      }
    };
    step(64 * 5);
    expect(await h.host.add(example("one-in-the-chamber.ts"))).toBe(true);
    step(64 * 5);
    expect(h.host.remove("busy")).toBe(true);
    step(64 * 5);
    expect([h.sim.scripts.has("busy"), h.sim.scripts.has("one-in-the-chamber")]).toEqual([false, true]);
    const replay = parseReplay(encodeReplay(recorder.replay()));
    expect(replay.scripts!.map((r) => [r.id, r.later === true])).toEqual([
      ["busy", false],
      ["one-in-the-chamber", true],
    ]);
    expect(replay.actions.filter(([, a]) => a.type === "script").map(([s, a]) => [s, a.type === "script" ? a.op : ""])).toEqual([
      [64 * 5 + 1, "attach"],
      [64 * 10 + 1, "detach"],
    ]);
    const resolve = await ScriptHost.resolver(replay.scripts!);
    expect(playReplay(replay, mapById, undefined, resolve)).toMatchObject({ ok: true, final: replay.final });
  });

  test("a snapshot taken mid-match — stores, players' data, named timers, rules — reloads to the same hashes", async () => {
    const a = await hostedMatch(RECIPE, [source("busy", BUSY), example("gun-game.ts")]);
    run(a.sim, 64 * 9 + 17);
    const snap = a.sim.snapshot();
    const b = await hostedMatch(RECIPE, [source("busy", BUSY), example("gun-game.ts")]);
    b.sim.loadState(snap);
    expect(b.sim.stateHash()).toBe(a.sim.stateHash());
    for (let i = 0; i < 64 * 12; i++) {
      a.sim.step(NONE);
      b.sim.step(NONE);
      if (i % 64 === 63) expect(b.sim.stateHash()).toBe(a.sim.stateHash());
    }
    expect(b.sim.state.scripts!.bags.busy!.data.waves).toBe(a.sim.state.scripts!.bags.busy!.data.waves!);
  });

  test("a stop by the wall clock's backstop is recorded: a `script` detach the replay plays", async () => {
    let now = 0;
    // A clock that jumps a second at each look: the first call past the backstop is stopped by it.
    const clock = (): number => (now += 1000);
    const h = await hostedMatch(RECIPE, [source("slowpoke", `import { every, store } from "scrim"; every(0.5, () => { let x = 0; for (let i = 0; i < 1e6; i++) x += i; store.set("x", x); });`)], { clock, wallMs: 50, budgets: { call: 1e9, tick: 1e9 } });
    const recorder = record(h, 64 * 2);
    expect(h.sim.scripts.has("slowpoke")).toBe(false);
    const replay = recorder.replay();
    expect(replay.actions.filter(([, a]) => a.type === "script")).toEqual([[33, { type: "script", op: "detach", id: "slowpoke", note: "ran past the wall clock" }]]);
  });
});
