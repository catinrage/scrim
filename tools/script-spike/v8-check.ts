// The same load in V8 (the engine of the desktop app's page and of browsers, where single player runs its
// MatchServer): `bun build tools/script-spike/v8-check.ts --target=node --outdir <dir>` and run the result with Node.
// Prints the digests; they must equal what determinism.ts prints under Bun (JavaScriptCore).
import { quickjsFactory } from "./rt-quickjs.ts";
import { vmFactory } from "./rt-native.ts";
import { DEFAULT_OPTS, makeHost, type Factory } from "./runner.ts";

const res: Record<string, unknown> = {};
for (const [name, f] of [["quickjs", quickjsFactory("quickjs")], ["quickjs-ng", quickjsFactory("quickjs-ng")],
  ["vm-direct", vmFactory(false)]] as [string, Factory][]) {
  const r = await f(makeHost(777), DEFAULT_OPTS);
  r.slice(1e9);
  for (let t = 0; t < 600; t++) {
    for (let i = 0; i < 64; i++) for (let k = 0; k < 4; k++) r.hook(k, i, t * 0.37 + i / 3, k - 0.5);
    r.tick(t);
    if (t % 100 === 0) r.bfs();
  }
  res[name] = { digest: r.digest(), interrupts: (r as Partial<{ interrupts(): number }>).interrupts?.() ?? null };
  r.dispose();
}
console.log(JSON.stringify({ engine: typeof Bun === "undefined" ? `node ${process.version}` : `bun ${Bun.version}`, res }));
process.exit(0);
