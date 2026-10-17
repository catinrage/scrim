// The spike's benchmark: `bun tools/script-spike/bench.ts [runtime ...] [--runs=5] [--json]`.
// Every number is the median of the runs. Runtimes: see runtimes.ts (default: all).

import { RUNTIMES } from "./runtimes.ts";
import { DEFAULT_OPTS, makeHost, type Runner } from "./runner.ts";

const TICK_MS = 1000 / 64;
const TICKS = 64 * 60; // 60 s of match at 64 Hz
const SOLDIERS = 64, HOOKS = 4;

function rate(n: number, f: () => void): number {
  const t0 = performance.now();
  f();
  return n / ((performance.now() - t0) / 1000);
}

function micro(r: Runner) {
  const N = 100_000;
  r.slice(1e9);
  for (let i = 0; i < 2000; i++) r.call4(i, 1, 2, 3); // warm up
  const ev = { victim: 3, attacker: 7, amount: 27, armor: 1 };
  return {
    empty: rate(N, () => { for (let i = 0; i < N; i++) r.call0(); }),
    args4: rate(N, () => { for (let i = 0; i < N; i++) r.call4(i, 1, 2, 3); }),
    object: rate(N, () => { for (let i = 0; i < N; i++) { ev.amount = i; r.callObj(ev); } }),
    json: rate(N, () => { for (let i = 0; i < N; i++) { ev.amount = i; r.callJson(ev); } }),
    // onTick makes 64 × 2 + 1 host callbacks: the rate counts the callbacks.
    callback: rate((N / 50) * 129, () => { for (let i = 0; i < N / 50; i++) r.tick(i); }),
    bfsMs: (() => { r.bfs(); const t0 = performance.now(); for (let i = 0; i < 20; i++) r.bfs(); return (performance.now() - t0) / 20; })(),
  };
}

function load(r: Runner) {
  const per: number[] = [];
  let overruns = 0;
  const t0 = performance.now();
  for (let t = 0; t < TICKS; t++) {
    const s = performance.now();
    r.slice(TICK_MS / 2); // half a tick for all the scripts' work, as the host would give it
    try {
      for (let i = 0; i < SOLDIERS; i++) for (let k = 0; k < HOOKS; k++) r.hook(k, i, t * 0.25 + i, k + 1.5);
      r.tick(t);
    } catch { overruns++; }
    per.push(performance.now() - s);
  }
  const total = performance.now() - t0;
  per.sort((a, b) => a - b);
  return {
    totalMs: total, meanUs: (total / TICKS) * 1000, p99Us: per[Math.floor(TICKS * 0.99)]! * 1000,
    tickShare: total / TICKS / TICK_MS, overruns, digest: r.digest(),
  };
}

async function misbehave(name: string) {
  const out: Record<string, string> = {};
  for (const [fn, budget] of [["spin", 10], ["recurse", 200], ["hog", 300]] as const) {
    const r = await RUNTIMES[name]!(makeHost(), DEFAULT_OPTS);
    const rss0 = process.memoryUsage().rss;
    const q = r as Partial<{ heapMB(): number; interrupts(): number }>;
    const heap0 = q.heapMB?.() ?? 0, int0 = q.interrupts?.() ?? 0;
    const g = r.guarded(fn, budget);
    const grow = q.heapMB ? q.heapMB() - heap0 : (process.memoryUsage().rss - rss0) / 2 ** 20;
    const ints = q.interrupts ? ` ${q.interrupts() - int0} interrupts` : "";
    let after = "ok";
    try { if ("restart" in r) await (r as any).restart(); r.slice(100); r.call4(1, 2, 3, 4); } catch { after = "dead"; }
    out[fn] = `${g.stopped ? "stopped" : "NOT stopped"} ${Number.isNaN(g.ms) ? "" : g.ms.toFixed(1) + "ms"}`
      + `${fn === "hog" ? ` +${grow.toFixed(0)}MB` : ""}${fn === "spin" ? ints : ""} [${g.error}] next call: ${after}`;
    r.dispose();
  }
  return out;
}

async function startup(name: string) {
  const t0 = performance.now();
  const r = await RUNTIMES[name]!(makeHost(), DEFAULT_OPTS);
  r.slice(100); r.call0();
  const cold = performance.now() - t0;
  const t1 = performance.now();
  const r2 = await RUNTIMES[name]!(makeHost(), DEFAULT_OPTS);
  r2.slice(100); r2.call0();
  const warm = performance.now() - t1;
  const env = r.probeEnv();
  r.dispose(); r2.dispose();
  return { coldMs: cold, warmMs: warm, env };
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };

async function main() {
  const argv = process.argv.slice(2);
  const runs = Number(argv.find(a => a.startsWith("--runs="))?.slice(7) ?? 5);
  const names = argv.filter(a => !a.startsWith("--"));
  const json = argv.includes("--json");
  const results: Record<string, unknown> = {};
  for (const name of names.length ? names : Object.keys(RUNTIMES)) {
    const st = await startup(name); // first: the cold number is the process's first load of this runtime
    const micros: ReturnType<typeof micro>[] = [], loads: ReturnType<typeof load>[] = [];
    for (let i = 0; i < runs; i++) {
      const r = await RUNTIMES[name]!(makeHost(), DEFAULT_OPTS);
      micros.push(micro(r));
      r.dispose();
      const r2 = await RUNTIMES[name]!(makeHost(), DEFAULT_OPTS);
      loads.push(load(r2));
      r2.dispose();
    }
    const m = (k: keyof ReturnType<typeof micro>) => +median(micros.map(x => x[k])).toPrecision(4);
    const l = (k: keyof ReturnType<typeof load>) => median(loads.map(x => x[k]));
    const digests = [...new Set(loads.map(x => x.digest))];
    results[name] = {
      callsPerSec: { empty: m("empty"), args4: m("args4"), object: m("object"), json: m("json"), callback: m("callback") },
      bfsMs: m("bfsMs"),
      load: { overruns: loads.map(x => x.overruns).join("/"), meanUs: +l("meanUs").toFixed(1), p99Us: +l("p99Us").toFixed(1), tickShare: +(l("tickShare") * 100).toFixed(2) + "%",
        totalMs: Math.round(l("totalMs")) },
      digest: digests.length === 1 ? digests[0] : `MISMATCH ${digests.join(",")}`,
      startup: { coldMs: +st.coldMs.toFixed(1), warmMs: +st.warmMs.toFixed(2) }, env: st.env,
      misbehave: await misbehave(name),
    };
    if (!json) console.log(name, JSON.stringify(results[name], null, 1));
  }
  if (json) console.log(JSON.stringify({ load: (await import("node:os")).loadavg(), runs, results }));
}

await main();
process.exit(0);
