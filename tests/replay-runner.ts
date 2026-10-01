/**
 * A replay played in any engine (docs/plan M3.10, D18; not a test file
 * itself): tests/sim-replay.test.ts bundles this for Node (`bun build
 * --target=node`) and runs it under V8 on a file recorded in Bun.
 *
 *   node replay-runner.mjs <a replay file>
 *
 * Nothing here is Bun's: `node:fs` and the sim.
 */
import { readFileSync } from "node:fs";
import { mapById } from "../src/maps";
import { engineFingerprint, parseReplay, playReplay, replayProblems, type ReplayResult } from "../src/sim/replay";

export interface ReplayReport extends ReplayResult {
  /** This engine's fingerprint of the sim (the recording engine's is in the file). */
  readonly engine: string;
  readonly problems: readonly string[];
}

const file = process.argv[2];
if (!file) throw new Error("usage: replay-runner <a replay file>");
const replay = parseReplay(readFileSync(file, "utf8"));
const report: ReplayReport = { ...playReplay(replay, mapById), engine: engineFingerprint(), problems: replayProblems(replay) };
process.stdout.write(`${JSON.stringify(report)}\n`);
