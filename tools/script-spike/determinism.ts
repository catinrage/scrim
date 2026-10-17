// Same script, same inputs → same bits: `bun tools/script-spike/determinism.ts [runtime ...]`.
// Runs the realistic load (64 soldiers × 4 hooks + onTick, 600 ticks) and the bfs in each runtime twice in this
// process, then once more in a fresh process, and prints the guest's digest for each. For QuickJS it also prints how
// many times the interrupt handler ran: if that count repeats, it can serve as a deterministic CPU budget.
// `--child` prints one JSON line (used by the parent; also what the compiled Windows build prints).

import { RUNTIMES } from "./runtimes.ts";
import { DEFAULT_OPTS, makeHost } from "./runner.ts";

const TICKS = 600;

async function once(name: string) {
  const r = await RUNTIMES[name]!(makeHost(777), DEFAULT_OPTS);
  r.slice(1e9);
  for (let t = 0; t < TICKS; t++) {
    for (let i = 0; i < 64; i++) for (let k = 0; k < 4; k++) r.hook(k, i, t * 0.37 + i / 3, k - 0.5);
    r.tick(t);
    if (t % 100 === 0) r.bfs();
  }
  const q = r as Partial<{ interrupts(): number }>;
  const out = { digest: r.digest(), interrupts: q.interrupts?.() ?? null };
  r.dispose();
  return out;
}

const argv = process.argv.slice(2);
const names = argv.filter(a => !a.startsWith("--"));
const list = names.length ? names : ["quickjs", "quickjs-ng", "vm-direct", "vm-timeout", "shadowrealm", "worker"];
if (argv.includes("--child")) {
  const res: Record<string, unknown> = {};
  for (const n of list) res[n] = await once(n);
  console.log(JSON.stringify({ platform: process.platform, bun: Bun.version, res }));
} else {
  const self = new URL(import.meta.url).pathname;
  const child = Bun.spawnSync(["bun", self, "--child", ...list]);
  const fresh = JSON.parse(child.stdout.toString().trim().split("\n").pop()!).res;
  for (const n of list) {
    const a = await once(n), b = await once(n), c = fresh[n];
    const same = a.digest === b.digest && b.digest === c.digest && a.interrupts === b.interrupts
      && b.interrupts === c.interrupts;
    console.log(`${n.padEnd(12)} digest ${a.digest} ${b.digest} fresh ${c.digest}  interrupts ${a.interrupts} ${b.interrupts} `
      + `fresh ${c.interrupts}  ${same ? "SAME" : "DIFFERENT"}`);
  }
}
process.exit(0);
