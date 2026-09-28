/**
 * Helpers for the feedback round's live check (tools/scenarios/feedback-live.ts):
 * a page-side monitor of the sim's events (enemy shots judged against the
 * player's screen, throws and where they ended, blindness, carving, pushes),
 * the real mouse moved onto a world point, and a grenade thrown with it.
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";

export interface Point {
  x: number;
  y: number;
}

/**
 * window.__fbl: event counts; every enemy shot at the player, judged against
 * the player's screen now (`offScreen`) and the screen the player would have
 * looking its way (`offLooked`: the camera leaned toward it, as a bot's view
 * leans toward what it aims at); blindness and carves; the player's throws
 * with the floor point under the cursor at the throw and where they ended.
 */
export const LIVE_MONITOR = `(() => {
  const g = __echo.game;
  const fbl = window.__fbl = { events: {}, enemyShots: 0, atMe: 0, offScreen: [], offLooked: [], blinds: [], carves: [], throws: [] };
  const on = (t, f) => g.sim.events.on(t, f);
  for (const t of ["push", "smokeCarve", "explode", "flash", "smoke", "death", "blind", "hit"]) on(t, () => { fbl.events[t] = (fbl.events[t] || 0) + 1; });
  on("blind", (e) => fbl.blinds.push({ id: e.soldierId, amount: e.amount }));
  on("smokeCarve", (e) => fbl.carves.push(e.source));
  on("shot", (e) => {
    const s = g.sim.soldier(e.soldierId); const me = g.sim.soldier(g.localId);
    if (!s || !me || !s.isBot || s.team === me.team) return;
    fbl.enemyShots++;
    if (s.bot.targetId !== me.id) return;
    fbl.atMe++;
    const a = g.aspect(); const v = g.camera.view(); const hw = v.viewHeight * a / 2 + 0.5, hh = v.viewHeight / 2 + 0.5;
    const p = g.camera.worldToScreen(s.x, s.y, a, 0);
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) {
      // How far from where the player looks (deg): off the screen as it is because the player looks away?
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(s.y - me.y, s.x - me.x) - me.aim), Math.cos(Math.atan2(s.y - me.y, s.x - me.x) - me.aim)));
      fbl.offScreen.push({ n: s.name, d: +Math.hypot(s.x - me.x, s.y - me.y).toFixed(1), fromAim: Math.round(off * 180 / Math.PI) });
    }
    const d = Math.hypot(s.x - me.x, s.y - me.y) || 1; const lean = Math.min(g.camera.lookAhead * d, g.camera.lookAheadMax);
    const cx = me.x + (s.x - me.x) / d * lean, cy = me.y + (s.y - me.y) / d * lean;
    if (Math.abs(s.x - cx) > hw || Math.abs(s.y - cy) > hh) fbl.offLooked.push({ n: s.name, mode: s.bot.mode, dx: +(s.x - me.x).toFixed(1), dy: +(s.y - me.y).toFixed(1) });
  });
  const cursor = () => g.camera.screenToWorld(g.input.mouseX / g.input.viewWidth, g.input.mouseY / g.input.viewHeight, g.aspect(), 0);
  on("throw", (e) => { if (e.soldierId === g.localId) fbl.throws.push({ id: e.grenadeId, kind: e.kind, cursor: cursor(), end: null }); });
  const ended = (how) => (e) => { const t = fbl.throws.find((q) => q.id === e.grenadeId); if (t && !t.end) t.end = { x: e.x, y: e.y, how }; };
  on("rest", ended("rest"));
  for (const t of ["explode", "flash", "smoke"]) on(t, ended(t));
  return true;
})()`;

/** Live mode: wait until page JS `cond` holds (real time); false on timeout. */
export const until = (page: Page, cond: string, timeout = 5000): Promise<boolean> =>
  page
    .waitForFunction(cond, null, { timeout, polling: 30 })
    .then(() => true)
    .catch(() => false);

/** Move the real mouse onto world point (x, y) at height z, again as the camera leans toward it, until it settles. */
export async function mouseAt(page: Page, x: number, y: number, z = 0, settle = true): Promise<void> {
  for (let i = 0; i < (settle ? 6 : 1); i++) {
    const [px, py] = JSON.parse(
      (await run(
        page,
        `(() => { const g = __echo.game; const p = g.camera.worldToScreen(${x}, ${y}, g.aspect(), ${z});
          const w = g.input.viewWidth, h = g.input.viewHeight;
          return JSON.stringify([Math.min(w - 2, Math.max(2, p.x * w)), Math.min(h - 2, Math.max(2, p.y * h))]); })()`,
      )) as string,
    ) as [number, number];
    await page.mouse.move(px, py);
    if (settle) await page.waitForTimeout(i === 0 ? 450 : 220);
  }
}

/**
 * Throw a grenade of `kind` with the mouse at the floor point `target`: pull
 * the pin, let go, and (with `open`: open ground, nothing in the way) check
 * the drawn ring sat on the crosshair (on screen) and it ended under the
 * cursor. `turnAway`: look there right after the throw (a flash).
 * `rest`: seconds to wait after it ends before the last still.
 */
export async function throwWithMouse(
  page: Page,
  snap: (n: string) => Promise<void>,
  label: string,
  kind: "he" | "flash" | "smoke",
  target: Point,
  o: { rest: number; turnAway?: Point; open?: boolean },
): Promise<void> {
  await run(page, `(() => { const g = __echo.game; g.sim.soldier(g.localId).grenadeKind = ${JSON.stringify(kind)}; })()`);
  await mouseAt(page, target.x, target.y, 0);
  const n = (await run(page, "window.__fbl.throws.length")) as number;
  await page.mouse.down();
  await page.waitForTimeout(450);
  const ring = JSON.parse(
    (await run(
      page,
      `(() => { const g = __echo.game; const a = __echo.ext.effects.arc(g.aim.x, g.aim.y);
        const p = g.camera.worldToScreen(a.end.x, a.end.y, g.aspect(), a.end.z);
        return JSON.stringify({ dx: +(p.x * g.input.viewWidth - g.input.mouseX).toFixed(1), dy: +(p.y * g.input.viewHeight - g.input.mouseY).toFixed(1), pin: g.sim.soldier(g.localId).grenadeHold }); })()`,
    )) as string,
  ) as { dx: number; dy: number; pin: number };
  await snap(`${label}-arc`);
  await page.mouse.up();
  if (!(await until(page, `window.__fbl.throws.length > ${n}`, 2000))) {
    fail(`${label}: the ${kind} was never thrown`);
    return;
  }
  if (o.turnAway) await mouseAt(page, o.turnAway.x, o.turnAway.y, 1.2, false);
  await until(page, `window.__fbl.throws[${n}].end !== null`, 5000);
  const t = JSON.parse((await run(page, `JSON.stringify(window.__fbl.throws[${n}])`)) as string) as { cursor: Point; end: (Point & { how: string }) | null };
  if (o.rest > 0) await page.waitForTimeout(o.rest * 1000);
  await snap(`${label}-landed`);
  const off = t.end ? Math.hypot(t.end.x - t.cursor.x, t.end.y - t.cursor.y) : NaN;
  const at = (p: Point) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)})`;
  console.log(
    `[live] throw ${label}: the ring ${ring.dx}, ${ring.dy} px from the crosshair (pin ${ring.pin}); cursor ${at(t.cursor)}, ended ${t.end ? `${at(t.end)} (${t.end.how})` : "never"}, ${off.toFixed(2)} m from the cursor`,
  );
  if (!o.open) return;
  if (!(Math.abs(ring.dx) < 4 && Math.abs(ring.dy) < 4)) fail(`${label}: the drawn ring is ${ring.dx}, ${ring.dy} px off the crosshair`);
  if (!(off < 0.5)) fail(`${label}: the ${kind} ended ${off.toFixed(2)} m from the cursor`);
}

/** Print the enemy shots judged so far; fail on any the player could not have seen looking its way. */
export async function liveReport(page: Page, label: string, final = false): Promise<void> {
  const r = JSON.parse(
    (await run(page, `JSON.stringify((({ events, enemyShots, atMe, offScreen, offLooked }) => ({ events, enemyShots, atMe, offScreen, offLooked }))(window.__fbl))`)) as string,
  ) as { events: Record<string, number>; enemyShots: number; atMe: number; offScreen: unknown[]; offLooked: unknown[] };
  console.log(
    `[live] ${label}: ${r.enemyShots} enemy shots, ${r.atMe} at the player (${r.offScreen.length} from off the screen as it was ${JSON.stringify(r.offScreen.slice(-8))}; ${r.offLooked.length} from off it looking their way ${JSON.stringify(r.offLooked.slice(0, 6))}); events ${JSON.stringify(r.events)}`,
  );
  if (final && r.offLooked.length > 0) fail(`${r.offLooked.length} enemy shots at the player came from off the screen it would have looking their way`);
}
