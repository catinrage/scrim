/**
 * A server's replay plays the same everywhere (docs/plan D18, D23): a dedicated server's match, a player at its
 * controls over its link, recorded in Bun (JavaScriptCore) and written as a replay file — then checked by the tool
 * (`bun tools/replay.ts check`) and played under Node (V8), as the app's page plays it: every recorded hash, and
 * the end the server's match stood at.
 */
import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { decodeTape } from "../src/replay/tape";
import type { ReplayReport } from "./replay-runner";
import { play, serverDice, shortServer } from "./server-replay-fixtures";

const NODE = Bun.which("node");

describe("a server's replay, recorded in Bun", () => {
  test("its files — a match cut short by a restart, and the one it began at its own state — pass the replay tool's check, and play under Node (V8) to every recorded hash and the server's own end", async () => {
    // A match cut short by a restart, and the one it began (its tape from the state it began at: sim/replay.ts `start`).
    // (A server with dice of its own: each match's spread keyed with them, the key in its tape.)
    const server = shortServer(5, {}, { random: serverDice() });
    const ada = server.join("Ada");
    play(server, ada, 2);
    server.run("mp.restartgame 0");
    play(server, ada, 5.5);
    await server.dedicated.replays.settled();
    const files = [...server.disk.files].sort(([a], [b]) => (a < b ? -1 : 1));
    expect(files).toHaveLength(2);
    const dir = `${tmpdir()}/scrim-server-replay-${process.pid}`;
    try {
      for (const [name, bytes] of files) {
        const read = await decodeTape(bytes!);
        if (read.refused !== undefined) throw new Error(read.refused);
        const file = `${dir}/${name}`;
        await Bun.write(file, bytes!);
        // The tool, as an operator runs it on a file of its folder.
        const tool = Bun.spawn(["bun", `${import.meta.dir}/../tools/replay.ts`, "check", file], { stdout: "pipe", stderr: "pipe" });
        const [said, code] = await Promise.all([new Response(tool.stdout).text(), tool.exited]);
        expect({ code, said: said.includes("replayed to the recorded hashes") }).toEqual({ code: 0, said: true });
        expect(said).toContain("Team Deathmatch on Dust Yard");
        if (!NODE) {
          console.warn("SKIPPED: `node` is not on the PATH, so nothing checked that a server's replay plays the same in V8");
          return;
        }
        const built = await Bun.build({ entrypoints: [`${import.meta.dir}/replay-runner.ts`], target: "node", format: "esm", outdir: dir, naming: "replay-runner.mjs" });
        if (!built.success) throw new Error(`bundling the replay runner for Node failed:\n${built.logs.join("\n")}`);
        const proc = Bun.spawn([NODE, `${dir}/replay-runner.mjs`, file], { stdout: "pipe", stderr: "pipe" });
        const [out, err, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
        if (exit !== 0) throw new Error(`the replay runner failed under Node (exit ${exit}):\n${err.slice(-4000)}`);
        const report = JSON.parse(out) as ReplayReport;
        expect(report).toEqual({ ok: true, differsAt: -1, steps: read.replay.steps, final: read.replay.final, engine: read.header.engine, problems: [] });
      }
      expect((await decodeTape(files[1]![1])).replay?.start).toBeDefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
