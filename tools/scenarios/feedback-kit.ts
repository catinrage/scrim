/**
 * Helpers for the feedback round's scenarios (tools/scenarios/feedback.ts):
 * a smoke cloud dropped into the sim, a one-line report of the clouds and
 * their holes, and the GPU eye row checked against the sim's line of sight
 * round the eye (smoke holes included).
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";
import { js } from "./effects-kit";

/** A full smoke cloud (radius 3.5 m, 5 s into its life) at (x, y), straight into the sim; its id. */
export async function smokeAt(page: Page, x: number, y: number, age = 5): Promise<number> {
  return (await run(
    page,
    `(() => { const st = __echo.game.sim.state; const id = st.nextId++;
      st.smokes.push({ id, x: ${x}, y: ${y}, age: ${age}, duration: 18, radius: 3.5, carves: [] }); return id; })()`,
  )) as number;
}

/** Print the clouds' holes (open radius, fill) and what the local eye sees. */
export async function report(page: Page, label: string): Promise<void> {
  const r = (await run(
    page,
    `JSON.stringify(__echo.game.visibility.smokes.map((d) => ({ at: [+d.x.toFixed(1), +d.y.toFixed(1)], holes: (d.carves || []).map((k) => +k.radius.toFixed(2) + "@" + k.fill.toFixed(2)) })))`,
  )) as string;
  console.log(`[fb] ${label}: ${r}`);
}

/**
 * The GPU's eye row (read back) against Visibility.canSee (the sim's line of
 * sight) at seeded random floor points round the eye and in a box (x0, y0,
 * x1, y1), where smoke and its holes are: fails when more than 2 % differ.
 */
export async function gpuSightCheck(page: Page, label: string, box: [number, number, number, number] = [25, 9, 40, 18]): Promise<void> {
  const r = JSON.parse(
    (await run(
      page,
      `(() => {
        const g = __echo.game; g.render();
        const rows = g.renderer.occlusion.readRows();
        const v = g.visibility; const N = 512; const [x0, y0, x1, y1] = ${js(box)};
        const sample = (a) => { const f = (a / (2 * Math.PI) + 0.5) * N - 0.5; const f0 = Math.floor(f); const t = f - f0; const i = ((f0 % N) + N) % N; const j = (i + 1) % N; return rows[i * 4] * (1 - t) + rows[j * 4] * t; };
        let seed = 4242; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
        let n = 0, bad = 0, seen = 0;
        for (let k = 0; k < 6000; k++) {
          const round = k % 2 === 0;
          const x = round ? v.eyeX + (rnd() * 2 - 1) * 14 : x0 + rnd() * (x1 - x0);
          const y = round ? v.eyeY + (rnd() * 2 - 1) * 8 : y0 + rnd() * (y1 - y0);
          if (g.sim.map.isSolid(Math.floor(x), Math.floor(y))) continue;
          const d = Math.hypot(x - v.eyeX, y - v.eyeY);
          if (d < 0.5) continue;
          const reach = sample(Math.atan2(y - v.eyeY, x - v.eyeX));
          if (Math.abs(d - reach) < 0.1) continue;
          const gpu = d <= reach;
          const sim = v.canSee(x, y);
          n++; if (gpu !== sim) bad++; if (sim && !round) seen++;
        }
        return JSON.stringify({ n, bad, seen });
      })()`,
    )) as string,
  ) as { n: number; bad: number; seen: number };
  console.log(`[fb] ${label}: GPU eye row vs the sim's line of sight: ${r.bad}/${r.n} points differ (${r.seen} seen in the box)`);
  if (r.n < 2000 || r.bad > r.n * 0.02) fail(`${label}: the fog of war and the sim's line of sight disagree on ${r.bad} of ${r.n} points`);
}

/** Where soldier `id`'s drawn body (its pelvis, world) and the nearest loose weapon to it lie. */
export async function bodyAndDrop(page: Page, id: number): Promise<{ body: { x: number; y: number } | null; drop: { x: number; y: number } | null }> {
  return JSON.parse(
    (await run(
      page,
      `(() => { const b = __echo.ext.soldier.shown(${id}); const S = 1.18;
        const body = b ? { x: +(b.pelvis.x * S).toFixed(2), y: +(b.pelvis.y * S).toFixed(2) } : null;
        const drops = __echo.game.sim.state.drops.filter((d) => !d.fromRack);
        let drop = null, best = Infinity;
        for (const d of drops) { const k = body ? Math.hypot(d.x - body.x, d.y - body.y) : 0; if (k < best) { best = k; drop = { x: +d.x.toFixed(2), y: +d.y.toFixed(2) }; } }
        return JSON.stringify({ body, drop }); })()`,
    )) as string,
  ) as { body: { x: number; y: number } | null; drop: { x: number; y: number } | null };
}
