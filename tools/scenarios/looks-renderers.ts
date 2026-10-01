/**
 * The entity renderers' scenarios (foundation P7c), on Dust Yard with the bots gone and the fog of war on:
 *
 *  - renderers: what the entity renderers draw, each moment at noon, golden hour and night (the sim paused while
 *    the hour changes and the eye adapts; the player's flashlight on the scene by night): the range's dummies (one
 *    wobbling from three rounds, one falling, then down), the spawn's racks with their guns (then one taken),
 *    weapons dropped on the floor (close up and at play zoom), and grenades — an HE in flight, at its first bounce,
 *    rolling and at rest, a flashbang in flight and at rest, a smoke grenade rolling and its canister as the cloud
 *    starts — then all of it at play zoom. Their fuses are held back so they rest.
 *  - renderers-perf: the entities pass with a floor of sixteen grenades at rest and ten dropped guns, at 1080p close
 *    up (5 m) and at play zoom (15 m), benched with GPU timer queries (docs/tracks/perf.md): the pass whole, and
 *    without the `model` and `grenade` shaders (skipEntities) — what the grenades and guns cost is the difference —,
 *    RENDERERS_PERF_ROUNDS rounds (default 5), medians and minima.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenario } from "./common";
import { FIRE, hold, stepUntil } from "./effects-kit";
import { look } from "./looks-kit";
import { js, place, warmUp, type Weapon } from "./soldier-kit";
import { stage } from "./signature-kit";

type Snap = (name: string) => Promise<void>;

const TIMES = ["noon", "golden", "night"] as const;
/** Real seconds the paused client runs after the hour changes: the eye adapts (systems/sky.ts, 1.5/s to the dark). */
const ADAPT_FRAMES = 90;
/** The spawn's racks (Dust Yard, west wall: carbine, longshot, scattergun) and where the player stands at them (E's reach). */
const RACKS = { x: 1.5, y: 16.5, stand: { x: 2.6, y: 16.5 } } as const;
/** The range's open earth between the 20 m and 35 m dummies: weapons on the floor, and grenades thrown east from YARD. */
const FLOOR = { x: 30.5, y: 38.9 } as const;
const YARD = { x: 27.5, y: 40.5 } as const;
/** Grenades in the world (page JS). */
const PROJECTILES = `__scrim.game.sim.state.entities.filter((e) => e.kind === "projectile")`;

/** The local player's id. */
const me = async (page: Page): Promise<number> => (await run(page, `__scrim.game.localId`)) as number;

/**
 * The frame at `view` (x, y, view height) at each hour: the sim paused, the eye adapted, the player's flashlight on
 * by night only; then noon again and the sim running.
 */
async function atTimes(page: Page, snap: Snap, label: string, view: [number, number, number]): Promise<void> {
  const settle = (time: string) =>
    `(() => { const g = __scrim.game; __scrim.timeOfDay(${js(time)}); const s = g.sim.soldier(g.localId); if (s) s.flashlight = ${time === "night"};
      for (let i = 0; i < ${ADAPT_FRAMES}; i++) g.advance(1 / 30, false); g.render(); })()`;
  await run(page, `(() => { __scrim.camera(${js({ x: view[0], y: view[1], viewHeight: view[2] })}); __scrim.game.setPaused(true); })()`);
  for (const time of TIMES) {
    await run(page, settle(time));
    await snap(`${label}-${time}`);
  }
  await run(page, settle("noon"));
  await run(page, `__scrim.game.setPaused(false)`);
}

/** Hold back the fuse of every grenade in the world (a smoke grenade still starts its cloud once it rests). */
const holdFuses = (page: Page): Promise<unknown> => run(page, `${PROJECTILES}.forEach((e) => { e.fuse = Math.max(e.fuse, 60); })`);

/** Throw a grenade of `kind` from where the player stands at (x, y): the pin out, let go; returns once it flies. */
async function toss(page: Page, kind: Weapon, x: number, y: number): Promise<void> {
  const before = (await run(page, `${PROJECTILES}.length`)) as number;
  await run(page, `void __scrim.arm(${js(kind)})`);
  await run(page, `__scrim.setAim(${x}, ${y})`);
  await hold(page, 0.3, { buttons: FIRE });
  await stepUntil(page, `${PROJECTILES}.length > ${before}`, 0.6);
  await holdFuses(page);
  // The next grenade's arc would lie over this one: the carbine in hand while it flies.
  await run(page, `void __scrim.arm("carbine")`);
}

/** The range: three rounds into the 5 m dummy (it wobbles), one into the 10 m one (it falls). */
async function range(page: Page, snap: Snap, id: number): Promise<void> {
  await place(page, id, 4.5, 39.5, 0, "carbine");
  await run(page, `__scrim.setAim(9.5, 37.5)`);
  await hold(page, 0.3);
  const shots = async (n: number) => {
    const start = (await run(page, `__scrim.game.sim.soldier(${id}).shotCount`)) as number;
    await stepUntil(page, `__scrim.game.sim.soldier(${id}).shotCount >= ${start + n}`, 2, { buttons: FIRE });
  };
  await shots(2);
  await hold(page, 0.08);
  await atTimes(page, snap, "range-wobble", [9.5, 37.7, 4]);
  await run(page, `(() => { const d = __scrim.game.sim.state.entities.find((e) => e.kind === "dummy" && Math.abs(e.x - 14.5) < 0.1); d.hp = 1; })()`);
  await run(page, `__scrim.setAim(14.5, 41.5)`);
  await hold(page, 0.2);
  await shots(1);
  await hold(page, 0.2);
  await atTimes(page, snap, "range-falling", [14.2, 41.3, 4]);
  await hold(page, 1.2);
  await atTimes(page, snap, "range-down", [13.5, 39.5, 13]);
}

/** The spawn's racks with their guns; then the player takes the middle one's. */
async function racks(page: Page, snap: Snap, id: number): Promise<void> {
  await place(page, id, RACKS.stand.x, RACKS.stand.y, Math.PI, "carbine");
  await run(page, `__scrim.setAim(${RACKS.x}, ${RACKS.y})`);
  await hold(page, 0.3);
  await atTimes(page, snap, "racks", [RACKS.x + 1.4, RACKS.y, 7.5]);
  await atTimes(page, snap, "rack-close", [RACKS.x + 0.5, RACKS.y, 3]);
  await hold(page, 0.1, { buttons: 8 });
  await hold(page, 0.6);
  const racked = (await run(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "pickup" && e.rack >= 0 && e.x < 3).length`)) as number;
  console.log(`[renderers] racked guns at spawn A after taking one: ${racked}`);
  if (racked !== 2) fail(`the player should have taken one of spawn A's three guns (${racked} left)`);
  await atTimes(page, snap, "rack-taken", [RACKS.x + 0.5, RACKS.y, 3]);
}

/** Five guns dropped with G round the courtyard's sand, the player stepping back. */
async function floor(page: Page, snap: Snap, id: number): Promise<void> {
  const guns: Weapon[] = ["carbine", "scattergun", "longshot", "sidearm", "carbine"];
  for (let i = 0; i < guns.length; i++) {
    const a = (i / guns.length) * Math.PI * 2;
    await place(page, id, FLOOR.x + Math.cos(a) * 1.3, FLOOR.y + Math.sin(a) * 1.0, a + 1.3, guns[i]);
    await run(page, `__scrim.debugStep(0.05, 60, { buttons: __scrim.BUTTON.Drop })`);
    await run(page, `__scrim.debugStep(0.05)`);
  }
  await place(page, id, FLOOR.x - 3.4, FLOOR.y + 0.6, 0, "carbine");
  await run(page, `__scrim.setAim(${FLOOR.x}, ${FLOOR.y})`);
  await hold(page, 1.5);
  const loose = (await run(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "pickup" && e.rack < 0).length`)) as number;
  console.log(`[renderers] weapons on the floor: ${loose}`);
  if (loose < guns.length) fail(`${guns.length} guns should lie on the floor (${loose})`);
  const mid = (await run(page, `(() => { const d = __scrim.game.sim.state.entities.filter((e) => e.kind === "pickup" && e.rack < 0 && Math.hypot(e.x - ${FLOOR.x}, e.y - ${FLOOR.y}) < 4);
    return [d.reduce((a, e) => a + e.x, 0) / d.length, d.reduce((a, e) => a + e.y, 0) / d.length]; })()`)) as [number, number];
  await atTimes(page, snap, "floor", [mid[0], mid[1], 4.2]);
}

/** The newest grenade's view: the camera over it (its height's lean to the screen centre is small at 3 m), `view` m tall. */
async function onNewest(page: Page, view: number): Promise<[number, number, number]> {
  const at = (await run(page, `(() => { const g = ${PROJECTILES}.at(-1); return g ? [g.x, g.y] : null; })()`)) as [number, number] | null;
  if (!at) fail("no grenade in the world to look at");
  return [at?.[0] ?? YARD.x, at?.[1] ?? YARD.y, view];
}

/** Grenades in flight, bouncing, rolling and at rest; a smoke canister as its cloud starts; all of it at play zoom. */
async function grenades(page: Page, snap: Snap, id: number): Promise<void> {
  await place(page, id, YARD.x, YARD.y, 0, "carbine");
  await hold(page, 0.2);
  const bounces = () => run(page, `(__scrim.ext.effects.stats().events.bounce || 0)`) as Promise<number>;
  const settled = `${PROJECTILES}.every((e) => e.resting)`;
  await toss(page, "he", YARD.x + 5.5, YARD.y + 0.6);
  await hold(page, 0.3);
  await atTimes(page, snap, "he-flight", await onNewest(page, 3));
  const b0 = await bounces();
  await stepUntil(page, `(__scrim.ext.effects.stats().events.bounce || 0) > ${b0}`, 2);
  await atTimes(page, snap, "he-bounce", await onNewest(page, 3));
  await hold(page, 0.1);
  await atTimes(page, snap, "he-rolling", await onNewest(page, 2.5));
  await stepUntil(page, settled, 4);
  await hold(page, 0.3);
  await atTimes(page, snap, "he-rest", await onNewest(page, 2.5));
  await toss(page, "flash", YARD.x + 4.5, YARD.y + 1.4);
  await hold(page, 0.25);
  await atTimes(page, snap, "flash-flight", await onNewest(page, 3));
  await stepUntil(page, settled, 4);
  await hold(page, 0.3);
  await atTimes(page, snap, "flash-rest", await onNewest(page, 2.5));
  await toss(page, "smoke", YARD.x + 6.5, YARD.y - 0.8);
  const b1 = await bounces();
  await stepUntil(page, `(__scrim.ext.effects.stats().events.bounce || 0) > ${b1}`, 2);
  await hold(page, 0.06);
  const rolling = await onNewest(page, 2.5);
  await atTimes(page, snap, "smoke-rolling", rolling);
  await stepUntil(page, `(__scrim.ext.effects.stats().events.smoke || 0) > 0`, 4);
  const cloud = (await run(page, `(() => { const c = __scrim.game.sim.world.sightBlockers().at(-1); return c ? [c.originX ?? c.x, c.originY ?? c.y] : null; })()`)) as [number, number] | null;
  if (!cloud) fail("the smoke grenade started no cloud");
  const can: [number, number, number] = [cloud?.[0] ?? rolling[0], cloud?.[1] ?? rolling[1], 2.5];
  // The canister as the cloud starts, and as it thins out round it at the end.
  await atTimes(page, snap, "smoke-pop", can);
  await hold(page, 15.6);
  await atTimes(page, snap, "smoke-thinning", can);
  const left = (await run(page, `JSON.stringify(${PROJECTILES}.map((e) => ({ def: e.def, resting: e.resting, x: +e.x.toFixed(2), y: +e.y.toFixed(2) })))`)) as string;
  console.log(`[renderers] grenades at rest: ${left}`);
  await atTimes(page, snap, "all-play", [FLOOR.x + 1, FLOOR.y + 0.8, 13]);
}

export const renderers: Scenario = async (page, snap) => {
  await stage(page, { time: "noon", keepBots: 0, ai: false, god: true });
  await run(page, `document.getElementById("ui").style.visibility = "hidden"`);
  const id = await me(page);
  await warmUp(page);
  await range(page, snap, id);
  await racks(page, snap, id);
  await floor(page, snap, id);
  await grenades(page, snap, id);
  const stats = await run(page, `JSON.stringify(__scrim.ext.entities ? __scrim.ext.entities.stats() : null)`);
  console.log(`[renderers] entities: ${String(stats)}`);
  await run(page, `__scrim.camera(null)`);
};

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;
/** Where the floor of grenades and guns lies (the range's open earth; the player throws from 4 m west of it). */
const PERF = { x: 31.5, y: 40.0 } as const;

interface Bench {
  gpu: { medians: Record<string, number> };
}

export const renderersPerf: Scenario = async (page, snap) => {
  await stage(page, { time: "golden", keepBots: 0, ai: false, god: true });
  await run(page, `document.getElementById("ui").style.visibility = "hidden"`);
  const id = await me(page);
  await warmUp(page);
  // Sixteen grenades on a 4 × 4 grid east of the player, alternately HE and flashbangs, their fuses held back.
  await place(page, id, PERF.x - 4, PERF.y, 0, "carbine");
  for (let i = 0; i < 16; i++) {
    const gx = PERF.x - 1.5 + (i % 4);
    const gy = PERF.y - 1.5 + Math.floor(i / 4);
    await toss(page, i % 2 ? "flash" : "he", gx, gy);
    await hold(page, 0.2);
  }
  await stepUntil(page, `${PROJECTILES}.every((e) => e.resting)`, 5);
  // Ten guns dropped round them.
  const guns: Weapon[] = ["carbine", "scattergun", "longshot", "sidearm"];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    await place(page, id, PERF.x + Math.cos(a) * 2.6, PERF.y + Math.sin(a) * 2.2, a + 1.3, guns[i % guns.length]);
    await run(page, `__scrim.debugStep(0.05, 60, { buttons: __scrim.BUTTON.Drop })`);
    await run(page, `__scrim.debugStep(0.05)`);
  }
  await place(page, id, PERF.x - 4.5, PERF.y + 3, 0, "carbine");
  await hold(page, 1.5);
  const counts = (await run(page, `JSON.stringify({ grenades: ${PROJECTILES}.length, resting: ${PROJECTILES}.filter((e) => e.resting).length, guns: __scrim.game.sim.state.entities.filter((e) => e.kind === "pickup" && e.rack < 0).length })`)) as string;
  console.log(`[renderers-perf] on the floor: ${counts}`);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); return [r.width, r.height]; })()`);
  await run(page, `__scrim.ext.perf.settle(${Number(process.env.RENDERERS_PERF_SETTLE ?? 6000)})`);
  const rounds = Number(process.env.RENDERERS_PERF_ROUNDS ?? 5);
  // The entities pass whole (one timer: per-draw timers cost more than these small draws), then without the grenades'
  // and guns' shaders: what they cost is the difference (docs/tracks/perf.md: skipEntities A/B). Before P7c a grenade
  // is the `grenade` shader (its sprite and footprint), after it a `model` and a `grenade` footprint; guns are models.
  const skips: [string, string[]][] = [
    ["all", []],
    ["no-model", ["model"]],
    ["no-grenade", ["grenade"]],
    ["neither", ["model", "grenade"]],
  ];
  for (const [label, view] of [
    ["close", 5],
    ["play", 15],
  ] as const) {
    await look(page, PERF.x, PERF.y, view);
    const res: Record<string, number[]> = {};
    for (let r = 0; r < rounds; r++) {
      for (let j = 0; j < skips.length; j++) {
        const [name, skip] = skips[r % 2 ? skips.length - 1 - j : j]!;
        await run(page, `__scrim.game.renderer.skipEntities = ${skip.length ? `new Set(${js(skip)})` : "null"}`);
        await run(page, `__scrim.ext.perf.settle(600)`);
        const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(120, { detailed: false }).then(JSON.stringify)`)) as string) as Bench;
        (res[name] ??= []).push(b.gpu.medians.entities ?? 0);
      }
    }
    await run(page, `__scrim.game.renderer.skipEntities = null`);
    await run(page, `__scrim.game.render()`);
    await snap(`perf-${label}`);
    const f = (xs: number[]) => `median ${median(xs).toFixed(3)} least ${Math.min(...xs).toFixed(3)} [${xs.map((x) => x.toFixed(3)).join(" ")}]`;
    for (const [name, xs] of Object.entries(res)) console.log(`[renderers-perf] ${label} (${view} m) ${name}: entities pass ${f(xs)} ms`);
    const least = (xs: number[]) => Math.min(...xs);
    const cost = (other: string, m: (xs: number[]) => number) => (m(res.all!) - m(res[other]!)).toFixed(3);
    console.log(`[renderers-perf] ${label}: grenades and guns (all − neither) ${cost("neither", median)} ms median, ${cost("neither", least)} least; model shader ${cost("no-model", median)}; grenade shader ${cost("no-grenade", median)}`);
  }
  await run(page, `__scrim.camera(null)`);
};
