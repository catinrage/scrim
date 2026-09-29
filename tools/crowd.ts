/**
 * Crowd check (solid soldiers): 5 v 5 bots on Dust Valley and Dust Yard for a
 * few minutes of sim time, over a few seeds, and how long anyone is stuck — a
 * bot finding its way (patrolling, or going to look somewhere) that has not
 * got 0.3 m further in the last second (tests/crowd-fixtures.ts) — and how
 * long bots finding their way spend touching another soldier.
 *
 *   bun tools/crowd.ts [minutes=3] [seeds=3] [first seed]
 */
import { BODY_NEAR, crowdRun, type CrowdResult } from "../tests/crowd-fixtures";

const minutes = Number(process.argv[2] ?? 3);
const seeds = Number(process.argv[3] ?? 3);
const first = process.argv[4] === undefined ? 0x5011d : Number(process.argv[4]);

for (const map of ["dust-valley", "dust-yard"] as const) {
  for (const solid of [true, false]) {
    const t0 = performance.now();
    const runs: CrowdResult[] = [];
    for (let k = 0; k < seeds; k++) runs.push(crowdRun(map, { minutes, seed: first + k, solid }));
    const sum = (f: (r: CrowdResult) => number): number => runs.reduce((a, r) => a + f(r), 0);
    const worst = runs.reduce((a, r) => (r.longest > a.longest ? r : a));
    const navigating = sum((r) => r.navigating);
    const byBody = runs.flatMap((r) => r.stretches.filter((e) => e.nearest < BODY_NEAR));
    const bodyLongest = Math.max(0, ...byBody.map((e) => e.seconds));
    console.log(
      `${map.padEnd(11)} solid ${solid ? "on " : "off"}: ${seeds} × ${minutes} min 5v5 — stuck ${sum((r) => r.totalStuck).toFixed(1)} bot-s of ${navigating.toFixed(0)} finding their way ` +
        `(${((100 * sum((r) => r.totalStuck)) / navigating).toFixed(2)} %, ${sum((r) => r.episodes)} times), longest ${worst.longest.toFixed(2)} s, ` +
        `held up by a soldier ${byBody.length} times, ${byBody.reduce((a, e) => a + e.seconds, 0).toFixed(1)} bot-s, longest ${bodyLongest.toFixed(2)} s; ` +
        `touching ${sum((r) => r.contact).toFixed(1)} bot-s (${((100 * sum((r) => r.contact)) / navigating).toFixed(2)} %), closest ${Math.min(...runs.map((r) => r.closest)).toFixed(3)} m ` +
        `[${((performance.now() - t0) / 1000).toFixed(0)} s]`,
    );
  }
}
