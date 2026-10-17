/**
 * The same scripted match in another engine (M10 SC3): a match of the sim with a script hosted, stepped and hashed —
 * what tests/script-v8.test.ts runs in Bun (JavaScriptCore) and, bundled for Node, in V8 (the engine of the desktop
 * app's page and of browsers, where single player runs its server): the two must agree to the bit — the sim's hash,
 * the script's own state, the interrupts its engine counted.
 *
 *   bun build tools/script-v8.ts --target=node --format=esm --outdir <dir>; cd <dir>; node script-v8.js <script.js> [ticks]
 */
import { mapById } from "../src/maps";
import { ScriptHost } from "../src/script/host/host";
import { createMatch } from "../src/sim/recipe";

/** A deathmatch of eight bots with `code` hosted as "probe", stepped `ticks` times: what it came to. */
export async function scriptedRun(code: string, ticks: number): Promise<{ readonly hash: number; readonly data: unknown; readonly soldiers: unknown; readonly errors: number }> {
  const { sim } = createMatch({ mode: "dm", map: mapById("dust-yard"), bots: [8], seed: 0x8a8 });
  const host = new ScriptHost([{ id: "probe", file: "probe.js", code }]);
  host.attachSet(sim, await host.prepare(), true);
  const none = new Map();
  for (let i = 0; i < ticks; i++) sim.step(none);
  const bag = sim.state.scripts!.bags.probe!;
  host.close();
  return { hash: sim.stateHash(), data: bag.data, soldiers: bag.soldiers, errors: bag.host?.errors ?? 0 };
}

// Run from the command line (Node's or Bun's): the script's file, the ticks.
const args = (globalThis as { process?: { argv: string[] } }).process?.argv ?? [];
if (args[2] && /script-v8\.[jt]s$/.test(args[1] ?? "")) {
  const fs = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(p: string, e: string): string } } }).process.getBuiltinModule("fs");
  const out = await scriptedRun(fs.readFileSync(args[2], "utf8"), Number(args[3] ?? 640));
  (globalThis as unknown as { console: { log(s: string): void } }).console.log(JSON.stringify(out));
}
