/**
 * Arcana, batch 4 — light and shadow, on Dust Yard (fog of war off, bots still): two stills an item.
 *
 *   dusk-night: a sphere of darkness at night in the yard's floodlight — the lamp's pool with a bite taken out of it,
 *               a torch's beam ending at its rim, its tendrils on the lit sand
 *   dusk-day:   the same by day: a dome of black on sunlit sand, the light round it eaten
 *   lance-night: the Sunlance's column at night in the court — its shaft, its footprint, the walls', the props' and
 *               the bodies' shadows thrown outward from it
 *   lance-dusk: by day, the column standing in a sphere of darkness: the hole it burns, the shaft through it
 *
 * ARCANA_DRY=1: the run and its log, no stills (the shaders built, the systems run: any console error fails it).
 * ARCANA_ITEM=dusk|lance|veil|wisp (or several, comma-separated): those items' stills alone.
 * ARCANA_PERF=1: one look at the frame time with the sphere and the lance on screen (the log).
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

// ------------------------------------------------------------------ the Sunlance

/** The fire button (sim/command.ts BUTTON.Fire). */
const FIRE = 1;

/** What stands of area definition `def` (the run's log): where, how big, how strong. */
async function logAreas(page: Page, label: string): Promise<void> {
  const s = await run(page, `JSON.stringify(__scrim.ext.areas.list().map((a) => ({ def: a.def, x: +a.x.toFixed(2), y: +a.y.toFixed(2), radius: +a.radius.toFixed(2), strength: +a.strength.toFixed(2), carves: a.carves.length })))`);
  console.log(`[arcana-light] ${label}: ${s}`);
}

async function sunlance(page: Page, snap: Snap, me: number): Promise<void> {
  // Night in the court, a thin moon: the column called down between the well, the palm, the L wall and the stone
  // block, five of the other side round it — one in it.
  await sky(page, "night", 0.3);
  await put(page, me, 30.4, 23.4, -1.1, "sunlance");
  const places: readonly (readonly [number, number, number])[] = [
    [35.0, 17.2, 2.4],
    [32.6, 15.2, 0.6],
    [37.9, 19.2, 3.6],
    [36.6, 13.9, 1.9],
    [31.9, 19.6, -0.4],
  ];
  const foes: number[] = [];
  for (const [i, at] of places.entries()) {
    const id = await recruit(page, 1, ["Viper", "Adder", "Cobra", "Mamba", "Krait"][i]!);
    await put(page, id, at[0], at[1], at[2]);
    foes.push(id);
  }
  await run(page, `(() => { __scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; }); __scrim.setAim(34.6, 17.3); })()`);
  await hold(page, 1.7, { buttons: FIRE });
  await logAreas(page, "the lance at night");
  await logLight(page, "the lance at night");
  // (Framed off its middle: the shaft leans away from the middle of the screen, as the walls do.)
  await frameAt(page, snap, "lance-night", [38.6, 19.4, 16]);
  await hold(page, 0.8);
  // By day: a sphere of darkness, and the column standing in it for a second and a half.
  await sky(page, 15.5);
  await clearAreas(page);
  for (const id of foes) await run(page, `(() => { const s = __scrim.game.sim.soldier(${id}); if (s) { s.hp = 100; s.status.length = 0; } })()`);
  await area(page, "dusk", 37.5, 16.5, 4);
  await run(page, `__scrim.setAim(35.8, 17.2)`);
  await hold(page, 1.3, { buttons: FIRE });
  await logAreas(page, "the lance in the darkness");
  await frameAt(page, snap, "lance-dusk", [39.5, 18.4, 15]);
  if (process.env.ARCANA_PERF) {
    const b = (await run(page, `__scrim.ext.perf.bench(90).then((r) => JSON.stringify({ size: [r.width, r.height], wallMs: r.wall.median, gpu: r.gpu }))`)) as string;
    console.log(`[arcana-light] frame time with the sphere and the lance on screen: ${b}`);
  }
  await hold(page, 0.8);
  await clearAreas(page);
  await run(page, `__scrim.setAim(null)`);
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
      ["lance", sunlance],
    ];
    for (const [id, shoot] of items) {
      if (only && !only.includes(id)) continue;
      await alone();
      await shoot(page, snap, me!);
    }
  },
};
