/**
 * Fire, seen (the fire-look track): every kind of fire in one sitting on Dust Valley, a still each —
 *
 *   pool:   a Molotov's pool burning against the lane's wall at night (its flames licking up the wall);
 *   stream: the flamethrower poured onto a soldier at golden hour (the stream, the soldier burning in it);
 *   wreck:  a pickup blown up on the highway, its wreck burning at noon (its flames, its column of smoke);
 *   blast:  an HE's fireball a moment after it went off, at golden hour;
 *   body:   a soldier who stood in a Molotov's pool, burning, at night, close (not in the default set).
 *
 * FIRE_LOOK_PARTS picks the parts (default "pool,stream,wreck,blast"). "perf" measures the GPU at 1920 × 1080 with a
 * Molotov's pool and a burning wreck in view against the same view cleared (`__scrim.ext.perf.bench`, alternating
 * rounds, medians; FIRE_LOOK_PERF_ROUNDS, 3 by default). The stills are meant to be tiled into one sheet
 * (ffmpeg's hstack/vstack) and looked at once.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, put, stage } from "./signature-kit";
import { js } from "./soldier-kit";

type Snap = (n: string) => Promise<void>;

const parts = (): Set<string> => new Set((process.env.FIRE_LOOK_PARTS ?? "pool,stream,wreck,blast").split(","));

/** Dust Valley's walled lane (y 39–41, the 2.2 m wall of row 38 north of it): the thrower's spot, a pool by the wall. */
const LANE = { x: 31.4, y: 39.9, poolX: 37.2, poolY: 39.45 } as const;
/** The highway east of the checkpoint (open asphalt): where the pickup goes up, and where the HE goes off. */
const ROAD = { x: 84, y: 66.5, blastX: 75, blastY: 66.2 } as const;

/** A Molotov's pool against the lane's wall at night, burning a while. */
async function pool(page: Page, snap: Snap): Promise<void> {
  await run(page, `(() => { __scrim.timeOfDay("night"); __scrim.ext.areas.clear(); __scrim.ext.areas.start("fire", ${LANE.poolX}, ${LANE.poolY}); })()`);
  await hold(page, 1.8);
  await frameAt(page, snap, "pool-night", [LANE.poolX, LANE.poolY + 0.4, 6.5]);
}

/** The flamethrower poured onto a soldier at golden hour: the stream and the soldier burning in it. */
async function stream(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `(() => { __scrim.timeOfDay("golden"); __scrim.ext.areas.clear(); })()`);
  const victim = (await run(page, `__scrim.game.sim.addSoldier({ name: "Viper", team: 1, isBot: true, x: ${LANE.x + 5}, y: ${LANE.y} }).id`)) as number;
  await put(page, victim, LANE.x + 5, LANE.y, Math.PI);
  // (Not spawn-protected: the stream must burn it.)
  await run(page, `__scrim.game.sim.soldier(${victim}).spawnGuard = 0`);
  await put(page, me, LANE.x, LANE.y, 0, "flamethrower");
  await run(page, `__scrim.setAim(${LANE.x + 5}, ${LANE.y})`);
  await hold(page, 0.7, { buttons: FIRE });
  await frameAt(page, snap, "stream-golden", [LANE.x + 3.2, LANE.y - 0.2, 6.5]);
  const burning = (await run(page, `__scrim.game.sim.soldier(${victim}).status.some((s) => s.id === "burning")`)) as boolean;
  if (!burning) fail("the soldier in the stream did not burn");
  await hold(page, 0.1);
  await run(page, `(() => { __scrim.game.sim.removeSoldier(${victim}); __scrim.ext.areas.clear(); })()`);
}

/** A soldier who stood in a Molotov's pool, at night, the pool gone: the flames he wears, close. */
async function body(page: Page, snap: Snap): Promise<void> {
  await run(page, `(() => { __scrim.timeOfDay("night"); __scrim.ext.areas.clear(); })()`);
  const x = LANE.x + 5;
  const y = LANE.y + 0.3;
  const victim = (await run(page, `__scrim.game.sim.addSoldier({ name: "Viper", team: 1, isBot: true, x: ${x}, y: ${y} }).id`)) as number;
  await put(page, victim, x, y, Math.PI * 0.8);
  // (Not spawn-protected, and tough enough to live through it: he must be left burning.)
  await run(page, `(() => { const s = (__scrim.game.authority ?? __scrim.game.sim).soldier(${victim}); s.spawnGuard = 0; s.hp = 5000; })()`);
  await run(page, `__scrim.ext.areas.start("fire", ${x}, ${y})`);
  await hold(page, 1.2);
  await run(page, `__scrim.ext.areas.clear()`);
  // (Out of the fire, it burns on a moment: its status's hold.)
  await hold(page, 0.12);
  const st = (await run(page, `JSON.stringify(__scrim.game.sim.soldier(${victim}).status.map((i) => i.id))`)) as string;
  if (!st.includes("burning")) fail(`the soldier who stood in the fire is not burning (${st})`);
  await frameAt(page, snap, "body-night", [x, y, 4.5]);
  await run(page, `__scrim.game.sim.removeSoldier(${victim})`);
}

/** A pickup blown up on the highway, its wreck burning: its id. */
async function wreckOnRoad(page: Page): Promise<number> {
  const id = (await run(page, `__scrim.game.sim.spawnVehicle("pickup", ${ROAD.x}, ${ROAD.y}, 0.25).id`)) as number;
  await run(page, `__scrim.ext.vehicles.hurt(${id}, 99999)`);
  return id;
}

/** The burning wreck at noon. */
async function wreck(page: Page, snap: Snap): Promise<void> {
  await run(page, `__scrim.timeOfDay("noon")`);
  await run(page, `__scrim.teleport(${ROAD.x - 6}, ${ROAD.y + 6})`);
  await wreckOnRoad(page);
  await hold(page, 3.5);
  await frameAt(page, snap, "wreck-noon", [ROAD.x, ROAD.y - 0.5, 9]);
}

/** An HE going off on the road at golden hour: its fireball a moment after. */
async function blast(page: Page, snap: Snap): Promise<void> {
  await run(page, `__scrim.timeOfDay("golden")`);
  await run(page, `(() => { const g = __scrim.game; g.sim.events.emit("explode", { grenadeId: 9100, ownerId: g.localId, x: ${ROAD.blastX}, y: ${ROAD.blastY}, z: g.sim.map.groundAt(${ROAD.blastX}, ${ROAD.blastY}), radius: 4.5 }); })()`);
  await hold(page, 0.25);
  await frameAt(page, snap, "blast-golden", [ROAD.blastX, ROAD.blastY, 7]);
}

/** The GPU's cost at 1080p of a Molotov's pool and a burning wreck in view, at night, against the view cleared. */
async function perf(page: Page, snap: Snap): Promise<void> {
  await run(page, `(() => { __scrim.timeOfDay("night"); __scrim.ext.areas.clear(); __scrim.game.sim.removeVehicles(); })()`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); })()`);
  await run(page, `__scrim.camera(${js({ x: ROAD.x - 2.5, y: ROAD.y, viewHeight: 15 })})`);
  await run(page, "__scrim.ext.perf.settle(4000)");
  const rounds = Number(process.env.FIRE_LOOK_PERF_ROUNDS ?? 3);
  const totals: Record<"none" | "fire", number[]> = { none: [], fire: [] };
  const passes: Record<string, number[]> = {};
  for (let r = 0; r < rounds; r++) {
    for (const on of [false, true]) {
      await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.game.sim.removeVehicles(); })()`);
      if (on) {
        await wreckOnRoad(page);
        await run(page, `__scrim.ext.areas.start("fire", ${ROAD.x - 5}, ${ROAD.y + 1.5})`);
        await hold(page, 2.5);
        if (r === 0) await snap("perf-fire");
      } else await hold(page, 0.2);
      const b = JSON.parse((await run(page, "__scrim.ext.perf.bench(120).then(JSON.stringify)")) as string) as { gpu: { median: number; medians: Record<string, number> } | null };
      if (!b.gpu) {
        fail("no GPU timer queries");
        return;
      }
      totals[on ? "fire" : "none"].push(b.gpu.median);
      if (on) for (const [pass, ms] of Object.entries(b.gpu.medians)) (passes[pass] ??= []).push(ms);
    }
  }
  const median = (v: number[]): number => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)]!;
  const none = median(totals.none);
  const fire = median(totals.fire);
  console.log(`[fire-look-perf] GPU median: none ${none.toFixed(3)} ms · pool + wreck ${fire.toFixed(3)} ms (+${(fire - none).toFixed(3)})`);
  console.log(`[fire-look-perf] passes with fire: ${Object.entries(passes).map(([k, v]) => `${k} ${median(v).toFixed(3)}`).join(" · ")}`);
  // The fire volumes' own time (each entity timed on its own: the detailed timer).
  const d = JSON.parse((await run(page, "__scrim.ext.perf.bench(120, { detailed: true }).then(JSON.stringify)")) as string) as { gpu: { details: Record<string, number> } | null };
  const own = Object.entries(d.gpu?.details ?? {}).filter(([k]) => k.includes("fire"));
  console.log(`[fire-look-perf] fire volumes (detailed): ${own.map(([k, v]) => `${k} ${v.toFixed(3)}`).join(" · ") || "none timed"}`);
  const pools = await run(page, `(() => { const s = __scrim.ext.effects.stats(); return JSON.stringify({ lit: s.lit, glow: s.glow }); })()`);
  console.log(`[fire-look-perf] pooled particles at the end: ${pools}`);
}

export const FIRE_LOOK_SCENARIOS: Scenarios = {
  async "fire-look"(page, snap) {
    const want = parts();
    const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
    await hud(page, false);
    await run(page, `(() => { const g = __scrim.game; g.sim.removeVehicles(); const r = g.sim.rules; r.windX = 1.2; r.windY = 0.5; })()`);
    await put(page, me!, LANE.x - 3, LANE.y, 0);
    await warmUp(page);
    if (want.has("pool")) await pool(page, snap);
    if (want.has("stream")) await stream(page, snap, me!);
    if (want.has("body")) await body(page, snap);
    if (want.has("wreck")) await wreck(page, snap);
    if (want.has("blast")) await blast(page, snap);
    if (want.has("perf")) await perf(page, snap);
  },
};
