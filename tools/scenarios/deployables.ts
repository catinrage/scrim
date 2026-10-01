/**
 * The deployables' scenario (ROADMAP Phase 5: mines, tripwires, satchels,
 * flares), on Dust Yard:
 *
 * - `hand-*`: each item in a soldier's hand (a row of them, close up);
 * - `lying-*`: each deployed — an AP mine and an AT plate in the dirt (their
 *   team's rings), a tripwire on a wall, a satchel lying there blinking, a
 *   flare burning — at golden hour and as an enemy who found them sees them;
 * - `wire-*`: a tripwire's beam across the west exit's corridor by day, at
 *   night, in a smoke cloud and in mist; the dot on the far wall;
 * - `pop-*`: an AP mine set off by an enemy walking in — the pop, the leap, the
 *   burst in the air and what it leaves; `claymore-*`: a tripwire tripped;
 * - `satchel-*`: two satchels thrown and set off by the detonator;
 * - `flare-*`: a flare thrown at night — in the air, burning, the enemy in its
 *   light spotted — and by day.
 *
 * DEP_ONLY="hand,wire" runs only those parts (iteration).
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { hold, js, warmUp } from "./effects-kit";
import { weatherNow } from "./weather";

type Snap = (name: string) => Promise<void>;

const ONLY = (process.env.DEP_ONLY ?? "").split(",").filter(Boolean);
const part = (name: string): boolean => ONLY.length === 0 || ONLY.includes(name);

/** Bots still, the player spared, fog of war as asked, the hour. */
async function stage(page: Page, time: string | number, fog = false): Promise<void> {
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: ${fog} }); g.applySettings(); __scrim.timeOfDay(${js(time)}); })()`);
}

const pin = (page: Page, x: number, y: number, viewHeight: number): Promise<unknown> => run(page, `__scrim.camera(${js({ x, y, viewHeight })})`);
const me = async (page: Page): Promise<number> => (await run(page, "__scrim.game.localId")) as number;
const bot = async (page: Page, team: number, name: string): Promise<number> => (await run(page, `__scrim.game.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true, primary: "carbine" }).id`)) as number;
const put = (page: Page, id: number, x: number, y: number, aim: number): Promise<unknown> =>
  run(page, `(() => { __scrim.teleport(${x}, ${y}, ${id}); const s = __scrim.game.sim.soldier(${id}); s.aim = ${aim}; s.vx = 0; s.vy = 0; })()`);
const clearAll = (page: Page): Promise<unknown> => run(page, "__scrim.ext.deployables.clear()");

/** Walk soldier `id` by (dx, dy) a tick, tick by tick, until something goes off or `max` s pass; then render. */
const walkUntilBoom = (page: Page, id: number, dx: number, dy: number, max: number): Promise<unknown> =>
  run(
    page,
    `(() => { const g = __scrim.game; const n0 = __scrim.ext.effects.stats().events.explode || 0;
      for (let t = 0; t < ${max}; t += 1 / 64) { const s = g.sim.soldier(${id}); if (s && s.alive) { s.x += ${dx}; s.y += ${dy}; }
        g.advance(1 / 64, false); if ((__scrim.ext.effects.stats().events.explode || 0) > n0) break; }
      g.render(); })()`,
  );

/** Every item in a soldier's hand: the player and four bots in a row facing south, close up. */
async function hand(page: Page, snap: Snap): Promise<void> {
  await stage(page, "golden");
  const ids = [await me(page)];
  for (let i = 0; i < 4; i++) ids.push(await bot(page, 0, `H${i}`));
  const items = ["ap-mine", "at-mine", "tripwire", "satchel", "flare"];
  for (let i = 0; i < items.length; i++) {
    await put(page, ids[i]!, 13.5 + i * 1.1, 19.5, Math.PI / 2);
    await run(page, `void __scrim.arm(${js(items[i])}, {}, ${ids[i]})`);
  }
  await pin(page, 15.7, 19.9, 3.4);
  await warmUp(page);
  await hold(page, 0.3);
  await snap("hand-row");
  await pin(page, 14.05, 19.9, 1.9);
  await hold(page, 0.05);
  await snap("hand-mines");
  await pin(page, 17.35, 19.9, 1.9);
  await hold(page, 0.05);
  await snap("hand-satchel-flare");
  for (const id of ids.slice(1)) await run(page, `__scrim.game.sim.removeSoldier(${id})`);
}

/** Planting an AP mine: down on one knee, the dirt scraped over it, the channel bar; then it lies there, ringed. */
async function plant(page: Page, snap: Snap): Promise<void> {
  await stage(page, "golden");
  const p = await me(page);
  await put(page, p, 15.5, 20.5, 0);
  await run(page, `void __scrim.arm("ap-mine")`);
  await pin(page, 16.2, 20.5, 3.2);
  await warmUp(page);
  await hold(page, 0.8, { aimAngle: 0, aimDist: 1.4, buttons: 1 });
  await snap("plant-kneeling");
  await hold(page, 0.9, { aimAngle: 0, aimDist: 1.4, buttons: 1 });
  await hold(page, 0.4, { aimAngle: 0, aimDist: 1.4, buttons: 0 });
  await snap("plant-down");
  await hold(page, 2.5);
  await snap("plant-armed");
  // Another up in hand right there: the marker goes red, the HUD says why, the press is refused.
  await run(page, `void __scrim.arm("ap-mine")`);
  await hold(page, 0.3, { aimAngle: 0.3, aimDist: 1.4, buttons: 1 });
  await hold(page, 0.1, { aimAngle: 0.3, aimDist: 1.4, buttons: 0 });
  await snap("plant-too-close");
  await put(page, p, 13.2, 20.5, 0);
  await hold(page, 0.2, { aimAngle: 0, aimDist: 1.4, buttons: 0 });
  await snap("plant-marker");
  await clearAll(page);
}

/** Everything deployed, in a row by the L wall; as its team sees it and as an enemy who found it does. */
async function lying(page: Page, snap: Snap): Promise<void> {
  await stage(page, "golden");
  const p = await me(page);
  await put(page, p, 22.5, 14.5, -Math.PI / 2);
  await run(page, `__scrim.ext.deployables.plant("ap-mine", 21, 12.4, { angle: 0.4 })`);
  await run(page, `__scrim.ext.deployables.plant("at-mine", 22.6, 12.4, { angle: 1.1 })`);
  await run(page, `__scrim.ext.deployables.wall("tripwire", 21, 11.4, Math.PI)`);
  // A satchel dropped at the feet, and a flare thrown a little way.
  await run(page, `void __scrim.arm("satchel")`);
  await hold(page, 0.5, { aimAngle: 0, aimDist: 1.6, buttons: 1 });
  await hold(page, 1.2, { aimAngle: 0, aimDist: 1.6, buttons: 0 });
  await run(page, `void __scrim.arm("flare")`);
  await hold(page, 0.5, { aimAngle: -0.35, aimDist: 3.2, buttons: 1 });
  await hold(page, 2.5, { aimAngle: -0.35, aimDist: 3.2, buttons: 0 });
  await put(page, p, 26, 15.5, -Math.PI / 2);
  await pin(page, 23, 12.6, 4.2);
  await hold(page, 0.2);
  await snap("lying-own");
  await pin(page, 21.8, 12.4, 1.8);
  await hold(page, 0.05);
  await snap("lying-mines-close");
  await stage(page, "night");
  await pin(page, 23, 12.6, 4.2);
  await hold(page, 0.1);
  await snap("lying-own-night");
  await clearAll(page);
}

/** A tripwire across the west exit's corridor (4 m): by day, at night, in smoke, in mist. */
async function wire(page: Page, snap: Snap): Promise<void> {
  await stage(page, "noon");
  const p = await me(page);
  await put(page, p, 3.5, 22.5, Math.PI / 2);
  const id = (await run(page, `__scrim.ext.deployables.wall("tripwire", 5.4, 25.5, 0)`)) as number;
  const m = JSON.parse((await run(page, `JSON.stringify(__scrim.ext.deployables.list().find((x) => x.id === ${id}))`)) as string) as { beam: number };
  console.log(`[dep] tripwire beam ${m.beam.toFixed(2)} m`);
  if (m.beam < 3.5 || m.beam > 4.1) fail(`the tripwire's beam should cross the 4 m corridor (got ${m.beam})`);
  await pin(page, 4, 25.3, 5.5);
  await warmUp(page);
  await hold(page, 0.2);
  await snap("wire-day");
  await stage(page, "night");
  await hold(page, 0.1);
  await snap("wire-night");
  await pin(page, 4, 25.5, 2.4);
  await hold(page, 0.05);
  await snap("wire-night-close");
  await pin(page, 4, 25.3, 5.5);
  await run(page, `__scrim.ext.areas.add({ x: 3.6, y: 26, age: 4 })`);
  await hold(page, 0.2);
  await snap("wire-smoke-night");
  await stage(page, "golden");
  await hold(page, 0.1);
  await snap("wire-smoke-day");
  await run(page, `__scrim.ext.areas.clear()`);
  await weatherNow(page, "mist", { intensity: 0.9 });
  await stage(page, 19.6);
  await hold(page, 0.2);
  await snap("wire-mist");
  await weatherNow(page, "clear");
  // Tripped: an enemy walks through the beam.
  await stage(page, "golden");
  const e = await bot(page, 1, "Walker");
  await put(page, e, 3.5, 28.5, -Math.PI / 2);
  await hold(page, 0.1);
  await walkUntilBoom(page, e, 0, -0.06, 3);
  await hold(page, 2 / 64);
  await snap("claymore-burst");
  await hold(page, 0.4);
  await snap("claymore-after");
  await hold(page, 2);
  await snap("claymore-scorch");
  await run(page, `__scrim.game.sim.removeSoldier(${e})`);
  await clearAll(page);
}

/** Walk soldier `id` by (dx, dy) a tick until `cond` (page JS) holds or `max` s pass; then render. */
const walkUntil = (page: Page, id: number, dx: number, dy: number, cond: string, max: number): Promise<unknown> =>
  run(
    page,
    `(() => { const g = __scrim.game;
      for (let t = 0; t < ${max}; t += 1 / 64) { const s = g.sim.soldier(${id}); if (s && s.alive) { s.x += ${dx}; s.y += ${dy}; }
        g.advance(1 / 64, false); if (${cond}) break; }
      g.render(); })()`,
  );

const booms = (page: Page): Promise<number> => run(page, "__scrim.ext.effects.stats().events.explode || 0") as Promise<number>;

/** An AP mine set off by an enemy walking in: the pop out of the dirt, the leap, the burst at waist height, what it leaves. */
async function pop(page: Page, snap: Snap): Promise<void> {
  await stage(page, "golden");
  const p = await me(page);
  await put(page, p, 27.5, 21.5, Math.PI);
  await run(page, `__scrim.ext.deployables.plant("ap-mine", 22.5, 20.5, { angle: 0.6 })`);
  const e = await bot(page, 1, "Scout");
  await put(page, e, 18.8, 20.6, 0);
  await pin(page, 22.3, 20.6, 6.5);
  await hold(page, 0.2);
  await snap("pop-before");
  const pops = (await run(page, "__scrim.ext.deployables.stats().pops")) as number;
  await walkUntil(page, e, 0.07, 0, `__scrim.ext.deployables.stats().pops > ${pops}`, 4);
  await hold(page, 6 / 64);
  await snap("pop-leap");
  const n = await booms(page);
  await run(page, `(() => { const g = __scrim.game; for (let t = 0; t < 1 && (__scrim.ext.effects.stats().events.explode || 0) <= ${n}; t += 1 / 64) g.advance(1 / 64, false); g.render(); })()`);
  await hold(page, 1 / 64);
  await snap("pop-burst");
  await hold(page, 0.5);
  await snap("pop-after");
  await hold(page, 2.5);
  await snap("pop-scorch");
  await run(page, `__scrim.game.sim.removeSoldier(${e})`);
  await clearAll(page);
}

/** Two satchels thrown by the sandbags, an enemy walking past, the detonator (V): the blast and what it leaves. */
async function satchel(page: Page, snap: Snap): Promise<void> {
  await stage(page, "golden");
  const p = await me(page);
  await put(page, p, 28.5, 24.5, 0);
  await run(page, `void __scrim.arm("satchel")`);
  await hold(page, 0.4, { aimAngle: -0.12, aimDist: 5.5, buttons: 1 });
  await hold(page, 0.9, { aimAngle: -0.12, aimDist: 5.5, buttons: 0 });
  await hold(page, 0.4, { aimAngle: 0.18, aimDist: 7, buttons: 1 });
  await hold(page, 1.5, { aimAngle: 0.18, aimDist: 7, buttons: 0 });
  await pin(page, 33.5, 24.6, 5);
  await hold(page, 0.1);
  await snap("satchel-lying");
  await pin(page, 33.8, 24, 1.8);
  await hold(page, 0.05);
  await snap("satchel-close");
  const e = await bot(page, 1, "Patrol");
  await put(page, e, 36, 22.8, Math.PI);
  await pin(page, 33.5, 24.2, 11);
  await hold(page, 0.2);
  const n = await booms(page);
  await hold(page, 1 / 64, { buttons: 4096 });
  await run(page, `(() => { const g = __scrim.game; for (let t = 0; t < 0.5 && (__scrim.ext.effects.stats().events.explode || 0) <= ${n}; t += 1 / 64) g.advance(1 / 64, false); g.render(); })()`);
  await hold(page, 2 / 64);
  await snap("satchel-blast");
  await hold(page, 0.7);
  await snap("satchel-after");
  await hold(page, 3);
  await snap("satchel-scorch");
  await run(page, `__scrim.game.sim.removeSoldier(${e})`);
}

/** A flare thrown at night: in the air, burning where it lands, lighting the yard, an enemy in its light spotted; by day. */
async function flare(page: Page, snap: Snap): Promise<void> {
  await stage(page, "night", true);
  const p = await me(page);
  await put(page, p, 12.5, 16.5, 0);
  const e = await bot(page, 1, "Lurker");
  await put(page, e, 23.2, 16.9, Math.PI);
  await run(page, `void __scrim.arm("flare")`);
  await pin(page, 17, 16.5, 9);
  await hold(page, 0.45, { aimAngle: 0, aimDist: 7, buttons: 1 });
  await hold(page, 0.3, { aimAngle: 0, aimDist: 7, buttons: 0 });
  await snap("flare-flight");
  await hold(page, 2, { aimAngle: 0, aimDist: 7, buttons: 0 });
  await snap("flare-burning");
  await run(page, `__scrim.ext.deployables.stats()`);
  const spotted = (await run(page, `(__scrim.game.sim.soldier(${e}).status.find((x) => x.id === "spotted") || { amount: 0 }).amount`)) as number;
  console.log(`[dep] the enemy in the flare's light: spotted ${spotted}`);
  if (spotted <= 0) fail("the enemy standing in the flare's light at night was not spotted");
  const f = JSON.parse((await run(page, `JSON.stringify(__scrim.ext.areas.list().find((a) => a.def === "flare"))`)) as string) as { originX: number; originY: number };
  await pin(page, f.originX, f.originY, 1.6);
  await hold(page, 0.05);
  await snap("flare-close");
  await pin(page, 18, 16.5, 16);
  await hold(page, 6);
  await snap("flare-yard");
  await stage(page, "golden", true);
  await pin(page, 18, 16.5, 7);
  await hold(page, 0.1);
  await snap("flare-day");
  await run(page, `__scrim.game.sim.removeSoldier(${e})`);
}

interface Bench {
  gpu: { medians: Record<string, number>; median: number } | null;
}

/**
 * What the deployables cost the GPU: a night yard in a light mist at play zoom — two AP mines, two AT plates, two
 * tripwires with their beams through the haze, two satchels blinking and a flare burning — timed with them and
 * without, rounds alternating (DEP_PERF_ROUNDS, 4); the medians of each pass logged.
 */
async function perf(page: Page, snap: Snap): Promise<void> {
  await stage(page, "night");
  await weatherNow(page, "mist", { intensity: 0.5 });
  await stage(page, "night");
  const p = await me(page);
  await put(page, p, 21.5, 16.5, 0);
  await pin(page, 22, 17, 15);
  const place = async (): Promise<void> => {
    await run(page, `(() => { const d = __scrim.ext.deployables;
      d.plant("ap-mine", 18.5, 19.5); d.plant("ap-mine", 25.5, 20.5); d.plant("at-mine", 16.5, 14.5); d.plant("at-mine", 28.5, 14.5);
      d.wall("tripwire", 21, 11.4, Math.PI); d.wall("tripwire", 5.4, 25.5, 0); })()`);
    await run(page, `void __scrim.arm("satchel")`);
    for (const a of [0.3, -0.4]) {
      await hold(page, 0.3, { aimAngle: a, aimDist: 5, buttons: 1 });
      await hold(page, 0.9, { aimAngle: a, aimDist: 5, buttons: 0 });
    }
    await run(page, `void __scrim.arm("flare")`);
    await hold(page, 0.45, { aimAngle: 1.2, aimDist: 4, buttons: 1 });
    await hold(page, 2.5, { aimAngle: 1.2, aimDist: 4, buttons: 0 });
    await run(page, `void __scrim.arm("carbine")`);
  };
  const clear = async (): Promise<void> => {
    await run(page, `(() => { __scrim.ext.deployables.clear(); __scrim.ext.areas.clear("flare");
      const w = __scrim.game.sim.world; for (const e of [...__scrim.game.sim.state.entities]) if (e.kind === "projectile") w.remove(e, "removed"); })()`);
  };
  await place();
  await snap("perf-scene");
  await run(page, "__scrim.ext.perf.settle(3000)");
  const rounds = Number(process.env.DEP_PERF_ROUNDS ?? 4);
  const out: Record<string, Record<string, number[]>> = { with: {}, without: {} };
  for (let r = 0; r < rounds; r++) {
    for (const on of [true, false]) {
      if (on) await place();
      else await clear();
      const b = JSON.parse((await run(page, "__scrim.ext.perf.bench(120).then(JSON.stringify)")) as string) as Bench;
      if (!b.gpu) {
        console.log("[dep] no GPU timer: nothing to measure");
        return;
      }
      const key = on ? "with" : "without";
      for (const [pass, ms] of Object.entries({ ...b.gpu.medians, total: b.gpu.median })) (out[key]![pass] ??= []).push(ms);
    }
  }
  const med = (xs: number[]): number => Math.round(([...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0) * 1000) / 1000;
  const row = (k: string) => Object.fromEntries(Object.entries(out[k]!).map(([pass, v]) => [pass, med(v)]));
  console.log(`[dep] GPU ms with the deployables: ${JSON.stringify(row("with"))}`);
  console.log(`[dep] GPU ms without:            ${JSON.stringify(row("without"))}`);
  await weatherNow(page, "clear");
}

export const DEPLOYABLES_SCENARIOS: Scenarios = {
  "deployables-perf": perf,
  async deployables(page, snap) {
    await run(page, "__scrim.ext.effects.stats()");
    if (part("hand")) await hand(page, snap);
    if (part("plant")) await plant(page, snap);
    if (part("lying")) await lying(page, snap);
    if (part("wire")) await wire(page, snap);
    if (part("pop")) await pop(page, snap);
    if (part("satchel")) await satchel(page, snap);
    if (part("flare")) await flare(page, snap);
    await run(page, "__scrim.camera(null)");
  },
};
