/**
 * Helpers for the feedback round's scenarios (tools/scenarios/feedback.ts):
 * a smoke cloud dropped into the sim, a one-line report of the clouds and
 * their holes, and the GPU eye row checked against the sim's line of sight
 * round the eye (smoke holes included).
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";
import { FIRE, grenadeInHand, hold, js, stepUntil } from "./effects-kit";
import { frameAt } from "./signature-kit";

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
        const v = g.visibility; const w = __echo.ext.world; const [x0, y0, x1, y1] = ${js(box)};
        let seed = 4242; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
        let n = 0, bad = 0, seen = 0;
        for (let k = 0; k < 6000; k++) {
          const round = k % 2 === 0;
          const x = round ? v.eyeX + (rnd() * 2 - 1) * 14 : x0 + rnd() * (x1 - x0);
          const y = round ? v.eyeY + (rnd() * 2 - 1) * 8 : y0 + rnd() * (y1 - y0);
          if (g.sim.map.isSolid(Math.floor(x), Math.floor(y))) continue;
          const d = Math.hypot(x - v.eyeX, y - v.eyeY);
          if (d < 0.5) continue;
          const gpu = w.eyeSees(rows, x, y);
          const sim = v.canSee(x, y);
          // Right on an edge the texels' angle and slack decide: skip points whose neighbours 0.1 m away disagree.
          if (w.eyeSees(rows, x + 0.1, y) !== gpu || w.eyeSees(rows, x - 0.1, y) !== gpu || w.eyeSees(rows, x, y + 0.1) !== gpu || w.eyeSees(rows, x, y - 0.1) !== gpu) continue;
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
        const drops = __echo.game.sim.state.entities.filter((d) => d.kind === "pickup" && d.rack < 0);
        let drop = null, best = Infinity;
        for (const d of drops) { const k = body ? Math.hypot(d.x - body.x, d.y - body.y) : 0; if (k < best) { best = k; drop = { x: +d.x.toFixed(2), y: +d.y.toFixed(2) }; } }
        return JSON.stringify({ body, drop }); })()`,
    )) as string,
  ) as { body: { x: number; y: number } | null; drop: { x: number; y: number } | null };
}

/**
 * One throw at `aim` (world): the arc while the pin is out, then the grenade
 * where it stops (or the tick before it goes off) against the cursor. `view`
 * pins the camera (x, y, view height). Logs how far from the cursor it ended.
 */
export async function throwAt(
  page: Page,
  snap: (n: string) => Promise<void>,
  label: string,
  aim: { x: number; y: number },
  kind: "he" | "flash" | "smoke",
  view: [number, number, number],
  banked = false,
): Promise<void> {
  await grenadeInHand(page, kind);
  await run(page, `__echo.setAim(${aim.x}, ${aim.y})`);
  await hold(page, 0.3, { buttons: FIRE });
  const arc = JSON.parse((await run(page, `JSON.stringify(__echo.ext.effects.arc(${aim.x}, ${aim.y}))`)) as string) as { end: { x: number; y: number }; bounces: number; rested: boolean };
  await frameAt(page, snap, `${label}-arc`, view);
  await hold(page, 0.05);
  // Until it rests or is about to go off.
  await stepUntil(page, `(() => { const g = __echo.game.sim.state.entities.findLast((e) => e.kind === "projectile"); return !g || g.fuse < 0.04 || (g.resting && Math.hypot(g.vx, g.vy) < 1e-3); })()`, 3);
  const g = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.entities.findLast((e) => e.kind === "projectile") || null)`)) as string) as { x: number; y: number; resting: boolean } | null;
  await frameAt(page, snap, `${label}-landed`, view);
  const off = g ? Math.hypot(g.x - aim.x, g.y - aim.y) : NaN;
  const drawn = g ? Math.hypot(g.x - arc.end.x, g.y - arc.end.y) : NaN;
  console.log(`[fb] throw ${label}: ended ${g ? `(${g.x.toFixed(2)}, ${g.y.toFixed(2)})${g.resting ? " at rest" : " rolling"}` : "gone"}, ${off.toFixed(2)} m from the cursor, ${drawn.toFixed(2)} m from the drawn end (${arc.bounces} bounces)`);
  if (!(drawn < 0.3)) fail(`${label}: the grenade did not end where the arc said`);
  if (!banked && !(off < 0.5)) fail(`${label}: the grenade ended ${off.toFixed(2)} m from the cursor`);
  if (banked && arc.bounces < 1) fail(`${label}: the arc shows no bounce off the wall`);
  // Let it go off and the next grenade come to hand.
  await hold(page, 1.6);
}

/** Log the bots' state: mode, how blind, their aim error and whether they fire. */
export async function botState(page: Page, ids: readonly number[], label: string): Promise<void> {
  const r = (await run(
    page,
    `JSON.stringify(${js(ids)}.map((id) => { const s = __echo.game.sim.soldier(id); return s ? { n: s.name, mode: s.bot.mode, blind: +(s.status.find((i) => i.id === "blinded")?.amount ?? 0).toFixed(2), target: s.bot.targetId, spray: +s.bot.sprayTimer.toFixed(2), x: +s.x.toFixed(1), y: +s.y.toFixed(1), aim: +s.aim.toFixed(2), shots: s.shotCount } : null; }))`,
  )) as string;
  console.log(`[fb] ${label}: ${r}`);
}

/** Count every soldier's shots from now on into window.__shots (by soldier id). */
export async function countShots(page: Page): Promise<void> {
  await run(
    page,
    `(() => { window.__shots = {}; if (window.__shotsOff) window.__shotsOff();
      window.__shotsOff = __echo.game.sim.events.on("shot", (e) => { window.__shots[e.soldierId] = (window.__shots[e.soldierId] || 0) + 1; }); })()`,
  );
}
