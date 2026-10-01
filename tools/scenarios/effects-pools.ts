/**
 * `blood-pools` (effects track): the pool under the dead spreads smoothly and
 * is baked into the decal map once without a visible change, and a blast that
 * shoves a corpse leaves its pool where it was, smears the way the body slid,
 * sheds drops while it flies and starts a smaller pool where it rests.
 *
 * Frames every 0.25 s while a pool spreads; the frames either side of its
 * bake, compared pixel by pixel round the pool (it fails if the bake shows);
 * then a corpse thrown by an HE, frame by frame.
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";
import { arm, eventCount, js, pin, still, stepUntil } from "./effects-kit";

const FIRE = 1;
const VIPER = `__scrim.game.sim.state.soldiers.find((s) => s.isBot)`;
type Snap = (name: string) => Promise<void>;

/** Viper at (x, y) with 100 hp; the player at (sx, sy) with the Longshot aimed at it. */
async function setUp(page: Page, x: number, y: number, sx: number, sy: number): Promise<void> {
  await run(page, `(() => { const b = ${VIPER}; b.x = ${x}; b.y = ${y}; b.vx = 0; b.vy = 0; b.hp = 100; b.armour = 0; __scrim.game.interp.reset(); })()`);
  await run(page, `__scrim.teleport(${sx}, ${sy})`);
  await run(page, `__scrim.setAim(${x}, ${y})`);
  await arm(page, "longshot");
  await run(page, "__scrim.debugStep(0.3)");
}

const spreading = async (page: Page): Promise<number> => (await run(page, "__scrim.ext.effects.stats().bleeding.spreading")) as number;

/**
 * Render and read the middle of the screen (w × h px), no film grain; returns a handle on the page. Two grabs
 * compared: the share of pixels that changed by more than `tol` levels, and the largest change.
 */
const GRAB = `window.__grab = (w, h) => { const g = __scrim.game; g.post.grain = 0; g.render(); const gl = g.renderer.gl;
  const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight; const buf = new Uint8Array(w * h * 4);
  gl.readPixels((W - w) >> 1, (H - h) >> 1, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf); return buf; };
  window.__diff = (a, b, tol) => { let n = 0, max = 0; for (let i = 0; i < a.length; i += 4) { let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a[i + c] - b[i + c])); if (d > tol) n++; if (d > max) max = d; } return { changed: n / (a.length / 4), max }; };`;

export async function bloodPools(page: Page, snap: Snap): Promise<void> {
  await still(page, "golden");
  await run(page, GRAB);
  // 1. A kill on open sand (the courtyard): the pool spreads under the body.
  await setUp(page, 24.5, 13.5, 19.5, 13.5);
  const deaths = await eventCount(page, "death");
  await stepUntil(page, `(fx().events.death || 0) > ${deaths}`, 2, { buttons: FIRE });
  await pin(page, 25.7, 13.5, 4.5);
  await stepUntil(page, "false", 0.01);
  for (let t = 0; t <= 5; t += 0.25) {
    await snap(`spread-${t.toFixed(2)}s`);
    if ((await spreading(page)) === 0 && t > 1) break;
    await stepUntil(page, "false", 0.25);
  }
  // 2. The bake: the frames either side of it, compared round the pool.
  await run(page, "window.__before = null");
  const before = (await run(
    page,
    `(() => { const g = __scrim.game; let t = 0; while (t < 6) { const a = window.__grab(420, 420); g.advance(1 / 64, false); t += 1 / 64;
      if (__scrim.ext.effects.stats().bleeding.spreading === 0) { window.__before = a; return t; } } return -1; })()`,
  )) as number;
  const diff = (await run(page, `JSON.stringify(window.__before ? window.__diff(window.__before, window.__grab(420, 420), 6) : null)`)) as string;
  console.log(`[pools] baked ${before.toFixed(2)} s later; across the bake: ${diff}`);
  const d = JSON.parse(diff) as { changed: number; max: number } | null;
  if (!d) fail("the pool never stopped spreading");
  else if (d.changed > 0.004) fail(`the bake shows: ${(d.changed * 100).toFixed(2)} % of the pixels round the pool changed`);
  await snap("baked");
  // 3. An HE beside a corpse whose pool is still spreading (open ground, south of the courtyard): it flies,
  //    drops fall, it slides, a new pool spreads where it rests.
  await setUp(page, 21.5, 20.5, 15.5, 20.5);
  const d2 = await eventCount(page, "death");
  await stepUntil(page, `(fx().events.death || 0) > ${d2}`, 2, { buttons: FIRE });
  await stepUntil(page, "false", 1.6);
  await pin(page, 23, 19.5, 8);
  await stepUntil(page, "false", 0.01);
  await snap("corpse-before-blast");
  await run(page, `(() => { const me = __scrim.game.localId; __scrim.game.sim.events.emit("explode", { grenadeId: 9999, ownerId: me, x: 22.3, y: 21.4, z: 0, radius: 4.5 }); })()`);
  for (let i = 0; i < 12; i++) {
    await stepUntil(page, "false", 0.1);
    await snap(`blast-${((i + 1) * 0.1).toFixed(1)}s`);
  }
  for (let t = 1.7; t <= 5.2; t += 0.5) {
    await stepUntil(page, "false", 0.5);
    await snap(`regrow-${t.toFixed(1)}s`);
  }
  const s = (await run(page, "JSON.stringify(__scrim.ext.effects.stats().bleeding)")) as string;
  console.log(`[pools] after the blast: ${s}; decals ${js(await run(page, "__scrim.ext.effects.stats().decals"))}`);
  // Once the smoke has cleared: the old pool where it was, the smear, the new pool under the body.
  const bleeding = JSON.parse(s) as { pools: { x: number; y: number }[] };
  const fresh = bleeding.pools[0];
  if (!fresh) fail("no new pool spreads under the thrown body");
  else if (Math.hypot(fresh.x - 22.96, fresh.y - 20.5) < 0.3) fail("the new pool is where the old one was");
  await pin(page, fresh ? (fresh.x + 22.96) / 2 : 22.5, fresh ? (fresh.y + 20.5) / 2 : 20, 4);
  await stepUntil(page, "false", 1);
  await snap("after-close");
}
