/**
 * The cross-engine proof (decision D18): the sim gives the same bits in V8 as
 * in JavaScriptCore. Single player runs its server inside the client (V8:
 * Chrome, the desktop app), the tests and the dedicated server run in Bun
 * (JavaScriptCore), and replays and client prediction need them to agree.
 *
 * The golden runner (engine-runner.ts) is bundled for Node and run under
 * `node` and under Bun. Under V8 every script must write its recorded log
 * byte for byte; the state's hashes along each run (finer than the logs,
 * which round to 12 digits), smath's digests, the maps as built and a bot
 * fight on Dust Valley must be the same in both.
 *
 * Without `node` on the PATH the proof is skipped, and says so.
 */
import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { SMATH_DIGESTS } from "../smath-samples";
import type { EngineReport } from "./engine-runner";
import { SCRIPTS } from "./index";

const NODE = Bun.which("node");
/** Two engines run every script, side by side: about 4 s. */
const TIMEOUT_MS = 120_000;

/** Bundle the runner for Node, as `bun build --target=node` does. */
async function bundle(dir: string): Promise<string> {
  const built = await Bun.build({ entrypoints: [`${import.meta.dir}/engine-runner.ts`], target: "node", format: "esm", outdir: dir, naming: "golden-engine-runner.mjs" });
  if (!built.success) throw new Error(`bundling the golden runner for Node failed:\n${built.logs.join("\n")}`);
  return `${dir}/golden-engine-runner.mjs`;
}

async function runUnder(engine: string, file: string): Promise<EngineReport> {
  const proc = Bun.spawn([engine, file, `${import.meta.dir}/recorded`], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`the golden runner failed under ${engine} (exit ${code}):\n${err.slice(-4000)}`);
  return JSON.parse(out) as EngineReport;
}

describe("the sim is the same in every engine: the golden master under Node (V8)", () => {
  if (!NODE) {
    test.skip("SKIPPED: `node` is not on the PATH, so nothing checked that the sim gives V8 the bits it gives Bun (install Node 22 or later)", () => {});
    return;
  }

  test(
    "every golden script writes its recorded log byte for byte under V8; state hashes, smath, the maps and a Dust Valley fight are Bun's",
    async () => {
      const dir = `${tmpdir()}/scrim-golden-v8-${process.pid}`;
      try {
        const file = await bundle(dir);
        const [v8, jsc] = await Promise.all([runUnder(NODE, file), runUnder(process.execPath, file)]);

        expect(v8.scripts.map((s) => s.name)).toEqual(SCRIPTS.map((s) => s.name));
        const differing = v8.scripts.filter((s) => !s.same).map((s) => `${s.name}: line ${s.line}\n  - ${s.want}\n  + ${s.got}`);
        if (differing.length > 0) {
          throw new Error(
            `${differing.length} of ${v8.scripts.length} golden scripts differ under V8 (Node) from their recorded logs:\n${differing.join("\n")}\n` +
              "The sim must give the same bits in every engine (D18). Look for transcendental Math.* (use smath: tests/smath-lint.test.ts), " +
              "a sort whose comparator is not a total order, or NaN and -0 reaching the state.",
          );
        }
        // Bun itself reproduces them (golden.test.ts says where, when it does not).
        expect(jsc.scripts.filter((s) => !s.same).map((s) => s.name)).toEqual([]);
        // The state, bit for bit, along every run: the logs round to 12 digits and would hide a drift for a while.
        expect(v8.scripts.map((s) => `${s.name} ${s.stateHash}`)).toEqual(jsc.scripts.map((s) => `${s.name} ${s.stateHash}`));
        // smath itself: the recorded digests in both.
        expect(v8.smath).toEqual(SMATH_DIGESTS);
        expect(jsc.smath).toEqual(SMATH_DIGESTS);
        // What the golden scripts leave out (they play on frozen maps): every map as each engine builds it, and a bot
        // fight on Dust Valley.
        expect(Object.keys(v8.maps).length).toBeGreaterThanOrEqual(3);
        expect(v8.maps).toEqual(jsc.maps);
        expect(v8.valley).toBe(jsc.valley);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );
});
