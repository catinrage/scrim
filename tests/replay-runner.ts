/**
 * A replay played in any engine (docs/plan M3.10, D18; not a test file
 * itself): tests/sim-replay.test.ts bundles this for Node (`bun build
 * --target=node`) and runs it under V8 on a file recorded in Bun.
 *
 *   node replay-runner.mjs <a replay file>
 *
 * A replay as plain JSON (sim/replay.ts `encodeReplay`), or a replay file as a player or a server keeps one
 * (`.scrim-replay`: src/replay/tape.ts) — tests/replays-v8.test.ts plays a dedicated server's.
 *
 * Nothing here is Bun's: `node:fs` and the sim.
 */
import { readFileSync } from "node:fs";
import { mapById } from "../src/maps";
import { TAPE_EXT } from "../src/replay/header";
import { decodeTape } from "../src/replay/tape";
import { engineFingerprint, parseReplay, playReplay, replayProblems, type Replay, type ReplayResult } from "../src/sim/replay";

export interface ReplayReport extends ReplayResult {
  /** This engine's fingerprint of the sim (the recording engine's is in the file). */
  readonly engine: string;
  readonly problems: readonly string[];
}

const file = process.argv[2];
if (!file) throw new Error("usage: replay-runner <a replay file>");
/** The replay a file holds: a tape (its header checked, as the game reads one), or plain JSON. */
async function replayOfFile(path: string): Promise<Replay> {
  if (!path.endsWith(TAPE_EXT)) return parseReplay(readFileSync(path, "utf8"));
  const read = await decodeTape(new Uint8Array(readFileSync(path)));
  if (read.refused !== undefined) throw new Error(read.refused);
  return read.replay;
}

const replay = await replayOfFile(file);
const report: ReplayReport = { ...playReplay(replay, mapById), engine: engineFingerprint(), problems: replayProblems(replay) };
process.stdout.write(`${JSON.stringify(report)}\n`);
