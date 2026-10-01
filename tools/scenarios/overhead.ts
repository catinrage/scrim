/**
 * The overhead round's scenarios (docs/tracks/overhead.md): what hangs overhead — palm crowns, awnings, roofs — covers
 * what flies under it (tracers, muzzle flashes, sparks, blood mist, grenades), and every roof that stops the rain or
 * throws a shadow shows as a faint layer.
 *
 * - `overhead` (Dust Yard): a tracer under the palm on the square (and the blood mist of the soldier it hits there, a
 *   muzzle flash under the crown), a tracer down the arcade under its roof; the arcade and its awnings at clear noon,
 *   at golden hour, in rain at night and in snow, a soldier under the roof and the player under it (the cut-away);
 *   smoke round the palm and in the arcade, by day and at night.
 * - `overhead-valley` (Dust Valley): the checkpoint's canopy, the market row's colonnade and awnings, the bazaar's
 *   hall, the village stalls and the tunnel, at clear noon, in rain at night and in snow.
 * - `overhead-perf`: the GPU passes (timer queries) over the arcade and over the town, with the overhead layer on and
 *   off (`__scrim.ext.overhead.enabled(false)`: roofs hidden, everything drawn in the old order), golden hour and a
 *   rainy night, at 1920×1080.
 *
 * OVERHEAD_ONLY=tracer,yard,smoke (Dust Yard) or checkpoint,market,bazaar,stalls,plaza-stalls,tunnel (Dust Valley)
 * shoots just those.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, warmUp, type Scenarios } from "./common";
import { arm, fireShots, hold, js } from "./effects-kit";
import { smokeAt } from "./feedback-kit";
import { frameAt, put, stage } from "./signature-kit";
import { weatherNow, type Preset } from "./weather";

type Snap = (name: string) => Promise<void>;
type View = [number, number, number];

const wanted = (part: string): boolean => {
  const only = process.env.OVERHEAD_ONLY;
  return !only || only.split(",").includes(part);
};

/** The frames each place gets: the hour, the weather. */
const LOOKS: readonly { name: string; time: string; weather: Preset }[] = [
  { name: "noon", time: "noon", weather: "clear" },
  { name: "golden", time: "golden", weather: "clear" },
  { name: "night-rain", time: "night", weather: "rain" },
  { name: "snow", time: "noon", weather: "snow" },
];

/** The first palm of the map within 1 m of (x, y): its base and where its crown sits (glsl/palm.ts palmLean). */
async function palmAt(page: Page, x: number, y: number): Promise<{ x: number; y: number; cx: number; cy: number }> {
  return (await run(
    page,
    `(() => { const p = __scrim.game.sim.map.data.props.find((q) => q.kind === "palm" && Math.hypot(q.x - ${x}, q.y - ${y}) < 1);
      const f = (v) => v - Math.floor(v); const a = f(p.seed * 7.13) * Math.PI * 2; const r = 0.3 + 0.45 * f(p.seed * 3.31);
      return { x: p.x, y: p.y, cx: p.x + Math.cos(a) * r, cy: p.y + Math.sin(a) * r }; })()`,
  )) as { x: number; y: number; cx: number; cy: number };
}

/** Step one 60 fps frame at the page's slow motion, render it and save it. */
async function frame(page: Page, snap: Snap, label: string): Promise<void> {
  await run(page, "__scrim.game.advance(1 / 60)");
  await run(page, "__scrim.game.render()");
  await snap(label);
}

/** One round from where the player stands at the aim point, at 0.25×, `frames` frames of its flight saved. */
async function tracerFrames(page: Page, snap: Snap, tag: string, frames: number, skip = 0): Promise<void> {
  await run(page, "__scrim.slowMotion(1)");
  await run(page, "__scrim.debugStep(0.6)");
  await run(page, "__scrim.slowMotion(0.25)");
  await fireShots(page, 1);
  for (let i = 0; i < skip; i++) await run(page, "__scrim.game.advance(1 / 60)");
  for (let i = 1; i <= frames; i++) await frame(page, snap, `${tag}-f${i}`);
  await run(page, "__scrim.slowMotion(1)");
}

/** Dust Yard's palm on the square: a tracer under its crown, the soldier it hits standing under it, a flash under it. */
async function palmTracer(page: Page, snap: Snap, me: number, viper: number): Promise<void> {
  const palm = await palmAt(page, 28.5, 16.5);
  // The line runs under the crown, 0.9 m off the trunk on the side the crown leans to.
  const side = palm.cy >= palm.y ? 1 : -1;
  const y = palm.y + side * 0.9;
  console.log(`[overhead] palm at ${palm.x.toFixed(2)}, ${palm.y.toFixed(2)}, crown over ${palm.cx.toFixed(2)}, ${palm.cy.toFixed(2)}; the line at y ${y.toFixed(2)}`);
  await run(page, `__scrim.timeOfDay("noon")`);
  await put(page, me, palm.x - 6.5, y, 0);
  await put(page, viper, palm.x + 1.6, y, Math.PI);
  await run(page, `(() => { const v = __scrim.game.sim.soldier(${viper}); v.hp = 5000; })()`);
  await run(page, `__scrim.setAim(${palm.x + 1.6}, ${y})`);
  await run(page, `__scrim.camera(${js({ x: palm.cx - 1.2, y: palm.cy, viewHeight: 8 })})`);
  await warmUp(page);
  await snap("palm-before");
  await tracerFrames(page, snap, "palm-tracer", 7);
  await hold(page, 0.05);
  await snap("palm-blood");
  // The muzzle flash under the crown: the shooter stands under it, firing out.
  await put(page, me, palm.x - 0.9, y, 0);
  await run(page, `__scrim.setAim(${palm.x + 8}, ${y})`);
  await run(page, "__scrim.debugStep(0.6)");
  await fireShots(page, 1);
  await snap("palm-flash");
  await run(page, "__scrim.camera(null)");
}

/** A round down Dust Yard's arcade under its roof, at noon and at night. */
async function arcadeTracer(page: Page, snap: Snap, me: number, viper: number): Promise<void> {
  for (const time of ["noon", "night"]) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    await put(page, me, 19.5, 7.5, 0);
    await put(page, viper, 33.5, 7.5, Math.PI);
    await run(page, `(() => { const v = __scrim.game.sim.soldier(${viper}); v.hp = 5000; })()`);
    await run(page, "__scrim.setAim(33.5, 7.5)");
    await run(page, `__scrim.camera(${js({ x: 26.5, y: 7.5, viewHeight: 9 })})`);
    await run(page, "__scrim.debugStep(0.8)");
    await snap(`arcade-${time}-before`);
    await tracerFrames(page, snap, `arcade-${time}-tracer`, 5, 2);
  }
  await run(page, "__scrim.camera(null)");
}

/** Dust Yard's arcade and its awnings in each look: wide, close, and with the player under the roof. */
async function yardLooks(page: Page, snap: Snap, me: number, viper: number): Promise<void> {
  const wide: View = [31, 8.5, 15];
  const close: View = [26.5, 8.8, 7.5];
  await put(page, viper, 29.5, 6.5, Math.PI / 2);
  await put(page, me, 27.5, 12.5, -Math.PI / 2);
  await run(page, "__scrim.setAim(27.5, 7)");
  for (const look of LOOKS) {
    await run(page, `__scrim.timeOfDay(${js(look.time)})`);
    await weatherNow(page, look.weather);
    await frameAt(page, snap, `yard-${look.name}`, wide);
    await frameAt(page, snap, `yard-${look.name}-close`, close);
  }
  // The player under the roof: the cut-away round them, the soldier beside them readable.
  await run(page, `__scrim.timeOfDay("noon")`);
  await weatherNow(page, "clear");
  await put(page, me, 27.5, 6.5, 0);
  await run(page, "__scrim.setAim(34, 6.5)");
  await hold(page, 0.3);
  await frameAt(page, snap, "yard-under", null);
  await run(page, `__scrim.timeOfDay("night")`);
  await weatherNow(page, "rain");
  await frameAt(page, snap, "yard-under-night-rain", null);
  await weatherNow(page, "clear");
}

/** Smoke under the canopies: a cloud round the palm (its crown over the smoke) and one in the arcade (the roof over it). */
async function smokeUnder(page: Page, snap: Snap, me: number): Promise<void> {
  await put(page, me, 24.5, 12.5, 0);
  await run(page, "__scrim.setAim(30, 10)");
  const palm = await palmAt(page, 28.5, 16.5);
  await smokeAt(page, palm.x + 0.5, palm.y + 0.3);
  await smokeAt(page, 36.5, 6.5);
  for (const time of ["noon", "night"]) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    await hold(page, 0.4);
    await frameAt(page, snap, `smoke-palm-${time}`, [palm.x, palm.y, 11]);
    await frameAt(page, snap, `smoke-arcade-${time}`, [35, 7.5, 11]);
  }
  await run(page, "__scrim.camera(null)");
}

/** Dust Valley's covered places: where the player stands, and the frame. */
const VALLEY_SPOTS: readonly { name: string; me: [number, number]; view: View }[] = [
  { name: "checkpoint", me: [62.5, 66.5], view: [67, 66.5, 16] },
  { name: "market", me: [136.5, 70.5], view: [136.5, 73, 13] },
  { name: "bazaar", me: [139.5, 62.5], view: [139, 55, 15] },
  { name: "stalls", me: [158.5, 26.5], view: [162.5, 26.5, 10] },
  { name: "plaza-stalls", me: [158.5, 73.5], view: [162.5, 75.5, 9] },
  { name: "tunnel", me: [166.5, 92.5], view: [168, 88, 14] },
];

async function valleyLooks(page: Page, snap: Snap): Promise<void> {
  const id = await run(page, `__scrim.game.sim.map.data.def.id`);
  if (id !== "dust-valley") await reopen(page, "map=dust-valley");
  const [me] = await stage(page, { time: "noon", keepBots: 0, ai: false, god: true, fog: true });
  await run(page, "__scrim.ext.weather.lightning(false)");
  for (const look of LOOKS.filter((l) => l.name !== "golden")) {
    await run(page, `__scrim.timeOfDay(${js(look.time)})`);
    await weatherNow(page, look.weather);
    for (const s of VALLEY_SPOTS) {
      if (!wanted(s.name)) continue;
      await put(page, me!, s.me[0], s.me[1], 0);
      await run(page, `__scrim.setAim(${s.view[0]}, ${s.view[1]})`);
      await hold(page, 0.2);
      await frameAt(page, snap, `${s.name}-${look.name}`, s.view);
    }
  }
  await run(page, "__scrim.camera(null)");
}

interface Bench {
  gpu: { median: number; medians: Record<string, number>; details: Record<string, number> } | null;
}

const bench = async (page: Page, detailed: boolean): Promise<Bench> =>
  JSON.parse((await run(page, `__scrim.ext.perf.bench(120, { detailed: ${detailed} }).then(JSON.stringify)`)) as string) as Bench;

/**
 * GPU passes at a view (medians of 120 frames, the best of three rounds) with the overhead layer on and off, then
 * each overhead look's own time (a detailed run: every entity draw timed alone).
 */
async function perfAt(page: Page, label: string): Promise<void> {
  const rows: Record<string, Record<string, number>> = {};
  for (let round = 0; round < 3; round++) {
    for (const on of [true, false]) {
      await run(page, `__scrim.ext.overhead.enabled(${on})`);
      await run(page, "__scrim.game.render()");
      const b = await bench(page, false);
      if (!b.gpu) {
        fail("overhead-perf: no GPU timer queries");
        return;
      }
      const row = (rows[on ? "on" : "off"] ??= {});
      const add = (k: string, v: number) => (row[k] = Math.min(row[k] ?? Infinity, v));
      add("total", b.gpu.median);
      for (const [pass, ms] of Object.entries(b.gpu.medians)) add(pass, ms);
    }
  }
  await run(page, "__scrim.ext.overhead.enabled(true)");
  const d = await bench(page, true);
  const looks = Object.entries(d.gpu?.details ?? {}).filter(([k]) => /palm|roof|awning|lamp/.test(k));
  for (const [key, row] of Object.entries(rows)) {
    console.log(`[overhead] perf ${label} ${key}: ${Object.entries(row).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(" · ")}`);
  }
  console.log(`[overhead] perf ${label} looks: ${looks.map(([k, v]) => `${k} ${v.toFixed(3)}`).join(" · ")}`);
  const stats = await run(page, "JSON.stringify(__scrim.ext.overhead.stats())");
  console.log(`[overhead] perf ${label} roofs: ${stats}`);
}

export const OVERHEAD_SCENARIOS: Scenarios = {
  async overhead(page, snap) {
    const [me, viper] = await stage(page, { time: "noon", keepBots: 1, ai: false, god: true, fog: true });
    await run(page, "__scrim.ext.weather.lightning(false)");
    await arm(page, "carbine");
    if (wanted("tracer")) {
      await palmTracer(page, snap, me!, viper!);
      await arcadeTracer(page, snap, me!, viper!);
    }
    if (wanted("yard")) await yardLooks(page, snap, me!, viper!);
    if (wanted("smoke")) await smokeUnder(page, snap, me!);
  },

  async "overhead-valley"(page, snap) {
    await valleyLooks(page, snap);
  },

  async "overhead-perf"(page) {
    const [me] = await stage(page, { time: "golden", keepBots: 0, ai: false, god: true, fog: true });
    await run(page, "__scrim.ext.weather.lightning(false)");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); })()`);
    await put(page, me!, 27.5, 7.5, 0);
    await run(page, "__scrim.setAim(34, 7.5)");
    await run(page, `__scrim.camera(${js({ x: 29, y: 10, viewHeight: 15 })})`);
    await warmUp(page);
    await run(page, "__scrim.ext.perf.settle(5000)");
    await perfAt(page, "arcade golden");
    await run(page, `__scrim.timeOfDay("night")`);
    await weatherNow(page, "rain");
    await perfAt(page, "arcade night rain");
    await weatherNow(page, "clear");
    await reopen(page, "map=dust-valley");
    const [me2] = await stage(page, { time: "golden", keepBots: 0, ai: false, god: true, fog: true });
    await put(page, me2!, 139.5, 62.5, 0);
    await run(page, "__scrim.setAim(139, 55)");
    await run(page, `__scrim.camera(${js({ x: 139, y: 62, viewHeight: 15 })})`);
    await warmUp(page);
    await run(page, "__scrim.ext.perf.settle(4000)");
    await perfAt(page, "town golden");
    await put(page, me2!, 22.5, 60.5, 0);
    await run(page, "__scrim.setAim(30, 67)");
    await run(page, `__scrim.camera(${js({ x: 25, y: 63, viewHeight: 15 })})`);
    await perfAt(page, "base (no roof) golden");
  },
};
