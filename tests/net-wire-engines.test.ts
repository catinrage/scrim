/**
 * The wire and the steps are the same in every engine (docs/plan M8a; decision D18 says it of the sim): a server in
 * Bun (JavaScriptCore) and a client in the desktop app (V8) — or the other way round — pack the same bytes for the
 * same match and step a copy to the same bits. tests/wire-engine-runner.ts plays a match of every mode behind a
 * server at precision, every message through the wire and every copy through the patches and its own steps; bundled
 * for Node, it runs under V8 and under Bun, and the two must report the same: the dictionary's hash, every byte sent
 * each way, every copy at the end — which is, in each engine, what the server holds that its client has. And V8 is
 * asked whether the records its clients keep are ordinary objects (net/fast.ts).
 *
 * Without `node` on the PATH the proof is skipped, and says so.
 */
import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { WireReport } from "./wire-engine-runner";
import { MATCHES } from "./wire-matches";

const NODE = Bun.which("node");

async function runUnder(engine: string, file: string, ...flags: string[]): Promise<WireReport> {
  const proc = Bun.spawn([engine, ...flags, file], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`the wire's runner failed under ${engine} (exit ${code}):\n${err.slice(-4000)}`);
  return JSON.parse(out) as WireReport;
}

describe("the wire and the steps are the same in every engine: bot matches under Node (V8) and under Bun", () => {
  if (!NODE) {
    test.skip("SKIPPED: `node` is not on the PATH, so nothing checked that the wire gives V8 the bytes it gives Bun (install Node 22 or later)", () => {});
    return;
  }

  test(
    "every byte down and up each link, and every client's copy at the end, are the same under V8 as under Bun — and each copy is what its server holds that it has",
    async () => {
      const dir = `${tmpdir()}/scrim-wire-engines-${process.pid}`;
      try {
        const built = await Bun.build({ entrypoints: [`${import.meta.dir}/wire-engine-runner.ts`], target: "node", format: "esm", outdir: dir, naming: "wire-engine-runner.mjs" });
        if (!built.success) throw new Error(`bundling the wire's runner for Node failed:\n${built.logs.join("\n")}`);
        const file = `${dir}/wire-engine-runner.mjs`;
        // (V8 is asked about its objects too: its natives' syntax lets the runner.)
        const [v8, jsc] = await Promise.all([runUnder(NODE, file, "--allow-natives-syntax"), runUnder(process.execPath, file)]);
        expect(jsc.matches.map((m) => m.name)).toEqual(MATCHES.map((m) => m.name));
        for (const engine of [jsc, v8]) {
          for (const match of engine.matches) {
            // (It sent something to everyone, and every copy kept up.)
            expect(match.clients.length).toBeGreaterThan(1);
            for (const c of match.clients) expect({ match: match.name, soldier: c.soldier, sent: c.bytes > 1000, copy: c.copy }).toEqual({ match: match.name, soldier: c.soldier, sent: true, copy: c.held });
          }
        }
        // The records a client keeps are ordinary objects in V8, not dictionaries (net/fast.ts) — a soldier has
        // seventy-six fields, and everything drawn of it reads them. (Bun's engine does not say; it has no such bound.)
        for (const match of v8.matches) expect({ match: match.name, slow: [match.slow, ...match.clients.map((c) => c.slow)] }).toEqual({ match: match.name, slow: [0, ...match.clients.map(() => 0)] });
        const bytes = (r: WireReport): unknown => r.matches.map((m) => ({ ...m, slow: null, clients: m.clients.map((c) => ({ ...c, slow: null })) }));
        expect({ dictionary: v8.dictionary, matches: bytes(v8) }).toEqual({ dictionary: jsc.dictionary, matches: bytes(jsc) });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    180_000,
  );
});
