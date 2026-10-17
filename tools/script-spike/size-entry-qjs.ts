// What size.ts compiles: QuickJS (both flavours) and the native vm, the determinism load, one line of JSON. Run as a
// compiled binary it shows the wasm is embedded (it runs from any directory) and gives the digest on that platform.
import { quickjsFactory } from "./rt-quickjs.ts";
import { vmFactory } from "./rt-native.ts";
import { DEFAULT_OPTS, makeHost, type Factory } from "./runner.ts";

const res: Record<string, unknown> = {};
for (const [name, f] of [["quickjs", quickjsFactory("quickjs")], ["quickjs-ng", quickjsFactory("quickjs-ng")],
  ["vm-timeout", vmFactory(true)]] as [string, Factory][]) {
  const t0 = performance.now();
  const r = await f(makeHost(777), DEFAULT_OPTS);
  const startMs = performance.now() - t0;
  r.slice(1e9);
  for (let t = 0; t < 600; t++) {
    for (let i = 0; i < 64; i++) for (let k = 0; k < 4; k++) r.hook(k, i, t * 0.37 + i / 3, k - 0.5);
    r.tick(t);
    if (t % 100 === 0) r.bfs();
  }
  const interrupts = (r as Partial<{ interrupts(): number }>).interrupts?.() ?? null; // before the spin (wall-clock)
  const spin = r.guarded("spin", 10);
  res[name] = { digest: r.digest(), interrupts,
    startMs: +startMs.toFixed(1), spin: spin.stopped };
  r.dispose();
}
console.log(JSON.stringify({ platform: process.platform, arch: process.arch, res }));
process.exit(0);
