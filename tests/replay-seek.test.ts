/**
 * A replay's head put anywhere (sim/replay-seek.ts; docs/plan D23): the
 * state after a jump is the state a straight run has at that step, to the
 * bit — over a whole bot match in every mode the game ships, through
 * keyframes kept as the head passes, thinned as they grow in number, loaded
 * for a jump back and run on from for a jump ahead, a share at a time.
 *
 * And the same through the game: the page's server plays the tape and jumps
 * in it (server/match-server.ts `seek`), the game's replica is sent the world
 * afresh, and what the game shows at a step is what a straight run shows.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { replayOptions } from "../src/client/replay-driver";
import { mapById, mapForMode } from "../src/maps";
import { TEST_PREFIX } from "../src/sim/registry";
import { createMatch } from "../src/sim/recipe";
import { playReplay, replayMatch, ReplayRecorder, type Replay, type ReplayRecipe } from "../src/sim/replay";
import { KEYFRAME_EVERY, ReplayRun } from "../src/sim/replay-seek";
import type { CommandSet } from "../src/sim/sim";
import { modes } from "../src/sim/teams/modes";
import { TICK_RATE } from "../src/sim/types";
import { gamesToEnd } from "./game-fixtures";

const NONE: CommandSet = new Map();
const games = gamesToEnd();
afterEach(() => games.end());

/** The modes the game ships (a test's own are another file's). */
const MODES = Object.keys(modes()).filter((id) => !id.startsWith(TEST_PREFIX));

/** Seconds of each mode's match: past a match's end, its pause and into the next where the mode plays to a clock. */
const SECONDS = 26;

/** A bot match of `mode` on its own ground: one that ends inside the tape where the mode has an end (a short clock, a short pause before the next). */
function recipeOf(mode: string): ReplayRecipe {
  const def = modes()[mode]!;
  const sides = def.teams.length;
  const timed = def.options?.timeLimit !== undefined || def.options?.scoreLimit !== undefined;
  return {
    mode,
    map: mapForMode(mode).id,
    // The mode's own roster where it has one (a heist's guards), else three a side.
    bots: def.bots ?? Array.from({ length: sides }, () => 3),
    seed: 0x5eed + mode.length,
    options: { spawnProtection: 0, ...(timed ? { modeOptions: { timeLimit: 16, intermission: 4 } } : {}) },
  };
}

/** `recipe`'s match played by its bots for `steps` steps and recorded: the replay, and the state's hash after every step (index: the step; 0: as it was made). */
function straight(recipe: ReplayRecipe, steps: number): { replay: Replay; hashes: number[] } {
  const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
  const recorder = new ReplayRecorder(sim, recipe);
  const hashes = [sim.stateHash()];
  for (let step = 1; step <= steps; step++) {
    sim.step(NONE);
    recorder.record(NONE);
    hashes.push(sim.stateHash());
  }
  return { replay: recorder.replay(), hashes };
}

/** Steps to jump to, in the order asked: ahead of everywhere the head has been, back, a little way on, the ends, the same place twice. */
function jumps(steps: number, seed: number): number[] {
  let x = seed >>> 0;
  const next = (): number => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
  const at = (share: number): number => Math.round(steps * share);
  const out = [at(0.62), at(0.2), at(0.2), at(0.2) + 7, at(0.9), 0, steps, at(0.5), at(0.5) - 1, at(0.5) + KEYFRAME_EVERY + 3, 1, steps - 1];
  for (let i = 0; i < 14; i++) out.push(Math.floor(next() * (steps + 1)));
  return out;
}

describe("the state after a jump is the state of a straight run", () => {
  for (const mode of MODES) {
    test(
      `${mode}: a whole bot match, jumped about in — back, ahead, to its ends, a share of the way at a time`,
      () => {
        const recipe = recipeOf(mode);
        const steps = SECONDS * TICK_RATE;
        const { replay, hashes } = straight(recipe, steps);
        // (The tape is one this build plays: a straight playback finds every recorded hash.)
        expect(playReplay(replay, mapById)).toMatchObject({ ok: true, steps });
        // Where the mode has an end, the match reached it — and went on into the next.
        if (recipe.options?.modeOptions) expect(new Set(hashes.slice(18 * TICK_RATE)).size).toBeGreaterThan(1);
        for (const plan of [{}, { every: 96, most: 5 }]) {
          const { sim } = replayMatch(replay, mapById);
          const run = new ReplayRun(replay, sim, plan);
          expect(sim.stateHash()).toBe(hashes[0]!);
          let budget = 0;
          for (const to of jumps(steps, 0xc0ffee + mode.length)) {
            // Every third jump is run a share at a time, as a page runs it: 37 steps a call.
            const most = budget++ % 3 === 0 ? 37 : Number.POSITIVE_INFINITY;
            let landed = run.seek(sim, to, most);
            for (let calls = 0; !landed; calls++) {
              expect(run.info.seeking).toBe(to);
              if (calls > steps) throw new Error("a jump that never lands");
              landed = run.seek(sim, undefined, most);
            }
            expect({ mode, to, step: run.info.step, seeking: run.info.seeking, hash: sim.stateHash() }).toEqual({ mode, to, step: to, seeking: null, hash: hashes[to]! });
            // And it plays on from there as the straight run did.
            if (to + 3 <= steps) {
              for (let i = 0; i < 3; i++) run.step(sim);
              expect({ mode, after: to + 3, hash: sim.stateHash() }).toEqual({ mode, after: to + 3, hash: hashes[to + 3]! });
            }
          }
          // The head has been everywhere: no hash was other than the recorded one, however it got there.
          run.seek(sim, steps);
          expect(run.info).toMatchObject({ step: steps, over: true, differsAt: -1, reached: steps });
          // Keyframes are kept as the plan says: thinned to a few, or every five seconds of the match.
          if (plan.most) expect(run.frames).toBeLessThanOrEqual(plan.most);
          else expect(run.frames).toBe(Math.floor(steps / KEYFRAME_EVERY) + 1);
        }
      },
      120_000,
    );
  }

  test("a jump back loads a keyframe and runs on from it: never the match from its start", () => {
    const recipe = recipeOf("tdm");
    const steps = 20 * TICK_RATE;
    const { replay } = straight(recipe, steps);
    const { sim } = replayMatch(replay, mapById);
    const run = new ReplayRun(replay, sim);
    run.seek(sim, steps);
    let stepped = 0;
    const step = sim.step.bind(sim);
    sim.step = (commands, actions) => {
      stepped++;
      step(commands, actions);
    };
    // Back to the middle of a keyframe's span: what is run again is under a keyframe's spacing.
    const to = 2 * KEYFRAME_EVERY + 100;
    run.seek(sim, to);
    expect([run.info.step, stepped]).toEqual([to, 100]);
    // On a keyframe: nothing is run at all.
    stepped = 0;
    run.seek(sim, KEYFRAME_EVERY);
    expect([run.info.step, stepped]).toEqual([KEYFRAME_EVERY, 0]);
    // A little way ahead of where it stands: run on, nothing loaded.
    stepped = 0;
    run.seek(sim, KEYFRAME_EVERY + 40);
    expect(stepped).toBe(40);
  });
});

/**
 * A state as text, its keys in one order whatever order they were set in: two copies of a match that were sent it by
 * different ways — every patch from its start; whole, then a few patches — hold the same values, and need not hold
 * their keys in the same order (the canonical hash walks them as they stand).
 */
const image = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (v !== null && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));

describe("a replay watched in the game, its head put about", () => {
  for (const local of [false, true]) {
    test(
      `${local ? "stepped in the page (the local fallback)" : "through the page's server"}: the world shown after a jump is the one a straight watch shows, and its systems start afresh`,
      () => {
        const recipe: ReplayRecipe = { ...recipeOf("tdm"), map: "dust-yard", bots: [2, 2] };
        const steps = 14 * TICK_RATE;
        const { replay, hashes } = straight(recipe, steps);
        const targets = [Math.round(steps * 0.7), 200, 201, steps, 64, Math.round(steps * 0.4)];
        /** What a game that watches the tape straight shows at the steps asked about: its own sim's state (a client's copy of the match). */
        const shown = new Map<number, string>();
        const asked = new Set(targets.flatMap((to) => [to, to + 5]));
        const first = games.make({ ...replayOptions(replay), local });
        for (let f = 0; f < 4000 && !first.game.driver.playback!()!.over; f++) {
          first.game.advance(1 / 64, false);
          const at = first.game.driver.playback!()!.step;
          if (asked.has(at)) shown.set(at, image(first.game.sim.state));
        }
        expect(first.game.driver.playback!()!.step).toBe(steps);
        const { game } = games.make({ ...replayOptions(replay), local });
        const driver = game.driver;
        const info = () => driver.playback!()!;
        let resets = 0;
        game.sim.events.on("reset", () => void resets++);
        /** Frames until a jump has landed (none passes on the way: the clock's own ticks wait). */
        const land = (to: number): void => {
          driver.seek!(to);
          for (let f = 0; f < 4000 && info().seeking !== null; f++) game.advance(1 / 64, false);
          expect(info()).toMatchObject({ step: to, seeking: null });
        };
        for (const to of targets) {
          const before = resets;
          land(to);
          expect({ to, truth: game.authority.stateHash(), resets: resets - before }).toEqual({ to, truth: hashes[to]!, resets: 1 });
          expect(image(game.sim.state) === shown.get(to)!).toBe(true);
          // It plays on from there as it did.
          if (to + 5 <= steps) {
            for (let f = 0; f < 5; f++) game.advance(1 / 64, false);
            expect({ at: info().step, truth: game.authority.stateHash() }).toEqual({ at: to + 5, truth: hashes[to + 5]! });
            expect(image(game.sim.state) === shown.get(to + 5)!).toBe(true);
          }
        }
        // Where it stands already: nothing jumps, nothing is said.
        const before = resets;
        driver.seek!(info().step);
        game.advance(0, false);
        expect(resets).toBe(before);
        expect(info().differsAt).toBe(-1);
      },
      120_000,
    );
  }
});
