/**
 * Replays (docs/plan M3.10, D23; sim/replay.ts): a match recorded as its
 * inputs — the recipe and seed, the commands of every step, every action —
 * written to a file and played back to the same state hash every second, in
 * Bun and under Node (V8).
 */
import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { mapById } from "../src/maps";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { createMatch } from "../src/sim/recipe";
import { encodeReplay, engineFingerprint, parseReplay, playReplay, REPLAY_FORMAT, REPLAY_HASH_EVERY, replayProblems, ReplayPlayback, ReplayRecorder, type Replay, type ReplayRecipe } from "../src/sim/replay";
import type { CommandSet, Sim } from "../src/sim/sim";
import type { ReplayReport } from "./replay-runner";

const NODE = Bun.which("node");
const NONE: CommandSet = new Map();

/** A bot match: Team Deathmatch on Dust Yard, three a side, at night in the rain. */
const BOT_MATCH: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [3, 3], difficulty: "hard", seed: 0x5eed, options: { hour: 21, weather: { weather: "rain", weatherIntensity: 0.7 }, modeOptions: { scoreLimit: 20 } } };

/** Record `steps` of a match made from `recipe`: `drive` gives each step's commands (and may dispatch actions first). */
function record(recipe: ReplayRecipe, steps: number, drive: (sim: Sim, step: number, players: readonly number[]) => CommandSet = () => NONE): { replay: Replay; sim: Sim } {
  const { sim, players } = createMatch({ ...recipe, map: mapById(recipe.map) });
  const recorder = new ReplayRecorder(sim, recipe);
  for (let step = 1; step <= steps; step++) {
    const commands = drive(sim, step, players);
    sim.step(commands);
    recorder.record(commands);
  }
  return { replay: recorder.replay(), sim };
}

/** A player who runs, turns, fires, reloads, throws and switches, by the step. */
function playerCommand(step: number): Command {
  const phase = Math.floor(step / 64) % 6;
  const c: Command = { ...idleCommand(0), aimAngle: (step * 0.021) % (Math.PI * 2), aimDist: 9, moveX: Math.cos(step * 0.013), moveY: Math.sin(step * 0.007) };
  if (phase === 1 || phase === 4) c.buttons = step % 4 === 0 ? 0 : BUTTON.Fire;
  if (phase === 2 && step % 64 === 3) c.buttons = BUTTON.Reload;
  if (phase === 3 && step % 64 === 3) c.slot = 3;
  if (phase === 3 && step % 64 > 20 && step % 64 < 45) c.buttons = BUTTON.Fire;
  if (phase === 5 && step % 64 === 3) c.slot = 0;
  // A second of nothing at all now and then: the soldier is given no command (the sim holds its last, then idles).
  return c;
}

describe("a recorded match replays to the same hashes", () => {
  test("a bot match: its file holds the versions, the recipe and a hash a second, and plays back to every one of them", async () => {
    const { replay, sim } = record(BOT_MATCH, 64 * 30);
    expect([replay.format, replay.engine, replay.steps, replay.hashEvery]).toEqual([REPLAY_FORMAT, engineFingerprint(), 64 * 30, REPLAY_HASH_EVERY]);
    expect(replay.content).toMatch(/^[0-9a-f]{8}$/);
    expect(replay.recipe).toEqual(BOT_MATCH);
    expect(replay.hashes).toHaveLength(30);
    expect(new Set(replay.hashes).size).toBe(30);
    expect(replay.final).toBe(sim.stateHash());
    // Bots take no commands and the match no actions: the file is its recipe and its hashes.
    expect([replay.commands, replay.actions]).toEqual([[], []]);
    const file = `${tmpdir()}/scrim-replay-${process.pid}-bots.json`;
    try {
      await Bun.write(file, encodeReplay(replay));
      const loaded = parseReplay(await Bun.file(file).text());
      expect(loaded).toEqual(replay);
      expect(replayProblems(loaded)).toEqual([]);
      expect(playReplay(loaded, mapById)).toEqual({ ok: true, differsAt: -1, steps: 64 * 30, final: replay.final });
    } finally {
      await rm(file, { force: true });
    }
  }, 60_000);

  test("a player's match: commands kept only where they change, actions with their step — a gun given, a rule set, a body taken, a restart", () => {
    const recipe: ReplayRecipe = { mode: "sandbox", map: "dust-yard", bots: [1, 2], seed: 77, options: { players: [{ name: "Player", team: 0 }], rules: { infiniteAmmo: false } } };
    const { replay } = record(recipe, 64 * 24, (sim, step, players) => {
      const me = players[0]!;
      if (step === 100) sim.give(me, "longshot");
      if (step === 300) sim.dispatch({ type: "setRules", rules: { friendlyFire: true, godMode: true } });
      if (step === 500) sim.dispatch({ type: "setTimeOfDay", hour: 2, moonlight: 0.1 });
      if (step === 700) sim.takeControl(me, sim.state.soldiers.find((s) => s.isBot && s.team === 0)!.id);
      if (step === 900) sim.reset();
      // Between steps 400 and 464 the player's client sends nothing.
      return step >= 400 && step < 464 ? NONE : new Map([[me, playerCommand(step)]]);
    });
    expect(replay.actions.map(([step, a]) => [step, a.type])).toEqual([
      [100, "give"],
      [300, "setRules"],
      [500, "setTimeOfDay"],
      [700, "takeControl"],
      [900, "reset"],
    ]);
    // A command a step while the player turns; none for the second it sent nothing (one entry says so).
    expect(replay.commands.length).toBeGreaterThan(1000);
    expect(replay.commands.filter(([, , c]) => c === null).map(([step]) => step)).toEqual([400]);
    const wired = parseReplay(encodeReplay(replay));
    expect(playReplay(wired, mapById)).toMatchObject({ ok: true, differsAt: -1, steps: 64 * 24 });
    // And the check can tell: one command changed, and the hashes part from the recorded ones within the second.
    const at = wired.commands.findIndex(([step]) => step > 200);
    const tampered: Replay = { ...wired, commands: wired.commands.map((entry, i) => (i === at && entry[2] ? [entry[0], entry[1], { ...entry[2], moveX: -entry[2].moveX, moveY: -entry[2].moveY }] : entry)) };
    const played = playReplay(tampered, mapById);
    expect(played.ok).toBe(false);
    expect(played.differsAt).toBeGreaterThan(200);
    expect(played.differsAt).toBeLessThanOrEqual(64 * 5);
  }, 60_000);

  test("a held key is one entry: a soldier running straight for ten seconds is recorded in two commands", () => {
    const recipe: ReplayRecipe = { mode: "sandbox", map: "dust-yard", bots: [0, 0], seed: 3, options: { players: [{ name: "Player", team: 0 }] } };
    const run: Command = { ...idleCommand(0.5), moveX: 1 };
    const { replay } = record(recipe, 640, (_sim, step, players) => new Map([[players[0]!, step <= 320 ? run : idleCommand(0.5)]]));
    expect(replay.commands.map(([step]) => step)).toEqual([1, 321]);
    expect(playReplay(replay, mapById).ok).toBe(true);
    const playback = new ReplayPlayback(replay);
    let steps = 0;
    while (playback.next()) steps++;
    expect([steps, playback.done, playback.next()]).toEqual([640, true, null]);
  }, 60_000);

  test("the recorder keeps its own record of the actions: the sim's log may be trimmed under it", () => {
    const recipe: ReplayRecipe = { mode: "sandbox", map: "dust-yard", bots: [0, 1], seed: 5, options: { players: [{ name: "Player", team: 0 }] } };
    const { replay } = record(recipe, 400, (sim, step, players) => {
      if (step % 3 === 0) sim.dispatch({ type: "refill", id: players[0]! });
      // As the local driver does when the log grows long: only the newest are kept.
      if (step % 50 === 0) sim.actionLog.splice(0, sim.actionLog.length - 2);
      return NONE;
    });
    expect(replay.actions).toHaveLength(133);
    expect(replay.actions.map(([step]) => step)).toEqual(Array.from({ length: 133 }, (_, i) => (i + 1) * 3));
    expect(playReplay(replay, mapById).ok).toBe(true);
  });

  test("a file that is no replay is refused, saying why; another build's or other content's is named before it is played", () => {
    const { replay } = record(BOT_MATCH, 64);
    const text = encodeReplay(replay);
    const with_ = (change: object): string => JSON.stringify({ ...(JSON.parse(text) as object), ...change });
    expect(() => parseReplay("null")).toThrow("Not a replay");
    expect(() => parseReplay(with_({ format: 99 }))).toThrow("its format is 99");
    expect(() => parseReplay(with_({ hashes: [] }))).toThrow("its hashes are not one for every interval");
    expect(() => parseReplay(with_({ actions: [[1, { type: "no-such-action" }]] }))).toThrow("an action the sim does not take");
    expect(() => parseReplay(with_({ commands: [[5, 1, null], [2, 1, null]] }))).toThrow("a command out of step");
    expect(() => parseReplay(with_({ recipe: { mode: "tdm" } }))).toThrow("no match recipe with a map's id");
    expect(replayProblems(parseReplay(with_({ engine: "00000000", content: "ffffffff" })))).toEqual([
      `recorded by another build of the sim (00000000, this is ${engineFingerprint()})`,
      expect.stringContaining("recorded with other content (ffffffff"),
    ]);
  });
});

describe("a replay recorded in Bun plays the same under Node (V8)", () => {
  if (!NODE) {
    test.skip("SKIPPED: `node` is not on the PATH, so nothing checked that a replay plays the same in V8 (install Node 22 or later)", () => {});
    return;
  }

  test("a bot match and a player's match: every recorded hash, the final state and the engine's fingerprint are Bun's", async () => {
    const dir = `${tmpdir()}/scrim-replay-v8-${process.pid}`;
    try {
      const built = await Bun.build({ entrypoints: [`${import.meta.dir}/replay-runner.ts`], target: "node", format: "esm", outdir: dir, naming: "replay-runner.mjs" });
      if (!built.success) throw new Error(`bundling the replay runner for Node failed:\n${built.logs.join("\n")}`);
      const bots = record(BOT_MATCH, 64 * 20).replay;
      const player = record({ mode: "dm", map: "dust-yard", bots: [3], seed: 9, options: { players: [{ name: "Player", team: 0 }] } }, 64 * 12, (sim, step, players) => {
        if (step === 200) sim.give(players[0]!, "scattergun");
        return new Map([[players[0]!, playerCommand(step)]]);
      }).replay;
      for (const [name, replay] of [["bots", bots], ["player", player]] as const) {
        const file = `${dir}/${name}.json`;
        await Bun.write(file, encodeReplay(replay));
        const proc = Bun.spawn([NODE, `${dir}/replay-runner.mjs`, file], { stdout: "pipe", stderr: "pipe" });
        const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
        if (code !== 0) throw new Error(`the replay runner failed under Node (exit ${code}):\n${err.slice(-4000)}`);
        const report = JSON.parse(out) as ReplayReport;
        expect({ name, ...report }).toEqual({ name, ok: true, differsAt: -1, steps: replay.steps, final: replay.final, engine: replay.engine, problems: [] });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
