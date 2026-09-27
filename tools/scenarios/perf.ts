/**
 * The perf scenario (PLAN §9 "Performance", §7 M6): a 3 v 3 firefight on
 * Dust Yard with a smoke and an HE, fog of war on, topped up to 16 shadowed
 * lights and ~3,000 particles (`__echo.ext.perf.stress`), measured at golden
 * hour and at night, at 1280×720 and 1920×1080 with the render scale pinned
 * to 1. For each: the wall time of a frame (rendered and waited for) and the
 * GPU time of every pass (timer queries), plus the calm courtyard before the
 * fight and the CPU cost of a frame of the fight (sim, systems, particles,
 * frame building). `[perf] REPORT {…}` carries everything as JSON (and
 * PERF_REPORT=<file> writes it there).
 *
 * Deterministic (`?manual`, fixed steps, seeded sim and effects), so the same
 * frames can be compared before and after a rendering change:
 * `bun tools/perf-diff.ts <before> <after>` on the saved frames (the HUD is
 * hidden in them).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";

const FIRE = 1;
const ALT = 2;
const js = (v: unknown): string => JSON.stringify(v);

/** Where the fight is framed (the camera is pinned here for every measured frame). */
const VIEW = { x: 28, y: 13 };
/** Roster with ?bots=2v3: Player, Viper, Hawk, Cobra, Falcon, Jackal (addBots interleaves them). */
const PLACES: Record<string, [number, number]> = {
  Player: [24.5, 14.5],
  Hawk: [22.5, 16.5],
  Falcon: [23.5, 11.5],
  Viper: [32.5, 13.5],
  Cobra: [34.5, 15.5],
  Jackal: [31.5, 11.5],
};
const RESOLUTIONS = [
  [1280, 720],
  [1920, 1080],
] as const;
const BENCH_FRAMES = 60;
/** PERF_QUICK=1: only the golden-hour fight at 1080p (for quick A/B while optimising). */
const QUICK = !!process.env.PERF_QUICK;

/** Aim the player at the nearest enemy it can see (else east); the target's name. */
const ENGAGE = `(() => {
  const g = __echo.game; const me = g.sim.soldier(g.localId);
  if (!me || !me.alive) return "";
  const foes = g.sim.state.soldiers.filter((s) => s.alive && s.team !== me.team && g.visibility.canSee(s.x, s.y));
  foes.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
  const f = foes[0];
  __echo.setAim(f ? f.x : me.x + 8, f ? f.y : me.y);
  return f ? f.name : "";
})()`;

/** Step tick by tick (64 Hz) holding `cmd`, re-aiming each tick, until page JS `cond` holds or `max` s pass. */
const stepUntil = (page: Page, cond: string, max: number, cmd: Record<string, unknown> | null): Promise<unknown> =>
  run(
    page,
    `(() => { const g = __echo.game; const before = g.forced; let t = 0;
      try { while (t < ${max}) { ${ENGAGE}; g.forced = ${cmd ? `{ ...before, ...${js(cmd)} }` : "before"}; g.advance(1 / 64, false); t += 1 / 64; if (${cond}) break; } }
      finally { g.forced = before; }
      g.render(); return t; })()`,
  );

/** Throw the held grenade kind at (x, y): full throw (Fire) or lob (Alt). */
async function throwGrenade(page: Page, kind: "he" | "smoke", x: number, y: number, lob: boolean): Promise<void> {
  await run(page, `__echo.debugStep(0.05, 64, { slot: 3 })`);
  await run(page, `(() => { __echo.game.sim.soldier(__echo.game.localId).grenadeKind = ${js(kind)}; })()`);
  await run(page, `__echo.setAim(${x}, ${y})`);
  await run(page, `__echo.debugStep(0.45, 64)`);
  await run(page, `__echo.debugStep(0.3, 64, { buttons: ${lob ? ALT : FIRE} })`);
  // Release (the throw), let it leave the hand, then back to the gun.
  await run(page, `__echo.debugStep(0.3, 64)`);
  await run(page, `__echo.debugStep(0.05, 64, { slot: 0 })`);
}

/** The fight up to the frame that is measured: the smoke lobbed between the teams, then an HE, measured just after it blows. */
async function stageFight(page: Page): Promise<void> {
  const ids = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.map((s) => [s.name, s.id]))`)) as string) as [string, number][];
  for (const [name, id] of ids) {
    const at = PLACES[name];
    if (at) await run(page, `__echo.teleport(${at[0]}, ${at[1]}, ${id})`);
  }
  await run(page, `(() => { window.__blasts = 0; __echo.game.sim.events.on("explode", () => window.__blasts++); })()`);
  await stepUntil(page, "false", 0.8, { buttons: FIRE });
  await throwGrenade(page, "smoke", 28.5, 12.5, true);
  await stepUntil(page, "false", 1.0, { buttons: FIRE });
  const target = (await run(page, ENGAGE)) as string;
  const foe = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.find((s) => s.name === ${js(target || "Viper")}))`)) as string) as { x: number; y: number };
  await throwGrenade(page, "he", foe.x, foe.y, false);
  const t = (await stepUntil(page, "window.__blasts > 0", 4, { buttons: FIRE })) as number;
  if (!((await run(page, "window.__blasts")) as number)) fail("the HE never went off");
  await stepUntil(page, "false", 0.25, { buttons: FIRE });
  console.log(`[perf] HE after ${t.toFixed(2)} s; ${await run(page, `JSON.stringify(__echo.ext.effects.stats().events)`)}`);
}

interface Bench {
  width: number;
  height: number;
  wall: { mean: number; median: number };
  throughput?: number;
  gpu: { total: number; passes: Record<string, number>; frames: number } | null;
}

async function resize(page: Page, w: number, h: number): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await run(page, `(() => { const r = __echo.game.renderer; r.renderScale = 1; r.resize(); return [r.width, r.height]; })()`);
}

async function bench(page: Page, label: string, snap: (name: string) => Promise<void>, out: Record<string, unknown>): Promise<void> {
  for (const [w, h] of QUICK ? RESOLUTIONS.slice(1) : RESOLUTIONS) {
    await resize(page, w, h);
    await run(page, `(() => { document.getElementById("ui").style.visibility = "hidden"; __echo.game.render(); })()`);
    await snap(`${label}-${h}p`);
    await run(page, `document.getElementById("ui").style.visibility = ""`);
    const wallOnly = JSON.parse((await run(page, `__echo.ext.perf.bench(${BENCH_FRAMES}, { gpu: false }).then(JSON.stringify)`)) as string) as Bench;
    const b = JSON.parse((await run(page, `__echo.ext.perf.bench(${BENCH_FRAMES}).then(JSON.stringify)`)) as string) as Bench;
    const throughput = (await run(page, `__echo.ext.perf.throughput(${BENCH_FRAMES})`)) as number;
    const passes = b.gpu ? Object.entries(b.gpu.passes).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(" · ") : "no timer queries";
    console.log(
      `[perf] ${label} ${b.width}×${b.height}: GPU ${b.gpu ? b.gpu.total.toFixed(2) : "?"} ms — ${passes}; wall ${wallOnly.wall.median.toFixed(2)} ms synced, ${throughput.toFixed(2)} ms back to back`,
    );
    out[`${label}-${h}p`] = { width: b.width, height: b.height, wall: wallOnly.wall, throughput, gpu: b.gpu };
  }
}

async function counts(page: Page): Promise<string> {
  return (await run(
    page,
    `(() => { const g = __echo.game; g.render(); const s = g.stats; return JSON.stringify({ lights: s.lights, entities: s.entities, particles: s.particles, soldiers: g.sim.state.soldiers.filter((x) => x.alive).length, smokes: g.sim.state.smokes.length }); })()`,
  )) as string;
}

export const PERF_SCENARIOS: Scenarios = {
  async perf(page, snap) {
    await reopen(page, "bots=2v3&ai=1");
    const info = await run(page, "JSON.stringify(__echo.ext.perf.info())");
    console.log(`[perf] ${info}`);
    const report: Record<string, unknown> = { info: JSON.parse(info as string) };
    await run(page, `(() => { Object.assign(__echo.game.settings, { fogOfWar: true, godMode: true }); __echo.game.applySettings(); })()`);
    for (const time of QUICK ? (["golden"] as const) : (["golden", "night"] as const)) {
      await run(page, `(() => { __echo.game.restart(); __echo.timeOfDay(${js(time)}); __echo.ext.perf.stress(null); __echo.camera(null); })()`);
      await run(page, `__echo.debugStep(0.3, 64)`);
      if (time === "golden" && !QUICK) {
        // The calm courtyard (the lead's first baseline): no fight, no stress.
        await run(page, `(() => { __echo.teleport(24.5, 13.5); __echo.setAim(31, 18); __echo.camera(null); })()`);
        await run(page, `__echo.debugStep(1.0, 64)`);
        await bench(page, "calm", snap, report);
        await run(page, `(() => { __echo.game.restart(); __echo.timeOfDay("golden"); })()`);
        await run(page, `__echo.debugStep(0.3, 64)`);
      }
      await stageFight(page);
      await run(page, `(() => { __echo.camera(${js(VIEW)}); __echo.ext.perf.stress({ lights: 16, particles: 3000, x: ${VIEW.x}, y: ${VIEW.y} }); })()`);
      const c = await counts(page);
      console.log(`[perf] ${time} fight frame: ${c}`);
      report[`${time}-counts`] = JSON.parse(c);
      await bench(page, `fight-${time}`, snap, report);
      await run(page, "__echo.ext.perf.stress(null)");
    }
    // CPU: a second of the fight, frame by frame at 60 fps (sim, bots, systems, particles; then build + submit).
    await resize(page, 1280, 720);
    await run(page, `(() => { __echo.camera(null); __echo.hold({ buttons: ${FIRE} }); })()`);
    const cpu = (await run(page, `JSON.stringify(__echo.ext.perf.cpu(120, 1 / 60))`)) as string;
    await run(page, "__echo.hold(null)");
    console.log(`[perf] CPU per frame (ms): ${cpu}`);
    report.cpu = JSON.parse(cpu);
    const json = JSON.stringify(report);
    console.log(`[perf] REPORT ${json}`);
    if (process.env.PERF_REPORT) await Bun.write(process.env.PERF_REPORT, json);
  },
};
