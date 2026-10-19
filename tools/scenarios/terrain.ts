/** Doghouse ground at play scale, close up, and in rain. TERRAIN_ONLY filters comma-separated names. */
import { run, type Scenarios } from "./common";

export const TERRAIN_SCENARIOS: Scenarios = {
  terrain: async (page, snap) => {
    await run(page, `(() => {
      const g = __scrim.game;
      Object.assign(g.settings, { fogOfWar: false, botsAi: false, botsFire: false, godMode: true });
      g.applySettings();
      g.renderer.renderScale = 1;
      g.renderer.resize(true);
      document.getElementById("ui").style.visibility = "hidden";
      __scrim.timeOfDay(15);
      __scrim.arm("carbine");
    })()`);
    const only = process.env.TERRAIN_ONLY?.split(",");
    const shots = [
      { name: "brick-and-planted-court", x: 31.5, y: 30, view: 12, px: 31.5, py: 32.5 },
      { name: "garden-and-steel-workshop", x: 13, y: 24, view: 13, px: 16.5, py: 27 },
      { name: "mud-close", x: 19, y: 29, view: 5, px: 18.5, py: 30.5 },
      { name: "grass-close", x: 7, y: 23.5, view: 6, px: 8.5, py: 24.5 },
      { name: "steel-close", x: 15.5, y: 52.5, view: 4.5, px: 15.5, py: 53.5 },
      { name: "rain-court", x: 31.5, y: 43.5, view: 11, px: 31.5, py: 46.5 },
    ];
    for (const s of shots) {
      if (only && !only.includes(s.name)) continue;
      if (s.name === "rain-court") {
        await run(page, `(() => {
          __scrim.timeOfDay("golden");
          const w = __scrim.ext.weather;
          w.lightning(false);
          w.set({ weather: "rain", weatherIntensity: 0.65, windStrength: 2 });
          w.settle({ wet: 0.85, puddles: 0.5, snowCover: 0 });
        })()`);
      }
      await run(page, `__scrim.teleport(${s.px}, ${s.py}); __scrim.setAim(${s.px + 3}, ${s.py - 1});
        __scrim.camera({ x: ${s.x}, y: ${s.y}, viewHeight: ${s.view} }); __scrim.debugStep(0.04)`);
      await snap(s.name);
    }
  },
};
