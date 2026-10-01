/**
 * Dust Valley's tour (the map track's own file): every district at golden
 * hour and at night, as the player sees it (the play camera over the local
 * soldier, fog of war on), plus a few wider views and the whole map from high
 * above. `valley` runs the tour; `valley-golden` / `valley-night` one hour
 * each; `valley-overview` only the map from above. Set VALLEY_ONLY to a
 * comma-separated list of stop names to shoot just those.
 *
 * The page opens on Dust Valley whatever the default map is (`reopen`).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, warmUp, type Scenarios } from "./common";

interface Stop {
  name: string;
  /** Where the player stands (tile centre) and aims. */
  x: number;
  y: number;
  aimX: number;
  aimY: number;
  /** A wider view (m tall), the camera pinned over (x, y) + a lean toward the aim. */
  view?: number;
}

/** The districts, in the order a visitor from the base would meet them. */
export const STOPS: readonly Stop[] = [
  { name: "base-spawn", x: 13.5, y: 79.5, aimX: 22, aimY: 75 },
  { name: "motor-pool", x: 22.5, y: 56.5, aimX: 14, aimY: 50 },
  { name: "vehicle-bay", x: 15.5, y: 46.5, aimX: 12, aimY: 42 },
  { name: "helipad", x: 33.5, y: 81.5, aimX: 42, aimY: 82, view: 24 },
  { name: "mortar-pits", x: 15.5, y: 94.5, aimX: 16, aimY: 88 },
  { name: "base-gate", x: 46.5, y: 66.5, aimX: 56, aimY: 66 },
  { name: "checkpoint", x: 62.5, y: 66.5, aimX: 70, aimY: 64 },
  { name: "highway", x: 82.5, y: 66.5, aimX: 90, aimY: 64 },
  { name: "crossroads", x: 96.5, y: 64.5, aimX: 104, aimY: 58 },
  { name: "tea-house", x: 104.5, y: 61.5, aimX: 106, aimY: 54 },
  { name: "ruins", x: 108.5, y: 41.5, aimX: 102, aimY: 45 },
  { name: "desert-rocks", x: 70.5, y: 44.5, aimX: 62, aimY: 46 },
  { name: "north-road", x: 64.5, y: 25.5, aimX: 72, aimY: 25 },
  { name: "oasis", x: 60.5, y: 16.5, aimX: 60, aimY: 12 },
  { name: "village", x: 138.5, y: 20.5, aimX: 132, aimY: 14 },
  { name: "village-square", x: 156.5, y: 25.5, aimX: 162, aimY: 20 },
  { name: "mosque", x: 170.5, y: 20.5, aimX: 170, aimY: 14 },
  { name: "town-gate", x: 120.5, y: 66.5, aimX: 129, aimY: 66 },
  { name: "gate-street", x: 136.5, y: 67.5, aimX: 144, aimY: 72 },
  { name: "bazaar", x: 139.5, y: 54.5, aimX: 136, aimY: 50 },
  { name: "plaza", x: 156.5, y: 66.5, aimX: 163, aimY: 60 },
  { name: "old-courtyard", x: 137.5, y: 88.5, aimX: 139, aimY: 85 },
  { name: "tunnel", x: 166.5, y: 89.5, aimX: 174, aimY: 89 },
  { name: "town-spawn", x: 179.5, y: 71.5, aimX: 172, aimY: 70 },
  { name: "mortar-yard", x: 137.5, y: 108.5, aimX: 137, aimY: 113 },
  { name: "compound-gate", x: 96.5, y: 82.5, aimX: 96, aimY: 90 },
  { name: "villa", x: 96.5, y: 97.5, aimX: 96, aimY: 104 },
  { name: "villa-hall", x: 96.5, y: 108.5, aimX: 90, aimY: 108 },
  { name: "garden", x: 84.5, y: 95.5, aimX: 83, aimY: 90 },
  { name: "wadi", x: 58.5, y: 100.5, aimX: 57, aimY: 108 },
  { name: "south-track", x: 44.5, y: 109.5, aimX: 54, aimY: 110 },
];

const js = (v: unknown) => JSON.stringify(v);

async function onValley(page: Page): Promise<void> {
  const id = await run(page, `__scrim.game.sim.map.data.def.id`);
  if (id !== "dust-valley") await reopen(page, "map=dust-valley");
  // A still world: no bots, the player alone.
  await run(page, `(() => { const g = __scrim.game; for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); g.settings.fogOfWar = true; g.applySettings(); })()`);
}

async function goTo(page: Page, s: Stop, settle = 1.0): Promise<void> {
  await run(page, `__scrim.teleport(${s.x}, ${s.y})`);
  await run(page, `__scrim.setAim(${s.aimX}, ${s.aimY})`);
  if (s.view) {
    const cx = s.x + (s.aimX - s.x) * 0.3;
    const cy = s.y + (s.aimY - s.y) * 0.3;
    await run(page, `__scrim.camera(${js({ x: cx, y: cy, viewHeight: s.view })})`);
  } else {
    await run(page, `__scrim.camera(null)`);
  }
  await run(page, `__scrim.debugStep(${settle})`);
}

const wanted = (name: string) => {
  const only = process.env.VALLEY_ONLY;
  return !only || only.split(",").includes(name);
};

async function tour(page: Page, snap: (name: string) => Promise<void>, hour: "golden" | "night"): Promise<void> {
  await run(page, `__scrim.timeOfDay(${js(hour)})`);
  let warmed = false;
  for (const s of STOPS) {
    if (!wanted(s.name)) continue;
    await goTo(page, s, hour === "night" ? 1.4 : 1.0);
    if (!warmed) {
      await warmUp(page);
      warmed = true;
    }
    await snap(`${hour}-${s.name}`);
    const drawn = (await run(page, `__scrim.game.stats.entities`)) as number;
    if (!(drawn >= 0)) fail(`${s.name}: no frame stats`);
  }
  await run(page, `__scrim.camera(null)`);
}

/** The whole valley from high above, fog of war off. */
async function overview(page: Page, snap: (name: string) => Promise<void>, hours: readonly string[]): Promise<void> {
  await run(page, `(__scrim.game.settings.fogOfWar = false)`);
  await run(page, `__scrim.teleport(96.5, 66.5)`);
  for (const h of hours) {
    await run(page, `__scrim.timeOfDay(${js(h)})`);
    await run(page, `__scrim.camera(${js({ x: 96, y: 64, viewHeight: 132, height: 170 })})`);
    await run(page, `__scrim.debugStep(0.3)`);
    await warmUp(page);
    await snap(`overview-${h}`);
  }
  await run(page, `__scrim.camera(null)`);
  await run(page, `(__scrim.game.settings.fogOfWar = true)`);
}

/** The radar at each zoom (M cycles it), standing on the highway: near, far, the whole map. */
async function radarZooms(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await run(page, `__scrim.timeOfDay("golden")`);
  await goTo(page, { name: "radar", x: 96.5, y: 64.5, aimX: 104, aimY: 58 });
  await warmUp(page);
  for (const zoom of ["near", "far", "map"]) {
    const now = (await run(page, `__scrim.ext.ui.radarZoom()`)) as string;
    if (now !== zoom) fail(`radar: expected the ${zoom} zoom, got ${now}`);
    await run(page, `__scrim.debugStep(0.25)`);
    await snap(`radar-${zoom}`);
    await page.keyboard.press("KeyM");
    await run(page, `__scrim.debugStep(0.05)`);
  }
}

/** Where each map is measured: busy views of both (the player's own spot, aiming across it). */
const PERF_SPOTS: Readonly<Record<string, readonly Stop[]>> = {
  "dust-valley": [
    { name: "plaza", x: 150.5, y: 66.5, aimX: 158, aimY: 64 },
    { name: "crossroads", x: 96.5, y: 64.5, aimX: 104, aimY: 58 },
    { name: "base", x: 22.5, y: 60.5, aimX: 30, aimY: 67 },
  ],
  "dust-yard": [
    { name: "courtyard", x: 24.5, y: 13.5, aimX: 31, aimY: 18 },
    { name: "arcade", x: 28.5, y: 7.5, aimX: 34, aimY: 7 },
    { name: "spawn-a", x: 6.5, y: 17.5, aimX: 12, aimY: 18 },
  ],
};

interface PerfRow {
  map: string;
  spot: string;
  hour: string;
  gpu: Record<string, number>;
  gpuTotal: number;
  cpuAdvance: number;
  cpuRender: number;
  lights: number;
  entities: number;
}

/**
 * The page's map measured (run at SHOT_W=1920 SHOT_H=1080, once per map, the
 * rounds alternating: SHOT_QUERY="map=dust-valley&bots=2v3&ai=1", then
 * "map=dust-yard&bots=2v3&ai=1" — no reload inside a run, a reload right after
 * the first build can wait a long time on the GPU process): per spot and hour,
 * the GPU time of every pass (timer queries, medians of 120 frames, after the
 * driver settles) and the CPU cost of a frame (advance: sim, bots and systems;
 * render: building and submitting it).
 */
async function perfMeasure(page: Page): Promise<void> {
  const map = (await run(page, `__scrim.game.sim.map.data.def.id`)) as string;
  const spots = PERF_SPOTS[map];
  if (!spots) {
    fail(`valley-perf: no spots for ${map}`);
    return;
  }
  await run(page, `(() => { const g = __scrim.game; g.settings.botsAi = true; g.applySettings(); })()`);
  await run(page, `__scrim.ext.perf.settle(8000)`);
  const rows: PerfRow[] = [];
  for (const hour of ["golden", "night"]) {
    await run(page, `__scrim.timeOfDay(${js(hour)})`);
    for (const s of spots) {
      await goTo(page, s, 1.0);
      const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(120).then((r) => JSON.stringify(r))`)) as string) as { gpu: { medians: Record<string, number>; median: number } | null };
      const cpu = JSON.parse((await run(page, `JSON.stringify(__scrim.ext.perf.cpu(120, 1 / 60))`)) as string) as { advance: { median: number }; render: { median: number } };
      const stats = JSON.parse((await run(page, `JSON.stringify(__scrim.game.stats)`)) as string) as { lights: number; entities: number };
      const row: PerfRow = { map, spot: s.name, hour, gpu: b.gpu?.medians ?? {}, gpuTotal: b.gpu?.median ?? -1, cpuAdvance: cpu.advance.median, cpuRender: cpu.render.median, lights: stats.lights, entities: stats.entities };
      rows.push(row);
      console.log(`[valley-perf] ${JSON.stringify(row)}`);
    }
  }
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;
  for (const hour of ["golden", "night"]) {
    const rs = rows.filter((r) => r.hour === hour);
    const passes = [...new Set(rs.flatMap((r) => Object.keys(r.gpu)))];
    const gpu = Object.fromEntries(passes.map((p) => [p, med(rs.map((r) => r.gpu[p] ?? 0))]));
    console.log(`[valley-perf] summary ${map} ${hour}: GPU ${med(rs.map((r) => r.gpuTotal)).toFixed(2)} ms ${JSON.stringify(gpu)}; CPU advance ${med(rs.map((r) => r.cpuAdvance)).toFixed(2)} ms, render ${med(rs.map((r) => r.cpuRender)).toFixed(2)} ms; lights ${med(rs.map((r) => r.lights))}, entities ${med(rs.map((r) => r.entities))}`);
  }
}

export const VALLEY_SCENARIOS: Scenarios = {
  async valley(page, snap) {
    await onValley(page);
    await tour(page, snap, "golden");
    await tour(page, snap, "night");
    await overview(page, snap, ["golden", "night"]);
  },
  async "valley-golden"(page, snap) {
    await onValley(page);
    await tour(page, snap, "golden");
  },
  async "valley-night"(page, snap) {
    await onValley(page);
    await tour(page, snap, "night");
  },
  async "valley-radar"(page, snap) {
    await onValley(page);
    await radarZooms(page, snap);
  },
  async "valley-perf"(page) {
    await perfMeasure(page);
  },
  async "valley-overview"(page, snap) {
    await onValley(page);
    await overview(page, snap, ["golden", "noon", "night"]);
  },
};
