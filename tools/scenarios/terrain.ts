/**
 * Doghouse ground at play scale, close up, and in rain. TERRAIN_ONLY filters comma-separated names.
 * `terrain-mud`: the marks mud keeps (client/systems/mud-marks.ts) — a soldier's prints and a quad's ruts across the
 * wet patch by the west drum store, close and at play zoom, half a minute later (still there, the sand's faded), and
 * under a low sun.
 */
import { run, warmUp, type Scenarios } from "./common";
import { driveCmd, hold, pressUse, spawn } from "./vehicles";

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
  "terrain-mud": async (page, snap) => {
    await run(page, `(() => {
      const g = __scrim.game;
      Object.assign(g.settings, { fogOfWar: false, botsAi: false, botsFire: false, godMode: true });
      g.applySettings();
      g.renderer.renderScale = 1;
      g.renderer.resize(true);
      document.getElementById("ui").style.visibility = "hidden";
      __scrim.timeOfDay(15);
      __scrim.arm("knife");
    })()`);
    // The wet patch by the west drum store, widened over the open sand round it (on the server's map and the
    // replica's alike: the level's textures follow the replica's).
    await run(page, `(() => {
      const a = __scrim.game.authority;
      const map = a.map;
      for (let ty = 24; ty < 33; ty++) for (let tx = 11; tx < 29; tx++) {
        const i = map.index(tx, ty);
        if (map.floorAt(tx, ty) !== 0 || map.heightAt(tx, ty) > 0) continue;
        const c = { i, hp: 0, solid: map.solidAt(tx, ty), height: 0, wall: map.wallAt(tx, ty), flags: map.flagsAt(tx, ty), floor: 9 };
        const list = a.state.tiles;
        let at = list.length;
        while (at > 0 && list[at - 1].i > i) at--;
        list.splice(at, 0, c);
        map.setTile(c);
      }
      __scrim.game.sync();
      __scrim.game.textures.markDirty();
    })()`);
    // A walk in from the west, across the mud and back out on a slant.
    await run(page, `__scrim.teleport(12, 29.7)`);
    await hold(page, 2.8, { moveX: 1, moveY: 0 });
    await hold(page, 1.4, { moveX: -0.7, moveY: 0.7 });
    await hold(page, 0.2, { moveX: 0, moveY: 0 });
    // A quad driven up through it, bending as it goes, and left there.
    console.log(`[terrain-mud] quad: ${await spawn(page, "quad", 21.6, 27.6, 0.25)}`);
    await run(page, `__scrim.teleport(21.4, 26.3)`);
    await hold(page, 0.2);
    await pressUse(page);
    console.log(`[terrain-mud] seat: ${await run(page, "__scrim.game.sim.soldier(__scrim.game.localId).seat")}`);
    await hold(page, 0.9, driveCmd(1));
    await hold(page, 0.9, driveCmd(0.8, -0.5));
    await hold(page, 0.8, driveCmd(0));
    await pressUse(page);
    await run(page, `__scrim.teleport(27.5, 34)`);
    await warmUp(page);
    await run(page, `__scrim.camera({ x: 19, y: 29.5, viewHeight: 6 }); __scrim.debugStep(0.04)`);
    await snap("mud-close");
    await run(page, `__scrim.camera({ x: 19, y: 29.5, viewHeight: 13 }); __scrim.debugStep(0.04)`);
    await snap("mud-play");
    await hold(page, 30);
    await run(page, `__scrim.camera({ x: 19, y: 29.5, viewHeight: 9 }); __scrim.debugStep(0.04)`);
    await snap("mud-later");
    await run(page, `__scrim.timeOfDay("golden"); __scrim.camera({ x: 19, y: 29.5, viewHeight: 6 }); __scrim.debugStep(0.04)`);
    await snap("mud-golden");
  },
};
