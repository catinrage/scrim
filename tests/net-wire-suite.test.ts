/**
 * The loopback's suite "as on a wire" (docs/plan M8.2): the tests that play a match through a server and a loopback
 * link, run again with every message of every link packed to the wire's bytes and unpacked (net/wire/;
 * tests/as-on-a-wire.ts makes that the loopback's way for the run). What holds when objects are handed over holds
 * when bytes are: the hello, commands by their stamp, actions and their answers, the clock, the filter's seam, the
 * replica's state and events tick by tick, the game itself through its server.
 *
 * The longest two — every golden script through the server, and the game's frames against the local driver's in
 * every mode — are left to `bun run test:wire`, which runs them all.
 */
import { expect, test } from "bun:test";

/** The loopback's tests (those `bun run test:wire` adds: tests/server-golden.test.ts, tests/loopback-game.test.ts). */
export const WIRE_SUITE = [
  "net-loopback",
  "net-conditions",
  "server-match",
  "server-commands",
  "server-interest",
  "replica-driver",
  "replay-driver",
  "boundary-driver",
  "boundary-debug-ops",
  "debug-channel",
  "interest-wired",
] as const;

test("the loopback's suite passes with every message through the wire", () => {
  const root = `${import.meta.dir}/..`;
  const run = Bun.spawnSync([process.execPath, "test", "--preload", "./tests/as-on-a-wire.ts", "--timeout", "60000", ...WIRE_SUITE.map((name) => `tests/${name}.test.ts`)], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const said = `${run.stdout.toString()}${run.stderr.toString()}`;
  if (run.exitCode !== 0) throw new Error(`as on a wire, the loopback's suite fails:\n${said.slice(-6000)}`);
  // It ran them: every file, and not a test of them failed.
  expect(said).toContain(" 0 fail");
  expect(said).toContain(`across ${WIRE_SUITE.length} files`);
}, 240_000);
