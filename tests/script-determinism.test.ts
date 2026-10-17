/**
 * A scripted match is deterministic (M10 SC2): a test script that keeps to the contract — its dice, smath, the
 * sim's time, its data in the state, hooks that change and cancel, listeners that act — replays to every recorded
 * hash; a snapshot taken mid-match, its data in it, goes on to the same hashes; a replay records its scripts (format
 * 3) and is refused without them; a match without scripts records as it always has (format 2).
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { applyDamage } from "../src/sim/damage/damage";
import { createMatch } from "../src/sim/recipe";
import { encodeReplay, parseReplay, playReplay, REPLAY_FORMAT, REPLAY_FORMAT_SCRIPTS, replayMatch, replayProblems, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import type { ScriptModule } from "../src/sim/scripts/host";
import type { CommandSet, Sim } from "../src/sim/sim";
import { resolverOf, testScript, withTestScripts } from "./test-scripts";

const NONE: CommandSet = new Map();
const RECIPE: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [3, 3], seed: 0x5c2, options: { modeOptions: { scoreLimit: 50 } } };

/**
 * Low gravity of a kind: every blow scaled by a number its dice drew once a second; a tally of deaths kept in the
 * state; a status dosed on a soldier now and then at its dice's pick; its own heads-up kept per soldier; a shot
 * cancelled every so often (by smath's sine of the tick).
 */
const chaos = (version = 1): ScriptModule =>
  testScript(
    "test-chaos",
    (api) => {
      const { env } = api;
      env.set("scale", 1);
      api.hook("preStep", () => {
        if (env.tick() % 64 === 1) env.set("scale", Math.round(env.range(0.5, 1.5) * 100) / 100);
      });
      api.hook("damage", (_c, _id, info) => ({ ...info, damage: Math.round(info.damage * (env.get("scale") as number)) }));
      api.hook("fire", () => (env.math.sin(env.tick() * 0.37) > 0.8 ? null : undefined));
      api.hook("respawnDelay", () => ({ delay: 1 + Math.floor(env.random() * 3) }));
      api.on("death", (e) => {
        env.set("deaths", ((env.get("deaths") as number | undefined) ?? 0) + 1);
        env.soldierSet(e.victimId, "fell", env.tick());
      });
      api.hook("postStep", (ctx) => {
        if (env.tick() % 97 !== 0) return;
        const alive = ctx.state.soldiers.filter((s) => s.alive);
        const pick = env.pick(alive);
        if (pick) applyDamage(ctx, pick.id, { attackerId: -1, source: "world", damage: 7, angle: 0, x: pick.x, y: pick.y, z: 1, type: "fire", penetration: 0, byId: -1, fromAbove: false });
      });
    },
    version,
  );

/** A match of `RECIPE` with `modules` attached, recorded for `steps`. */
function record(steps: number, modules: readonly ScriptModule[], here = false): { sim: Sim; recorder: ReplayRecorder } {
  const { sim } = createMatch({ ...RECIPE, map: mapById(RECIPE.map) });
  withTestScripts(sim, ...modules);
  const recorder = new ReplayRecorder(sim, RECIPE, undefined, here);
  for (let i = 0; i < steps; i++) {
    sim.step(NONE);
    recorder.record(NONE);
  }
  return { sim, recorder };
}

describe("a scripted match replays exactly", () => {
  test("recorded with its script: format 3, its ref in the file; played back with it, every hash is the recorded one", () => {
    const { sim, recorder } = record(64 * 12, [chaos()]);
    const replay = parseReplay(encodeReplay(recorder.replay()));
    expect(replay.format).toBe(REPLAY_FORMAT_SCRIPTS);
    expect(replay.scripts).toEqual([{ id: "test-chaos", hash: expect.stringMatching(/^[0-9a-f]{8}$/), tick: 0 }]);
    // It did something: deaths were tallied, and a hash of the same match without it differs.
    expect(sim.state.scripts!.bags["test-chaos"]!.data.deaths).toBeGreaterThan(0);
    const plain = record(64 * 12, []);
    expect(plain.sim.stateHash()).not.toBe(sim.stateHash());
    const played = playReplay(replay, mapById, undefined, resolverOf(chaos()));
    expect(played).toMatchObject({ ok: true, differsAt: -1, final: replay.final });
  });

  test("without its script, or with another version of it, it is not played: the problems say which", () => {
    const replay = record(64, [chaos()]).recorder.replay();
    expect(replayProblems(replay)).toContain(`its script "test-chaos" (${replay.scripts![0]!.hash}) is not here`);
    expect(replayProblems(replay, resolverOf(chaos(2))).some((p) => p.startsWith('its script "test-chaos" is'))).toBe(true);
    expect(() => replayMatch(replay, mapById)).toThrow(/not here/);
    expect(replayProblems(replay, resolverOf(chaos()))).toEqual([]);
    // A runtime of another version is another script's budget: refused too.
    const other = { ...chaos(), runtime: "quickjs-ng@9" };
    expect(replayProblems(replay, resolverOf(other)).some((p) => p.includes("ran in the host"))).toBe(true);
  });

  test("a match without scripts records as it always has: format 2, no scripts in the file, no scripts in the state", () => {
    const { sim, recorder } = record(64, []);
    const replay = recorder.replay();
    expect([replay.format, "scripts" in replay, "scripts" in sim.state]).toEqual([REPLAY_FORMAT, false, false]);
  });

  test("a replay that begins mid-match (its start a snapshot with the script's data in it) plays on to the same hashes", () => {
    const first = record(64 * 5, [chaos()]);
    const recorder = new ReplayRecorder(first.sim, RECIPE, undefined, true);
    for (let i = 0; i < 64 * 6; i++) {
      first.sim.step(NONE);
      recorder.record(NONE);
    }
    const replay = parseReplay(encodeReplay(recorder.replay()));
    expect(replay.start?.state.scripts?.bags["test-chaos"]).toBeDefined();
    expect(playReplay(replay, mapById, undefined, resolverOf(chaos()))).toMatchObject({ ok: true, final: replay.final });
  });
});

describe("a snapshot of a scripted match", () => {
  test("taken mid-match with the script's state in it, loaded into a fresh sim with the script attached: the same hashes from there on", () => {
    const a = record(64 * 7, [chaos()]).sim;
    const snap = a.snapshot();
    const { sim: b } = createMatch({ ...RECIPE, map: mapById(RECIPE.map) });
    withTestScripts(b, chaos());
    b.loadState(snap);
    expect(b.stateHash()).toBe(a.stateHash());
    for (let i = 0; i < 64 * 5; i++) {
      a.step(NONE);
      b.step(NONE);
      if (i % 64 === 63) expect(b.stateHash()).toBe(a.stateHash());
    }
    expect(b.state.scripts!.bags["test-chaos"]!.data).toEqual(a.state.scripts!.bags["test-chaos"]!.data);
  });
});
