/**
 * atlas-spread (the model atlas, M4.7): every model the game ships, life size on open ground of Dust Valley, in a
 * still world — the clock stepped by hand, Math.random seeded, full resolution, no HUD — so two runs of one build
 * draw the same pixels. Shot before and after a change to the atlas or its shaders and compared with
 * tools/perf-diff.ts:
 *
 *   bun tools/shot.ts atlas-spread <before>   (then the change)   bun tools/shot.ts atlas-spread <after>
 *   bun tools/perf-diff.ts <before> <after> 2
 *
 *  - `moving`: every model upright, its animation under way (the action back, the light on, barrels spun and hot, the
 *    magazine out, a turret turned and its gun raised, wheels turned and steered), a hull in its livery;
 *  - `lying`: every model as it lies on the floor (its rest pose), still;
 *  - `burnt`: the hulls burnt out, their embers glowing (a wreck: no tyres);
 *  - `hands`: what the soldiers' programs draw — a minigun with its pack and chute, legacy guns (the custom parts),
 *    a ported one — beside two real vehicles.
 * Each at play zoom by day and by night, and tile by tile close up by day. The models fill shelves on GROUND, the
 * deepest first; what one stretch of ground cannot hold goes on the next page, shown there after it.
 *
 * ATLAS_SPREAD_COUNT=n: only the first n models (the registry's order: a later run on a build with more models shows
 * the same ones). ATLAS_SPREAD_BENCH=rounds: no stills, but the GPU's time over the entities pass with the first page
 * `moving` on screen at 1080p — at play zoom, and close over the hulls, the models with the most parts — with and
 * without the models' draws (timer queries: the least of the rounds, which a shared GPU only ever adds to, and their
 * median).
 */
import type { Page } from "playwright-core";
import { MODELS } from "../../src/client/looks/models";
import type { ModelDef } from "../../src/client/looks/model-types";
import { DRAW_SCALE } from "../../src/client/rig/space";
import { modelBounds } from "../../src/render/model-atlas";
import { fail, reopen, run, type Scenario } from "./common";
import { hold } from "./effects-kit";
import { hud, show, type Display } from "./looks-kit";
import { frameAt, js, put, recruit, stage } from "./signature-kit";

/** A seeded Math.random (cosmetic effects draw from it): the same stills every run (as tools/scenarios/fxc.ts). */
const SEED_RANDOM = `(() => { let s = 12345; Math.random = () => { s = (s * 1103515245 + 12345) >>> 0; return ((s >>> 8) & 0xffffff) / 16777216; }; })()`;
const FULL_RES = `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); })()`;

/** The open ground a page of the spread takes, and the soldiers' (m). */
const GROUND = { w: 40, h: 10 } as const;
const HANDS = { w: 22, h: 7 } as const;
/** The gap between two models (m), and how every model is turned. */
const GAP = 0.14;
const YAW = 0.25;
/** The views: play zoom, and the close tiles (m of floor up the screen; 16:9). */
const PLAY = 15;
const CLOSE = 3.2;
const ASPECT = 16 / 9;

/** An animation under way: action, light, spin, heat; then uExtra — magazine out, turret, barrel, wheels; steering, embers; livery, scorch. */
const MOVING = { anim: [0.6, 1, 0.9, 0.7], extra: [2, 0.6, 0.15, 1.1, 0.3, 0, 0, 0, 0.22, 0.38, 0.6, 0] } as const;
const BURNT = { anim: [0, 0, 0, 0], extra: [0, 0.6, 0.15, 1.1, 0.3, 0.6, 0, 0, 0.22, 0.38, 0.6, 0.85] } as const;

interface Cell {
  readonly model: ModelDef;
  /** The cell's centre on the floor (m, from its page's corner), and the scale it is drawn at (< 0: an item's). */
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** The shipped models (a scenario's own showcase aside), the first `count` of them. */
const shipped = (count: number): ModelDef[] => MODELS.all.filter((m) => !m.id.startsWith("show-")).slice(0, count);

/**
 * Pages of shelves of models, life size (an item at the soldiers' draw scale, as in a hand), each in a cell that holds
 * it upright and lying; the deepest cells first, so a shelf holds models of a size (ties: the registry's order).
 */
function pagesOf(models: readonly ModelDef[]): Cell[][] {
  const sized = models.map((model) => {
    const b = modelBounds(model);
    const item = model.anchors !== undefined;
    const [sx, sz] = item ? [DRAW_SCALE.xy, DRAW_SCALE.z] : [1, 1];
    const dz = (b.max[2] - b.min[2]) * sz;
    // Lying turns it by its rest pose: the cell holds its height along or across too.
    const a = Math.max((b.max[0] - b.min[0]) * sx, model.rest?.pitch ? dz : 0);
    const c = Math.max((b.max[1] - b.min[1]) * sx, model.rest?.roll ? dz : 0);
    // A tall part leans away from the view's centre.
    const lean = Math.min(0.15 * dz, 0.5);
    const w = Math.abs(Math.cos(YAW)) * a + Math.abs(Math.sin(YAW)) * c + GAP + lean;
    const h = Math.abs(Math.sin(YAW)) * a + Math.abs(Math.cos(YAW)) * c + GAP + lean;
    return { model, w, h, scale: item ? -1 : 1 };
  });
  const order = sized.map((_, i) => i).sort((i, j) => sized[j]!.h - sized[i]!.h || i - j);
  const pages: Cell[][] = [[]];
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const i of order) {
    const { model, w, h, scale } = sized[i]!;
    if (x > 0 && x + w > GROUND.w) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    if (y > 0 && y + h > GROUND.h) {
      pages.push([]);
      y = 0;
    }
    pages[pages.length - 1]!.push({ model, x: x + w / 2, y: y + h / 2, scale });
    x += w;
    shelf = Math.max(shelf, h);
  }
  return pages;
}

/** A model upright in its cell, its bounds' centre over the cell's and its lowest point on the floor. */
function upright(c: Cell, ox: number, oy: number, o: { anim: readonly number[]; extra: readonly number[] }): Display {
  const b = modelBounds(c.model);
  const [sx, sz] = c.scale < 0 ? [DRAW_SCALE.xy, DRAW_SCALE.z] : [1, 1];
  const mx = ((b.min[0] + b.max[0]) / 2) * sx;
  const my = ((b.min[1] + b.max[1]) / 2) * sx;
  const x = ox + c.x - (Math.cos(YAW) * mx - Math.sin(YAW) * my);
  const y = oy + c.y - (Math.sin(YAW) * mx + Math.cos(YAW) * my);
  // (uExtra is twelve numbers for a hull; the looks system hands on what it is given.)
  return { model: c.model.id, x, y, z: -b.min[2] * sz, yaw: YAW, scale: c.scale, shadow: 0.4, anim: [...o.anim], anim2: [...o.extra] } as unknown as Display;
}

const lying = (c: Cell, ox: number, oy: number): Display => ({ model: c.model.id, x: ox + c.x, y: oy + c.y, yaw: YAW, scale: c.scale, lying: true });

/**
 * The corner of a w × h m rectangle of open, level ground with nothing standing on it (and not over `taken`, the
 * rectangles found before), the southernmost; null when the map has none.
 */
async function openGround(page: Page, w: number, h: number, taken: readonly (readonly [number, number, number, number])[]): Promise<[number, number] | null> {
  return (await run(
    page,
    `(() => {
      const g = __scrim.game; const m = g.sim.map; const t = m.tiles;
      const busy = new Uint8Array(m.w * m.h);
      const mark = (x0, y0, x1, y1) => { for (let ty = Math.floor(y0); ty <= Math.floor(y1); ty++) for (let tx = Math.floor(x0); tx <= Math.floor(x1); tx++) if (m.inBounds(tx, ty)) busy[ty * m.w + tx] = 1; };
      for (const o of m.obstacles) mark(o.x - o.r - 1, o.y - o.r - 1, o.x + o.r + 1, o.y + o.r + 1);
      for (const p of m.data.props) mark(p.x - 2, p.y - 2, p.x + 2, p.y + 2);
      for (const e of g.sim.state.entities) mark(e.x - 3, e.y - 3, e.x + 3, e.y + 3);
      for (const [x, y, w, h] of ${js(taken)}) mark(x - 1, y - 1, x + w + 1, y + h + 1);
      for (let ty = m.h - ${h} - 2; ty >= 2; ty--) for (let tx = 2; tx + ${w} < m.w - 2; tx++) {
        let ok = true;
        for (let y = ty - 1; ok && y <= ty + ${h}; y++) for (let x = tx - 1; ok && x <= tx + ${w}; x++) { const i = y * m.w + x; ok = !busy[i] && t.solid[i] === 0 && t.height[i] === 0 && !m.isCovered(x, y); }
        if (ok) return [tx, ty];
      }
      return null;
    })()`,
  )) as [number, number] | null;
}

interface Bench {
  gpu: { medians: Record<string, number> };
}

/** The GPU's time over the entities pass on the frames the camera sees at `views`: with every draw, and without the models'. */
async function bench(page: Page, views: readonly (readonly [string, number, number, number])[], rounds: number): Promise<void> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, FULL_RES);
  const times: Record<string, { all: number[]; rest: number[] }> = {};
  const pass = async (skip: readonly string[] | null): Promise<number> => {
    await run(page, `__scrim.game.renderer.skipEntities = ${skip ? `new Set(${js(skip)})` : "null"}`);
    await run(page, "__scrim.ext.perf.settle(500)");
    const b = JSON.parse((await run(page, "__scrim.ext.perf.bench(120, { detailed: false }).then(JSON.stringify)")) as string) as Bench;
    return b.gpu.medians.entities ?? 0;
  };
  // The driver optimises a new program for seconds, and the GPU clocks up: none of it measured.
  await run(page, `__scrim.camera(${js({ x: views[0]![1], y: views[0]![2], viewHeight: views[0]![3] })})`);
  await run(page, "__scrim.ext.perf.settle(8000)");
  for (let r = 0; r < rounds; r++) {
    for (const [label, x, y, viewHeight] of views) {
      await run(page, `__scrim.camera(${js({ x, y, viewHeight })})`);
      const t = (times[label] ??= { all: [], rest: [] });
      t.all.push(await pass(null));
      t.rest.push(await pass(["model"]));
    }
  }
  await run(page, "__scrim.game.renderer.skipEntities = null");
  const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;
  for (const [label, t] of Object.entries(times)) {
    console.log(`[atlas-spread] ${label}: entities pass least ${Math.min(...t.all).toFixed(3)} ms, median ${median(t.all).toFixed(3)} [${t.all.map((x) => x.toFixed(3)).join(" ")}]`);
    console.log(`[atlas-spread] ${label}: the models' draws least ${(Math.min(...t.all) - Math.min(...t.rest)).toFixed(3)} ms, median ${(median(t.all) - median(t.rest)).toFixed(3)}`);
  }
}

/** What the soldiers' programs draw, and two real vehicles, on their own ground at (x, y). */
async function hands(page: Page, me: number, x: number, y: number): Promise<void> {
  const wield = async (id: number, item: string, model: string | null, dx: number, dy: number, aim: number): Promise<void> => {
    await put(page, id, x + dx, y + dy, aim, item);
    await run(page, `__scrim.ext.looks.wield(${id}, ${js(model)})`);
  };
  await wield(me, "m134", null, 2, 3.2, 0.2);
  await wield(await recruit(page, 1, "Legacy long"), "longshot", "legacy-longshot", 4.2, 4.6, Math.PI);
  await wield(await recruit(page, 0, "Legacy carbine"), "carbine", "legacy-carbine", 3.4, 2.2, -0.6);
  await wield(await recruit(page, 0, "Ported"), "scattergun", null, 5.4, 3.2, 2.4);
  await run(page, `(() => { const s = __scrim.game.sim; s.spawnVehicle("pickup", ${x + 10.5}, ${y + 3.4}, 0.15); s.spawnVehicle("humvee", ${x + 17.5}, ${y + 3.6}, ${Math.PI - 0.1}); })()`);
}

/** The views of `view` m over a page at (ox, oy), `deep` m of it: across, then down. */
function views(ox: number, oy: number, deep: number, view: number): [number, number][] {
  const w = view * ASPECT;
  const out: [number, number][] = [];
  for (let y = 0; y < deep; y += view * 0.96) for (let x = 0; x < GROUND.w; x += w * 0.96) out.push([ox + Math.min(x + w / 2, GROUND.w - w / 2), oy + y + view / 2]);
  return out;
}

export const atlasSpread: Scenario = async (page, snap) => {
  if (((await run(page, "__scrim.game.sim.map.data.def.id")) as string) !== "dust-valley") await reopen(page, "map=dust-valley");
  await run(page, SEED_RANDOM);
  const [me] = await stage(page, { time: "noon", keepBots: 0, ai: false, god: true, fog: false });
  await run(page, `(() => { __scrim.game.sim.removeVehicles(); const w = __scrim.ext.weather; w.lightning(false); w.set({ weather: "clear", weatherIntensity: 0, windStrength: 2 }); w.settle({ wet: 0, puddles: 0, snowCover: 0 }); })()`);
  await run(page, FULL_RES);
  await hud(page, false);

  const models = shipped(Number(process.env.ATLAS_SPREAD_COUNT ?? Infinity));
  const pages = pagesOf(models);
  const at = await openGround(page, GROUND.w, GROUND.h, []);
  const beside = at && (await openGround(page, HANDS.w, HANDS.h, [[...at, GROUND.w, GROUND.h]]));
  if (!at || !beside) return fail(`no ${GROUND.w} × ${GROUND.h} m and ${HANDS.w} × ${HANDS.h} m of open ground on the map`);
  const [ox, oy] = at;
  console.log(`[atlas-spread] ${models.length} models (to "${models[models.length - 1]!.id}") on ${pages.length} page(s) at (${ox}, ${oy}); the soldiers at (${beside[0]}, ${beside[1]})`);
  await hands(page, me!, beside[0], beside[1]);
  await hold(page, 0.5);

  const rounds = Number(process.env.ATLAS_SPREAD_BENCH ?? 0);
  if (rounds > 0) {
    const hulls = pages[0]!.filter((c) => c.model.vehicle);
    await show(page, pages[0]!.map((c) => upright(c, ox, oy, MOVING)));
    await hold(page, 0.1);
    const over: [string, number, number, number] = ["close over the hulls", ox + (hulls[0]?.x ?? 3), oy + (hulls[0]?.y ?? 3), 6];
    await bench(page, [["play zoom", ox + PLAY * ASPECT * 0.5, oy + PLAY / 2, PLAY], over], rounds);
    return;
  }
  for (const time of ["noon", "night"]) {
    await run(page, `__scrim.timeOfDay(${js(time)})`);
    for (const [p, cells] of pages.entries()) {
      const tag = pages.length > 1 ? `-p${p + 1}` : "";
      const deep = Math.max(...cells.map((c) => c.y)) + 1;
      const hulls = cells.filter((c) => c.model.vehicle);
      const states: [string, Display[]][] = [
        ["moving", cells.map((c) => upright(c, ox, oy, MOVING))],
        ["lying", cells.map((c) => lying(c, ox, oy))],
        ["burnt", hulls.map((c) => upright(c, ox, oy, BURNT))],
      ];
      for (const [state, list] of states) {
        if (list.length === 0) continue;
        if (((await show(page, list)) as number) !== list.length) fail(`${state}: not every model is shown`);
        await hold(page, 0.1);
        const wide = state === "burnt" ? [[ox + PLAY * ASPECT * 0.5, oy + PLAY / 2] as [number, number]] : views(ox, oy, deep, PLAY);
        for (const [k, [x, y]] of wide.entries()) await frameAt(page, snap, `${time}${tag}-${state}-play${k + 1}`, [x, y, PLAY]);
        if (time !== "noon" || state === "burnt") continue;
        for (const [k, [x, y]] of views(ox, oy, deep, CLOSE).entries()) await frameAt(page, snap, `${time}${tag}-${state}-close${String(k + 1).padStart(2, "0")}`, [x, y, CLOSE]);
      }
    }
    await show(page, null);
    await frameAt(page, snap, `${time}-hands`, [beside[0] + 10, beside[1] + 3.5, 8]);
    await frameAt(page, snap, `${time}-hands-close`, [beside[0] + 3.8, beside[1] + 3.4, CLOSE + 1]);
  }
  await run(page, "__scrim.camera(null)");
};
