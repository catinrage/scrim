/**
 * The graphics quality setting (M6 performance pass), driven through the
 * settings page: each preset is chosen there, its budgets are checked in
 * the game (resolution ceiling, lights, particle pools, bloom levels), and the
 * perf scenario's staged fight is drawn and benched at 1080p with the render
 * scale at the preset's ceiling (?manual: the adaptive resolution never runs).
 */
import { fail, run, type Scenarios } from "./common";
import { js, openPerf, stageFight, VIEW } from "./perf-kit";

const QUALITIES = ["low", "medium", "high"] as const;

export const PERF_QUALITY_SCENARIOS: Scenarios = {
  async "perf-quality"(page, snap) {
    await openPerf(page);
    await run(page, `(() => { Object.assign(__scrim.game.settings, { fogOfWar: true, godMode: true }); __scrim.game.applySettings(); __scrim.timeOfDay("golden"); })()`);
    await run(page, `__scrim.debugStep(0.3, 64)`);
    await stageFight(page);
    await run(page, `(() => { __scrim.camera(${js(VIEW)}); __scrim.ext.perf.stress({ lights: 16, particles: 3000, x: ${VIEW.x}, y: ${VIEW.y} }); })()`);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await run(page, "__scrim.game.renderer.resize(true)");
    await page.keyboard.press("Escape");
    await run(page, "__scrim.debugStep(1 / 30)");
    await page.click('[data-ui="pause"] [data-action="settings"]');
    await run(page, "__scrim.debugStep(1 / 30)");
    const report: Record<string, unknown> = {};
    for (const q of QUALITIES) {
      // (The preset's row steps through them; a row set by its value is the same change.)
      await run(page, `__scrim.ext.settings.set("video.quality", ${js(q)})`);
      await run(page, "__scrim.debugStep(1 / 30)");
      if (q === "low") await snap("settings-low");
      const got = JSON.parse(
        (await run(
          page,
          `(() => { const g = __scrim.game; return JSON.stringify({ q: g.settings.graphicsQuality, maxScale: g.perf.maxScale, scale: g.renderer.renderScale, lights: g.builder.lightBudget, glow: g.glow.budget, lit: g.lit.budget, bloom: g.renderer.bloomLevels }); })()`,
        )) as string,
      ) as Record<string, number | string>;
      console.log(`[perf-quality] ${q}: ${JSON.stringify(got)}`);
      if (got.q !== q) fail(`choosing ${q} left the quality at ${got.q}`);
      if ((got.scale as number) > (got.maxScale as number)) fail(`${q}: render scale ${got.scale} above its ceiling ${got.maxScale}`);
      // Measure at the ceiling (the adaptive resolution never runs in ?manual).
      await run(page, `(() => { const g = __scrim.game; g.renderer.renderScale = g.perf.maxScale; g.renderer.resize(true); document.getElementById("ui").style.visibility = "hidden"; g.render(); })()`);
      await snap(`fight-${q}`);
      const lights = (await run(page, "__scrim.game.stats.lights")) as number;
      if (lights > (got.lights as number)) fail(`${q}: ${lights} lights drawn over a budget of ${got.lights}`);
      const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(120).then(JSON.stringify)`)) as string) as { width: number; height: number; wall: { median: number }; gpu: { median: number; medians: Record<string, number> } };
      console.log(`[perf-quality] ${q} ${b.width}×${b.height}, ${lights} lights: GPU ${b.gpu.median.toFixed(2)} ms median — ${Object.entries(b.gpu.medians).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(" · ")}`);
      report[q] = { ...got, width: b.width, height: b.height, lights, gpu: b.gpu };
      await run(page, `document.getElementById("ui").style.visibility = ""`);
    }
    console.log(`[perf-quality] REPORT ${JSON.stringify(report)}`);
  },
};
