/**
 * The golden master in any engine (decision D18): every script run again and
 * compared with its recorded log byte for byte, the state's hash folded along
 * the way; smath's digests; the maps as built (the golden scripts play on
 * frozen copies) and a bot fight on Dust Valley. tests/golden/v8.test.ts
 * bundles this for Node (`bun build --target=node`) and runs it under V8 and
 * under Bun: the two must print the same.
 *
 *   node golden-engine-runner.mjs <the folder of recorded logs>
 *
 * Nothing here is Bun's: `node:fs` and the sim.
 */
import { readFileSync } from "node:fs";
import { MAPS } from "../../src/maps";
import { DUST_VALLEY } from "../../src/maps/dust-valley";
import { hashValue } from "../../src/sim/hash";
import { parseMap } from "../../src/sim/map-parser";
import { Sim } from "../../src/sim/sim";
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
  /** Each map's definition as built here, hashed: the server and every client must build the same map. */
  readonly maps: Record<string, string>;
  /** VALLEY_TICKS of a bot fight on Dust Valley as built here: the state's hashes, folded. */
  readonly valley: string;
  readonly scripts: readonly ScriptResult[];
}

const VALLEY_TICKS = 960;
const VALLEY_BOTS_A_SIDE = 6;

const hex = (h: number): string => (h >>> 0).toString(16).padStart(8, "0");

/** FNV-1a over 32-bit values. */
class Fold {
  private h = 0x811c9dc5;
  add(v: number): void {
    for (let b = 0; b < 32; b += 8) this.h = Math.imul(this.h ^ ((v >>> b) & 0xff), 0x01000193);
  }
  get hex(): string {
    return hex(this.h);
  }
}

/** A fight on the map the game ships, built in this engine: its builder, the parser, the bots on real ground, vehicles. */
function valleyFight(): string {
  const sim = new Sim(parseMap(DUST_VALLEY), { seed: 0xd18 });
  for (let i = 0; i < VALLEY_BOTS_A_SIDE; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true, primary: i % 2 === 0 ? "carbine" : "scattergun" });
    sim.addSoldier({ name: `task${i}`, team: 1, isBot: true, primary: i % 2 === 0 ? "longshot" : "carbine" });
  }
  const fold = new Fold();
  const none = new Map<number, never>();
  for (let t = 1; t <= VALLEY_TICKS; t++) {
    sim.step(none);
    if (t % HASH_EVERY === 0) fold.add(sim.stateHash());
  }
  return fold.hex;
}

function run(dir: string): EngineReport {
  const scripts: ScriptResult[] = [];
  for (const script of SCRIPTS) {
    const fold = new Fold();
    const log = record(script, (sim, t) => {
      if (t % HASH_EVERY === 0 || t === script.ticks) fold.add(sim.stateHash());
    });
    const stateHash = fold.hex;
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
  const maps: Record<string, string> = {};
  for (const def of MAPS) maps[def.id] = hex(hashValue(def));
  return { smath: smathDigests(), maps, valley: valleyFight(), scripts };
}

const dir = process.argv[2];
if (!dir) throw new Error("usage: golden-engine-runner <the folder of recorded logs>");
process.stdout.write(`${JSON.stringify(run(dir))}\n`);
