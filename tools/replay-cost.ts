/**
 * What recording a match costs, and what a jump in its replay costs (docs/plan D23; src/replay/recorder.ts,
 * sim/replay-seek.ts): a five-a-side played headless for some minutes, one soldier of it driven as a player is — its
 * aim turning every tick, which is the worst a recorder meets — and measured:
 *
 *   bun tools/replay-cost.ts [minutes=10] [mode=tdm] [map=dust-yard] [bots=4v5]
 *
 * - the tape: bytes a minute for the human, the file's size, what the same list of commands takes as JSON;
 * - the recorder's time in a tick, beside the tick's own;
 * - what the recorder holds;
 * - a keyframe's size, and a jump back in the replay: the worst (a keyframe's whole spacing run again) and the mean.
 *
 * A measurement, not a test: run it on a quiet machine.
 */
import { mapById } from "../src/maps";
import { TapeRecorder } from "../src/replay/recorder";
import { decodeTape, encodeTape } from "../src/replay/tape";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { createMatch } from "../src/sim/recipe";
import { replayMatch, type ReplayRecipe } from "../src/sim/replay";
import { KEYFRAME_EVERY, ReplayRun } from "../src/sim/replay-seek";
import type { CommandSet } from "../src/sim/sim";
import { TICK_RATE } from "../src/sim/types";

const [minutes = "10", mode = "tdm", map = "dust-yard", bots = "4v5"] = process.argv.slice(2);
const steps = Math.round(Number(minutes) * 60 * TICK_RATE);
const recipe: ReplayRecipe = { mode, map: mapById(map).id, bots: bots.split("v").map(Number), seed: 0x5c121, options: { spawnProtection: 0, players: [{ name: "Player", team: 0 }], modeOptions: { scoreLimit: 0, timeLimit: 0 } } };

/** A player's command at `step`: it runs, and its aim and its reach change every tick (a hand on a mouse). */
function command(step: number): Command {
  const c: Command = { ...idleCommand(0), aimAngle: Math.atan2(Math.sin(step * 0.0213), Math.cos(step * 0.0171)), aimDist: 7 + 3 * Math.sin(step * 0.0531), moveX: Math.cos(step * 0.004) > 0 ? 1 : -1, moveY: Math.sin(step * 0.003) > 0 ? 0.7071067811865476 : 0 };
  if (step % 96 < 30) c.buttons = BUTTON.Fire;
  if (step % 640 === 5) c.buttons = BUTTON.Reload;
  return c;
}

const heap = (): number => {
  Bun.gc(true);
  return process.memoryUsage().heapUsed;
};

/** The match played for `steps` steps, recorded or not: what it took, and what the heap holds after. */
function play(record: boolean): { tickMs: number; recordMs: number; heap: number; recorder: TapeRecorder | null } {
  const { sim, players } = createMatch({ ...recipe, map: mapById(recipe.map) });
  const recorder = record ? new TapeRecorder(sim, recipe, { steps: Number.MAX_SAFE_INTEGER, bytes: Number.MAX_SAFE_INTEGER }) : null;
  const me = players[0]!;
  const commands = new Map<number, Command>();
  const given: CommandSet = commands;
  const before = heap();
  let tick = 0;
  let rec = 0;
  for (let step = 1; step <= steps; step++) {
    commands.set(me, command(step));
    const t0 = performance.now();
    sim.step(given);
    const t1 = performance.now();
    recorder?.record(given);
    tick += t1 - t0;
    rec += performance.now() - t1;
  }
  // (Kept alive past the measurement: what it holds is what is measured.)
  const held = heap() - before;
  return { tickMs: tick / steps, recordMs: rec / steps, heap: held, recorder };
}

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KB`;
const plain = play(false);
const taped = play(true);
const recorder = taped.recorder!;
const tape = recorder.tape()!;
const file = await encodeTape(tape, { build: "measure", modeName: mode, mapName: map, teams: [], players: [], date: "2026-10-02T00:00:00Z", ended: "left", winner: -1, result: "", kept: false });
const read = await decodeTape(file);
if (read.refused !== undefined) throw new Error(read.refused);
const json = JSON.stringify(read.replay.commands).length;
const mins = steps / TICK_RATE / 60;
console.log(`${mode} on ${map}, ${bots} bots and one player whose aim turns every tick, ${mins.toFixed(1)} min (${steps} steps)`);
console.log(`  tick: ${plain.tickMs.toFixed(3)} ms unrecorded, ${taped.tickMs.toFixed(3)} ms recorded; the recorder itself: ${(taped.recordMs * 1000).toFixed(1)} µs a tick (${((taped.recordMs / taped.tickMs) * 100).toFixed(1)} % of a tick; a hash a second is most of it)`);
console.log(`  tape: ${read.replay.commands.length} commands in ${kb(tape.packed.length)} — ${kb(tape.packed.length / mins)} a minute a player, ${(tape.packed.length / Math.max(1, read.replay.commands.length)).toFixed(1)} bytes a command (as JSON: ${kb(json)}); ${tape.marks.length} marks, ${tape.hashes.length} hashes`);
console.log(`  file: ${kb(file.length)} for ${mins.toFixed(1)} min (bots alone: the header, the recipe and the hashes — about ${kb(file.length - tape.packed.length)})`);
// (What the recorder holds is its commands' bytes — in a buffer that doubles as it grows: up to twice them —, a hash a second and its marks.)
const buffer = 2 ** Math.ceil(Math.log2(Math.max(4096, tape.packed.length)));
console.log(`  held: ${kb(buffer)} of buffer for ${kb(tape.packed.length)} of commands, ${kb(tape.hashes.length * 8 + tape.marks.length * 64)} of hashes and marks — ${kb((buffer + tape.hashes.length * 8 + tape.marks.length * 64) / mins)} a minute (the heap measured: ${kb(taped.heap - plain.heap)} more than unrecorded, within its noise)`);

// A jump back: the keyframe before it loaded, and what lies between run again.
const { sim } = replayMatch(read.replay, mapById);
const run = new ReplayRun(read.replay, sim);
const t0 = performance.now();
run.seek(sim, steps);
const through = performance.now() - t0;
const frame = JSON.stringify(sim.snapshot()).length;
const times: number[] = [];
let x = 12345;
for (let i = 0; i < 60; i++) {
  x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
  // (The worst first: just before a keyframe, so its whole spacing is run again.)
  const to = i === 0 ? Math.floor(steps / 2 / KEYFRAME_EVERY) * KEYFRAME_EVERY - 1 : Math.floor((x / 2 ** 32) * steps);
  const t = performance.now();
  run.seek(sim, to);
  times.push(performance.now() - t);
}
const mean = times.slice(1).reduce((a, b) => a + b, 0) / (times.length - 1);
console.log(`  replay: run through once in ${(through / 1000).toFixed(1)} s (${(steps / TICK_RATE / (through / 1000)).toFixed(0)}× real time), ${run.frames} keyframes of about ${kb(frame)} each (as JSON)`);
console.log(`  a jump back: ${times[0]!.toFixed(1)} ms at worst (a keyframe's ${KEYFRAME_EVERY} steps run again), ${mean.toFixed(1)} ms on average, ${Math.max(...times.slice(1)).toFixed(1)} ms the slowest of ${times.length - 1} at random`);
