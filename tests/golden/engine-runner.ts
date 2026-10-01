/**
 * The golden master in any engine (decision D18): every script run again and
 * compared with its recorded log byte for byte, the state's hash folded along
 * the way, and smath's digests. tests/golden/v8.test.ts bundles this for Node
 * (`bun build --target=node`) and runs it under V8 and under Bun: the two
 * must print the same.
 *
 *   node golden-engine-runner.mjs <the folder of recorded logs>
 *
 * Nothing here is Bun's: `node:fs` and the sim.
 */
import { readFileSync } from "node:fs";
import { smathDigests } from "../smath-samples";
import { SCRIPTS } from "./index";
import { record } from "./recorder";

/** The state is hashed after the setup, every this many ticks (1 s), and after the last: 0.5 ms a hash. */
const HASH_EVERY = 64;

export interface ScriptResult {
  readonly name: string;
  /** The log written now is the recorded one, byte for byte. */
  readonly same: boolean;
  /** The first line that differs (1-based), as recorded and as written now. */
  readonly line?: number;
  readonly want?: string;
  readonly got?: string;
  /** The state's hashes along the run, folded (FNV-1a), as 8 hex digits. */
  readonly stateHash: string;
}

export interface EngineReport {
  readonly smath: Record<string, string>;
  readonly scripts: readonly ScriptResult[];
}

function run(dir: string): EngineReport {
  const scripts: ScriptResult[] = [];
  for (const script of SCRIPTS) {
    let fold = 0x811c9dc5;
    const log = record(script, (sim, t) => {
      if (t % HASH_EVERY !== 0 && t !== script.ticks) return;
      const h = sim.stateHash();
      for (let b = 0; b < 32; b += 8) fold = Math.imul(fold ^ ((h >>> b) & 0xff), 0x01000193);
    });
    const stateHash = (fold >>> 0).toString(16).padStart(8, "0");
    const recorded = readFileSync(`${dir}/${script.name}.log`, "utf8");
    if (log === recorded) {
      scripts.push({ name: script.name, same: true, stateHash });
      continue;
    }
    const want = recorded.split("\n");
    const got = log.split("\n");
    let i = 0;
    while (i < want.length && i < got.length && want[i] === got[i]) i++;
    scripts.push({ name: script.name, same: false, line: i + 1, want: want[i] ?? "(end of the log)", got: got[i] ?? "(end of the log)", stateHash });
  }
  return { smath: smathDigests(), scripts };
}

const dir = process.argv[2];
if (!dir) throw new Error("usage: golden-engine-runner <the folder of recorded logs>");
process.stdout.write(`${JSON.stringify(run(dir))}\n`);
