/**
 * Arcana, batch 4 — light and shadow, on Dust Yard (fog of war off, bots still): two stills an item.
 *
 *   dusk-night: a sphere of darkness at night in the yard's floodlight — the lamp's pool with a bite taken out of it,
 *               a torch's beam ending at its rim, its tendrils on the lit sand
 *   dusk-day:   the same by day: a dome of black on sunlit sand, the light round it eaten
 *
 * ARCANA_DRY=1: the run and its log, no stills (the shaders built, the systems run: any console error fails it).
 * ARCANA_ITEM=dusk|lance|veil|wisp (or several, comma-separated): those items' stills alone.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** The hour and the moon (0 none .. 1 full), bots still. */
const sky = (page: Page, time: string | number, moonlight = 1): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; g.settings.moonlight = ${moonlight}; g.applySettings(); __scrim.timeOfDay(${JSON.stringify(time)}); })()`);

/** An area of `def` put down whole at (x, y), `age` s old, soldier `owner`'s. */
const area = (page: Page, def: string, x: number, y: number, age: number, owner = -1): Promise<unknown> =>
  run(page, `__scrim.ext.areas.add({ def: ${JSON.stringify(def)}, x: ${x}, y: ${y}, age: ${age}, owner: ${owner}, item: ${JSON.stringify(def)} })`);

const clearAreas = (page: Page): Promise<unknown> => run(page, `__scrim.ext.areas.clear()`);

/** What the dark rule says of everyone (the run's log). */
async function logLight(page: Page, label: string): Promise<void> {
  const s = await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, lit: s.lit, exposure: +s.exposure.toFixed(2) })))`);
  console.log(`[arcana-light] ${label}: ${s}`);
}

/**
 * The GPU's light rows against the CPU reference (client/sight.ts) with the world's sight blockers in them: darkness
 * cuts every light's row where the sim's light line ends. Fails if a row disagrees on more than 2 % of its texels.
 */
async function compareRows(page: Page, label: string): Promise<void> {
  const report = (await run(
    page,
    `(() => {
      const g = __scrim.game;
      g.render();
      const gpu = g.renderer.occlusion.readRows();
      const lights = g.builder.lightViews.map((l) => ({ x: l.x, y: l.y, z: l.z, radius: l.radius, shadowRow: l.shadowRow }));
      const cpu = __scrim.ext.world.cpuRows(lights, true);
      const bare = __scrim.ext.world.cpuRows(lights, false);
      const out = [];
      for (const r of lights.map((l) => l.shadowRow).filter((r) => r > 0)) {
        let bad = 0; let cut = 0;
        for (let i = 0; i < 512; i++) {
          const k = (r * 512 + i) * 4;
          if (Math.abs(gpu[k] - cpu[k]) > 0.06 + Math.abs(cpu[k]) * 0.004) bad++;
          if (cpu[k] < bare[k] - 0.01) cut++;
        }
        out.push({ row: r, bad, cut });
      }
      return JSON.stringify(out);
    })()`,
  )) as string;
  console.log(`[arcana-light] ${label}: light rows (bad: texels off the CPU's; cut: texels the darkness shortens) ${report}`);
  const rows = JSON.parse(report) as { row: number; bad: number; cut: number }[];
  for (const r of rows) if (r.bad > 10) fail(`${label}: light row ${r.row} is off the CPU reference on ${r.bad} texels`);
  if (!rows.some((r) => r.cut > 0)) fail(`${label}: no light's row is cut by the darkness`);
}

// ------------------------------------------------------------------ the Dusk Lantern

async function duskLantern(page: Page, snap: Snap, me: number): Promise<void> {
  // Night, a thin moon: the yard's floodlight shines across the court from the north-east; the darkness lies in its pool.
  await sky(page, "night", 0.35);
  await put(page, me, 29.6, 21.4, 0);
  const torch = await recruit(page, 0, "Kestrel");
  await put(page, torch, 31.2, 12.2, 0.55);
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${torch}); s.flashlight = true; })()`);
  // One standing at its rim, one deep in it (unseen).
  const rim = await recruit(page, 1, "Viper");
  await put(page, rim, 41.6, 19.4, Math.PI * 0.9);
  const deep = await recruit(page, 1, "Adder");
  await put(page, deep, 37.4, 16.6, Math.PI);
  await area(page, "dusk", 37.5, 16.5, 4);
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  await hold(page, 1.2);
  await logLight(page, "dusk at night");
  await compareRows(page, "dusk at night");
  await frameAt(page, snap, "dusk-night", [36.5, 16.2, 15]);
  // By day: the same dome on sunlit sand.
  await sky(page, 15.5);
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${torch}); s.flashlight = false; })()`);
  await hold(page, 0.6);
  await logLight(page, "dusk by day");
  await frameAt(page, snap, "dusk-day", [36.5, 16.2, 15]);
  await clearAreas(page);
}

// ------------------------------------------------------------------ the scenario

export const ARCANA_LIGHT_SCENARIOS: Scenarios = {
  "arcana-light": async (page, shoot) => {
    const snap: Snap = process.env.ARCANA_DRY ? async () => {} : shoot;
    // No god mode: it would put the spawn guard's halo round the local team.
    const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: false });
    await hud(page, false);
    await warmUp(page);
    await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
    const only = process.env.ARCANA_ITEM?.split(",");
    // Each item has the yard to itself: the soldiers the one before it brought are taken off the map.
    const alone = () => run(page, `(() => { const g = __scrim.game; for (const b of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(b.id); })()`);
    const items: readonly (readonly [string, (page: Page, snap: Snap, me: number) => Promise<void>])[] = [
      ["dusk", duskLantern],
    ];
    for (const [id, shoot] of items) {
      if (only && !only.includes(id)) continue;
      await alone();
      await shoot(page, snap, me!);
    }
  },
};
