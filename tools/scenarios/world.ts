/**
 * world+light track scenarios (own file): Dust Yard at noon, golden hour and
 * night; "into the shade" (walking from the sunlit yard into the lantern-lit
 * arcade); the firing range; the grenade yard; an overview of the whole map;
 * and `occlusion`, which checks the GPU's occlusion rows against the CPU
 * reference (client/sight.ts) and reports frame stats.
 *
 * Software GL (the harness runs SwiftShader) builds each shader the first
 * time it draws, so every scenario warms up once before its first snap.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";

interface Spot {
  x: number;
  y: number;
  aimX: number;
  aimY: number;
  /** Hours, or a preset name. */
  time?: number | string;
  /** Seconds to let the eye adapt, dust drift and lamps flicker. */
  settle?: number;
}

const js = (v: unknown) => JSON.stringify(v);

/** Render once and wait for the GPU, so the next snapshot does not time out on shader builds. */
async function warmUp(page: Page): Promise<void> {
  const ms = await run(page, `(() => { const g = __scrim.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Math.round(performance.now() - t); })()`);
  console.log(`[world] warm-up frame: ${ms} ms (software GL)`);
}

async function goTo(page: Page, s: Spot): Promise<void> {
  if (s.time !== undefined) await run(page, `__scrim.timeOfDay(${js(s.time)})`);
  await run(page, `__scrim.teleport(${s.x}, ${s.y})`);
  await run(page, `__scrim.setAim(${s.aimX}, ${s.aimY})`);
  await run(page, `__scrim.debugStep(${s.settle ?? 1.2})`);
}

/** Log what the frame drew; fail if the world is missing. */
async function stats(page: Page, label: string): Promise<void> {
  const s = (await run(page, `JSON.stringify({ world: __scrim.ext.world.stats(), frame: __scrim.game.stats })`)) as string;
  console.log(`[world] ${label}: ${s}`);
  const { world } = JSON.parse(s) as { world: { props: number } };
  if (world.props <= 0) fail(`${label}: no props drawn`);
}

/** The GPU's occlusion rows against the CPU reference (client/sight.ts): fail if a row disagrees on more than 1 %. */
async function compareRows(page: Page, label: string, minRows: number): Promise<void> {
  const report = (await run(
    page,
    `(() => {
      const g = __scrim.game;
      g.render();
      const gpu = g.renderer.occlusion.readRows();
      const lights = g.builder.lightViews.map((l) => ({ x: l.x, y: l.y, z: l.z, radius: l.radius, shadowRow: l.shadowRow }));
      const cpu = __scrim.ext.world.cpuRows(lights);
      const rows = [0, ...lights.map((l) => l.shadowRow).filter((r) => r > 0)];
      const out = [];
      for (const r of rows) {
        let bad = 0; let worst = 0; let n = 0;
        for (let i = 0; i < 512; i++) {
          for (let c = 0; c < 4; c++) {
            const k = (r * 512 + i) * 4 + c;
            const d = Math.abs(gpu[k] - cpu[k]);
            const tol = 0.06 + Math.abs(cpu[k]) * 0.004;
            n++;
            if (d > tol) bad++;
            worst = Math.max(worst, d);
          }
        }
        out.push({ row: r, bad, n, worst: +worst.toFixed(3), reach0: +gpu[r * 512 * 4].toFixed(2) });
      }
      return JSON.stringify(out);
    })()`,
  )) as string;
  const rows = JSON.parse(report) as { row: number; bad: number; n: number; worst: number }[];
  for (const r of rows) console.log(`[world] ${label}: occlusion row ${r.row}: ${r.bad}/${r.n} texels differ (worst ${r.worst} m)`);
  if (rows.length < minRows) fail(`${label}: expected at least ${minRows} rows, got ${rows.length}`);
  for (const r of rows) if (r.bad > r.n * 0.01) fail(`${label}: occlusion row ${r.row}: ${r.bad} of ${r.n} texels disagree with the CPU`);
}

const pin = (x: number, y: number, viewHeight: number, height?: number) => `__scrim.camera(${js({ x, y, viewHeight, ...(height ? { height } : {}) })})`;

export const WORLD_SCENARIOS: Scenarios = {
  /** Noon: white-gold light, short hard shadows, bleached sand, heat haze. */
  async noon(page, snap) {
    await goTo(page, { x: 24.5, y: 13.5, aimX: 31, aimY: 18, time: "noon" });
    await warmUp(page);
    await snap("courtyard");
    await stats(page, "noon courtyard");
    await goTo(page, { x: 34.5, y: 21.5, aimX: 40, aimY: 16 });
    await snap("square-and-palms");
  },
  /** Golden hour (the default): a low orange sun, long violet shadows off walls and palms. */
  async golden(page, snap) {
    await goTo(page, { x: 24.5, y: 13.5, aimX: 31, aimY: 18, time: "golden" });
    await warmUp(page);
    await snap("courtyard");
    await stats(page, "golden courtyard");
    await goTo(page, { x: 40.5, y: 19.5, aimX: 46, aimY: 22 });
    await snap("long-shadows-east");
    await goTo(page, { x: 17.5, y: 20.5, aimX: 12, aimY: 24 });
    await snap("west-yard");
    await goTo(page, { x: 6.5, y: 17.5, aimX: 2, aimY: 15 });
    await snap("spawn-a-racks");
  },
  /** Night: cold moonlight; lanterns, the floodlight and the tunnel's tired lamps cast shadows. */
  async night(page, snap) {
    await goTo(page, { x: 28.5, y: 6.5, aimX: 34, aimY: 7, time: "night", settle: 1.5 });
    await warmUp(page);
    await snap("arcade-lanterns");
    await stats(page, "night arcade");
    await goTo(page, { x: 38.5, y: 16.5, aimX: 44, aimY: 12, settle: 1.5 });
    await snap("floodlight-yard");
    await goTo(page, { x: 24.5, y: 30.5, aimX: 30, aimY: 30, settle: 1.5 });
    await snap("tunnel");
  },
  /** Into the shade: from blazing sand, north under an awning into the lantern-lit arcade; the eye adapts. */
  async arcade(page, snap) {
    await goTo(page, { x: 30.5, y: 14.5, aimX: 30.5, aimY: 6, time: "golden", settle: 1.5 });
    await warmUp(page);
    await snap("blazing-sand");
    for (let i = 1; i <= 4; i++) {
      await run(page, `__scrim.debugStep(0.36, 60, { moveX: 0, moveY: -1 })`);
      await snap(`walk-${i}`);
    }
    await run(page, `__scrim.debugStep(1.2)`);
    await snap("inside-adapted");
    await stats(page, "arcade inside");
    const e = (await run(page, `__scrim.ext.world.stats().exposure`)) as number;
    console.log(`[world] exposure inside the arcade: ${e.toFixed(2)}`);
    if (!(e > 1.2)) fail(`the eye did not adapt to the shade (exposure ${e})`);
  },
  /**
   * The firing range: the plank platform, the dummies in their lanes at 5, 10, 20 and 35 m with their distance lines
   * and signs, the berm and backstop. On the platform (a lookout) the view follows the aim down the range: aiming at
   * the 35 m dummy puts it on screen.
   */
  async range(page, snap) {
    await goTo(page, { x: 4.5, y: 39.5, aimX: 9.5, aimY: 37.5, time: "golden" });
    await warmUp(page);
    await snap("firing-line");
    for (const [label, x, y] of [["aim-20m", 24.5, 38.5], ["aim-35m", 39.5, 40.5]] as const) {
      await run(page, `__scrim.setAim(${x}, ${y})`);
      await run(page, `__scrim.debugStep(2)`);
      await snap(label);
      const at = (await run(page, `(() => { const g = __scrim.game; return g.camera.worldToScreen(${x}, ${y}, g.aspect(), 1.2); })()`)) as { x: number; y: number };
      console.log(`[world] ${label}: dummy on screen at ${at.x.toFixed(2)}, ${at.y.toFixed(2)}`);
      if (!(at.x > 0.02 && at.x < 0.98 && at.y > 0.02 && at.y < 0.98)) fail(`${label}: the dummy is off screen from the platform`);
    }
    await run(page, pin(25, 39.2, 24));
    await run(page, `__scrim.debugStep(0.2)`);
    await snap("lane-5-to-35m");
    await run(page, `__scrim.camera(null)`);
  },
  /** The grenade yard: wall-height corners, crate stacks and low walls to bank grenades off. */
  async "grenade-yard"(page, snap) {
    await goTo(page, { x: 49.5, y: 40.5, aimX: 55, aimY: 38, time: "golden" });
    await warmUp(page);
    await snap("golden");
    await run(page, `__scrim.timeOfDay("noon")`);
    await run(page, `__scrim.debugStep(0.3)`);
    await snap("noon");
  },
  /** The whole map from high above, at golden hour and at night (fog of war off, to see it all). */
  async overview(page, snap) {
    await run(page, `(__scrim.game.settings.fogOfWar = false)`);
    await goTo(page, { x: 30.5, y: 16.5, aimX: 34, aimY: 16, time: "golden" });
    await run(page, pin(32, 24, 50, 68));
    await run(page, `__scrim.debugStep(0.2)`);
    await warmUp(page);
    await snap("golden");
    await run(page, `__scrim.timeOfDay("noon")`);
    await run(page, `__scrim.debugStep(0.2)`);
    await snap("noon");
    await run(page, `__scrim.timeOfDay("night")`);
    await run(page, `__scrim.debugStep(0.2)`);
    await snap("night");
    await run(page, `__scrim.camera(null)`);
    await run(page, `(__scrim.game.settings.fogOfWar = true)`);
  },
  /** GPU occlusion rows vs the CPU reference (eye + every shadowed lamp), plus frame stats. */
  async occlusion(page, snap) {
    await goTo(page, { x: 28.5, y: 7.5, aimX: 34, aimY: 7, time: "night", settle: 0.5 });
    await warmUp(page);
    await snap("night-arcade");
    await compareRows(page, "arcade", 3);
    // Beside the courtyard palm: its trunk stops the eye's row as the sim's thin posts stop sight (GameMap.stems).
    await goTo(page, { x: 24.5, y: 16.5, aimX: 30, aimY: 16.5, time: "night", settle: 0.5 });
    await snap("night-palm");
    await compareRows(page, "palm", 1);
    // Frame stats: a few frames, each waited for (SwiftShader times, not a real GPU's).
    const timing = (await run(
      page,
      `(() => {
        const g = __scrim.game; const gl = g.renderer.gl; const px = new Uint8Array(4); const t = [];
        for (let i = 0; i < 3; i++) { const t0 = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(Math.round(performance.now() - t0)); }
        return JSON.stringify({ ms: t, size: [g.renderer.width, g.renderer.height], stats: g.stats, world: __scrim.ext.world.stats() });
      })()`,
    )) as string;
    console.log(`[world] frame stats (software GL): ${timing}`);
  },
};
