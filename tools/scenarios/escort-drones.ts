/** Deploy the real escort kits, then pose their entities for daylight, night and folded-kit visual checks. */
import { ESCORT_ROLES } from "../../src/sim/content/escort-drones";
import { run, type Scenarios } from "./common";

export const ESCORT_DRONE_SCENARIOS: Scenarios = {
  "escort-drones": async (page, snap) => {
    await run(page, `(() => {
      const g = __scrim.game;
      Object.assign(g.settings, { fogOfWar: false, botsAi: false, botsFire: false, godMode: true }); g.applySettings();
      g.renderer.renderScale = 1; g.renderer.resize(true);
      document.getElementById("ui").style.visibility = "hidden";
      __scrim.timeOfDay(15); __scrim.teleport(30, 20);
    })()`);
    const positions = [[20, 19], [24, 19], [18, 25], [21, 25], [24, 25]];
    for (const [i, role] of ESCORT_ROLES.entries()) {
      const [x, y] = positions[i]!;
      await run(page, `(() => {
        __scrim.arm(${JSON.stringify(role.id)}); __scrim.debugStep(0.85, 60, { buttons: __scrim.BUTTON.Fire }); __scrim.debugStep(0.04);
        const sim = __scrim.game.sim;
        const e = sim.state.entities.filter(e => e.kind === "drone" && !e.dead).at(-1);
        if (!e || e.def !== ${JSON.stringify(role.id)}) throw Error("Escort did not deploy");
        const owner = sim.addSoldier({ name: ${JSON.stringify(role.name)}, team: 0, isBot: false, x: ${x}, y: ${y! + 2}, aim: 0, primary: "carbine" });
        e.owner = owner.id;
      })()`);
    }
    const arrange = `(() => { const sim = __scrim.game.sim; const positions = ${JSON.stringify(positions)};
      sim.state.entities.filter(e => e.kind === "drone" && !e.dead).forEach((e, i) => {
        e.x = positions[i][0]; e.y = positions[i][1]; e.z = e.alt = 4.5; e.angle = e.face = 0;
        e.mode = "fly"; e.vx = e.vy = e.vz = e.ax = e.ay = 0; sim.world.moved(e);
      }); })()`;
    const only = process.env.ESCORT_ONLY?.split(",");
    for (const s of [{ name: "combat-day", x: 22, y: 19, view: 7.5 }, { name: "support-day", x: 21, y: 25, view: 9 }, { name: "squad-night", x: 21, y: 22.5, view: 13 }, { name: "hardware-close", x: 25.5, y: 13.5, view: 6.5 }]) {
      if (only && !only.includes(s.name)) continue;
      if (s.name === "squad-night") await run(page, `__scrim.timeOfDay("night")`);
      await run(page, arrange);
      if (s.name === "hardware-close") await run(page, `(() => {
        __scrim.timeOfDay(15); const sim = __scrim.game.sim;
        for (const [i, e] of sim.state.entities.filter(e => e.kind === "drone" && !e.dead).entries()) {
          if (i === 1 || i === 4) { e.x = i === 1 ? 24 : 27; e.y = 13.5; sim.world.moved(e); }
        }
      })()`);
      await run(page, `__scrim.camera({ x: ${s.x}, y: ${s.y}, viewHeight: ${s.view} }); __scrim.debugStep(0.05)`);
      await snap(s.name);
    }
    if (!only || only.includes("folded-kits")) {
      await run(page, `(() => { const sim = __scrim.game.sim;
        for (const e of sim.state.entities.filter(e => e.kind === "drone")) sim.world.remove(e, "scenario");
        for (const s of sim.state.soldiers) { s.x = 35; s.y = 20; sim.world.touch(s); }
        __scrim.timeOfDay(15);
        __scrim.ext.looks.show(${JSON.stringify(ESCORT_ROLES.map((r, i) => ({ model: `${r.id}-kit`, x: 22 + i * 1.5, y: 13.5, z: 0.1, scale: 2.5, shadow: 0.3 })))});
        __scrim.camera({ x: 25, y: 13.5, viewHeight: 5.2 }); __scrim.debugStep(0.04);
      })()`);
      await snap("folded-kits");
    }
  },
};
