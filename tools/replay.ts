/**
 * Replays from the command line (src/sim/replay.ts; docs/plan M3.10, D23).
 *
 *   bun tools/replay.ts record <file> [mode=tdm] [map=the mode's] [bots=5v5] [seconds=60] [seed]
 *     a bot match played headless and recorded: its recipe, its seed and a hash a second
 *     (replays/<name>.json is served by the dev server: `?replay=/replays/<name>.json` plays it in the page)
 *   bun tools/replay.ts check <file>
 *     the file played headless from its start: every recorded hash, and what a tick and the file cost — a replay as
 *     JSON, or a replay file as a player or a server keeps one (`.scrim-replay`: src/replay/tape.ts, its header
 *     checked as the game reads it)
 *
 * A match with players is recorded by the page itself (`?record=1`, then `__scrim.game.replay()`).
 */
import { mapById, mapForMode } from "../src/maps";
import { createMatch } from "../src/sim/recipe";
import { lengthText, TAPE_EXT } from "../src/replay/header";
import { decodeTape } from "../src/replay/tape";
import { encodeReplay, parseReplay, playReplay, replayProblems, ReplayRecorder, type Replay, type ReplayRecipe } from "../src/sim/replay";
import type { CommandSet } from "../src/sim/sim";
import { TICK_RATE } from "../src/sim/types";

const [command, file, ...rest] = process.argv.slice(2);
const usage = "usage: bun tools/replay.ts record <file> [mode] [map] [bots, e.g. 5v5] [seconds] [seed] | check <file>";
if ((command !== "record" && command !== "check") || !file) throw new Error(usage);

if (command === "record") {
  const [mode = "tdm", map, bots = "5v5", seconds = "60", seed] = rest;
  const recipe: ReplayRecipe = {
    mode,
    map: map && map !== "-" ? mapById(map).id : mapForMode(mode).id,
    bots: bots.split("v").map(Number),
    ...(seed !== undefined ? { seed: Number(seed) >>> 0 } : {}),
  };
  const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
  const recorder = new ReplayRecorder(sim, recipe);
  const none: CommandSet = new Map();
  const steps = Math.round(Number(seconds) * TICK_RATE);
  const t0 = performance.now();
  for (let step = 0; step < steps; step++) {
    sim.step(none);
    recorder.record(none);
  }
  const ms = performance.now() - t0;
  const text = encodeReplay(recorder.replay());
  await Bun.write(file, text);
  console.log(`${file}: ${steps} steps of ${mode} on ${recipe.map}, ${sim.state.soldiers.length} soldiers; ${(text.length / 1024).toFixed(1)} KB; ${(ms / steps).toFixed(3)} ms a tick`);
} else {
  let replay: Replay;
  if (file.endsWith(TAPE_EXT)) {
    const read = await decodeTape(await Bun.file(file).bytes());
    if (read.refused !== undefined) {
      console.log(`${file}: ${read.refused}`);
      process.exit(1);
    }
    const h = read.header;
    console.log(`${file}: ${h.modeName} on ${h.mapName}, ${lengthText(h.steps)}, ${h.result || "no end"}; recorded by ${h.build || "an unnamed build"} on ${h.date}; ${read.marks.length} marks`);
    replay = read.replay;
  } else replay = parseReplay(await Bun.file(file).text());
  for (const problem of replayProblems(replay)) console.log(`note: ${problem}`);
  const t0 = performance.now();
  const result = playReplay(replay, mapById);
  const ms = performance.now() - t0;
  console.log(
    result.ok
      ? `${file}: ${result.steps} steps replayed to the recorded hashes (${replay.hashes.length} of them, and the last state); ${(ms / Math.max(1, result.steps)).toFixed(3)} ms a tick`
      : `${file}: the state differs from the recorded one after step ${result.differsAt} of ${replay.steps}`,
  );
  if (!result.ok) process.exit(1);
}
