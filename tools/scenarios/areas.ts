/**
 * The areas' scenarios (foundation P5; the playtest round's walls, ROADMAP
 * Phase 0b):
 *
 *  - `areas-walls`: smoke and blasts stay out of walls, on Dust Valley's walled
 *    lanes (a lane y 39–40 between the 2.2 m wall of row 38 and the walls of
 *    rows 41–42, the open strip y 35–37 north of it): a cloud right against
 *    the wall — its disc reaches over it into the strip, its smoke must not —
 *    at golden hour and at night (flashlights through it), the fog of war's
 *    eye row against the sim's line of sight from the lane and from the
 *    strip, the GPU's smoke rows against the CPU's; then an HE going off
 *    against the same wall: no fire, smoke or dust past it.
 *  - `areas`: every area's look (foundation P5.2) on Dust Yard at golden hour
 *    and at night — a Molotov's pool on sand, one on planks (creeping), one
 *    against a wall (it stays on its side), scattered fire patches, a gas
 *    cloud rolling on the wind, a flare; a smoke cloud putting a fire out; a
 *    soldier standing in the fire (he burns: logged).
 *  - `areas-look`: a quick look at each (fire, patches, gas, flare; golden,
 *    night, the fire close), for iterating on the looks.
 *  - `areas-perf`: their GPU cost at 1920 × 1080 — each area in view against
 *    the same view without it, alternating rounds, medians
 *    (`__scrim.ext.perf.bench`); AREAS_PERF_ROUNDS rounds (default 5).
 */
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, js, warmUp } from "./effects-kit";
import { gpuSightCheck } from "./feedback-kit";
import { frameAt, put, stage } from "./signature-kit";
import { compareSmokeRows } from "./smoke-lights";

/** The lane's wall (row 38: its south face at y 39) and the cloud against it. */
const WALL_FACE = 39;
const CLOUD = { x: 37.5, y: 39.35 } as const;
/** Where the stills look from: the lane, the wall and the strip north of it. */
const VIEW: [number, number, number] = [37.5, 38.2, 13];

/**
 * A blast's particles (lit: puff, slab, smoke, brick, fire; glow: glow, spark, ring, flame) in the strip north of the
 * wall (y < 38), x 33–42, below the wall's top: what a blast against the wall left past it (the world's dust motes
 * and moths are other kinds).
 */
const PAST_WALL = `(() => { const g = __scrim.game; let n = 0;
  const kinds = [new Set([0, 5, 7, 8, 11]), new Set([0, 1, 2, 6])];
  [g.lit, g.glow].forEach((pool, k) => { for (let i = 0; i < pool.count; i++) { const p = pool.peek(i);
    if (p && kinds[k].has(Math.floor(p.kind)) && p.y < 38 && p.x > 33 && p.x < 42 && p.z < 2.2) n++; } });
  return n; })()`;

/** The sim's smoke over a point, and the flood's say there. */
const smokeAt = (x: number, y: number): string =>
  `(() => { const c = __scrim.game.sim.world.sightBlockers()[0]; if (!c) return null; const f = c.flood;
    const i = Math.floor(${x}) - f.x0, j = Math.floor(${y}) - f.y0;
    return i >= 0 && j >= 0 && i < f.w && j < f.h ? ((f.rows[j] >> i) & 1) === 1 : false; })()`;

/** Where each area goes on Dust Yard, and the view on it (x, y, view height). */
const SPOTS = {
  sand: { x: 45.5, y: 14.5, view: [45.5, 14.5, 9] },
  planks: { x: 2.6, y: 39.5, view: [3.5, 39.5, 10] },
  wall: { x: 41.3, y: 24.5, view: [41, 24.5, 9] },
  patches: { x: 31, y: 23.5, view: [31, 23.5, 7] },
  gas: { x: 22.5, y: 22.5, view: [23.5, 22.5, 12] },
  flare: { x: 38.5, y: 20.5, view: [38.5, 20.5, 9] },
  smother: { x: 30.5, y: 17.5, view: [30.5, 17.5, 10] },
} as const;

type Spot = keyof typeof SPOTS;

const view = (k: Spot): [number, number, number] => [...SPOTS[k].view] as [number, number, number];

/** Start an area of `def` at spot `k` as play does (its events; the look's scorch and all). */
const start = (page: Parameters<Scenarios[string]>[0], def: string, x: number, y: number): Promise<unknown> => run(page, `__scrim.ext.areas.start(${js(def)}, ${x}, ${y})`);

/** Every area of the scene, at `time`: started, let burn a while, framed. */
async function scene(page: Parameters<Scenarios[string]>[0], snap: (n: string) => Promise<void>, time: "golden" | "night"): Promise<void> {
  await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.timeOfDay(${js(time)}); })()`);
  await hold(page, 0.3);
  await start(page, "fire", SPOTS.sand.x, SPOTS.sand.y);
  await start(page, "fire", SPOTS.planks.x, SPOTS.planks.y);
  await start(page, "fire", SPOTS.wall.x, SPOTS.wall.y);
  for (const [dx, dy] of [[-1.2, -0.4], [0.4, 0.6], [1.3, -0.5]] as const) await start(page, "fire-patch", SPOTS.patches.x + dx, SPOTS.patches.y + dy);
  await start(page, "gas", SPOTS.gas.x, SPOTS.gas.y);
  await start(page, "flare", SPOTS.flare.x, SPOTS.flare.y);
  await hold(page, 0.4);
  await warmUp(page);
  await frameAt(page, snap, `${time}-fire-spreading`, view("sand"));
  await hold(page, 1.6);
  for (const k of ["sand", "planks", "wall", "patches", "gas", "flare"] as const) await frameAt(page, snap, `${time}-${k}`, view(k));
  await hold(page, 2.5);
  await frameAt(page, snap, `${time}-planks-crept`, view("planks"));
  await frameAt(page, snap, `${time}-gas-rolled`, view("gas"));
  await frameAt(page, snap, `${time}-sand-late`, view("sand"));
  const radii = await run(page, `JSON.stringify(__scrim.ext.areas.list().filter((a) => a.def === "fire").map((a) => [a.x.toFixed(1), a.radius.toFixed(2), a.strength.toFixed(2)]))`);
  console.log(`[areas] ${time}: fires (x, radius, strength) ${radii}`);
}

const AREA_LOOK_SCENARIOS: Scenarios = {
  async areas(page, snap) {
    const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
    await put(page, me!, 12.5, 23.5, 0);
    await scene(page, snap, "golden");
    // A smoke grenade's cloud putting a fire out (CS2).
    await run(page, "__scrim.ext.areas.clear()");
    await start(page, "fire", SPOTS.smother.x, SPOTS.smother.y);
    await hold(page, 1.5);
    await frameAt(page, snap, "golden-smother-0-fire", view("smother"));
    const ends = `(() => { window.__areaEnds = []; __scrim.game.sim.events.on("areaEnd", (e) => window.__areaEnds.push(e.def + " " + e.reason)); })()`;
    await run(page, ends);
    await start(page, "smoke", SPOTS.smother.x + 0.8, SPOTS.smother.y - 0.4);
    for (const [label, dt] of [["1", 0.15], ["2", 0.25], ["3", 1.2]] as const) {
      await hold(page, dt);
      await frameAt(page, snap, `golden-smother-${label}`, view("smother"));
    }
    const ended = (await run(page, "JSON.stringify(window.__areaEnds)")) as string;
    console.log(`[areas] the smoke on the fire: ${ended}`);
    if (!ended.includes("fire smothered")) fail("the smoke did not put the fire out");
    // A soldier standing in a fire burns (his statuses and hp logged).
    await run(page, "__scrim.ext.areas.clear()");
    const victim = (await run(page, `__scrim.game.sim.addSoldier({ name: "Viper", team: 1, isBot: true }).id`)) as number;
    await put(page, victim, SPOTS.sand.x + 0.4, SPOTS.sand.y, Math.PI);
    await start(page, "fire", SPOTS.sand.x, SPOTS.sand.y);
    await hold(page, 1.5);
    await frameAt(page, snap, "golden-burning", view("sand"));
    const burnt = JSON.parse((await run(page, `JSON.stringify((() => { const s = __scrim.game.sim.soldier(${victim}); return { hp: s.hp, status: s.status.map((i) => i.id + " " + i.amount.toFixed(2)) }; })())`)) as string) as { hp: number; status: string[] };
    console.log(`[areas] Viper in the fire for 1.5 s: hp ${burnt.hp}, statuses ${burnt.status.join(", ")}`);
    if (burnt.hp >= 100 || !burnt.status.some((s) => s.startsWith("burning"))) fail("the soldier in the fire did not burn");
    await run(page, `__scrim.game.sim.removeSoldier(${victim})`);
    await scene(page, snap, "night");
  },

  /** A quick look at each area (iterating on the looks): fire, patches, gas and flare, golden then night, and the fire close. */
  async "areas-look"(page, snap) {
    const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
    await put(page, me!, 12.5, 23.5, 0);
    for (const time of ["golden", "night"] as const) {
      await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.timeOfDay(${js(time)}); })()`);
      await start(page, "fire", SPOTS.sand.x, SPOTS.sand.y);
      for (const [dx, dy] of [[-1.2, -0.4], [0.4, 0.6], [1.3, -0.5]] as const) await start(page, "fire-patch", SPOTS.patches.x + dx, SPOTS.patches.y + dy);
      await start(page, "gas", SPOTS.gas.x, SPOTS.gas.y);
      await start(page, "flare", SPOTS.flare.x, SPOTS.flare.y);
      await hold(page, 2.5);
      await warmUp(page);
      for (const k of ["sand", "patches", "gas", "flare"] as const) await frameAt(page, snap, `${time}-${k}`, view(k));
      await frameAt(page, snap, `${time}-sand-close`, [SPOTS.sand.x, SPOTS.sand.y, 5]);
      await frameAt(page, snap, `${time}-flare-close`, [SPOTS.flare.x, SPOTS.flare.y, 4]);
    }
  },

  async "areas-perf"(page, snap) {
    await stage(page, { time: "night", ai: false, fog: false, god: true });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); document.getElementById("ui").style.visibility = "hidden"; })()`);
    const at = SPOTS.sand;
    const variants: Record<string, string> = {
      none: "__scrim.ext.areas.clear()",
      fire: `(() => { __scrim.ext.areas.clear(); __scrim.ext.areas.start("fire", ${at.x}, ${at.y}); })()`,
      patches: `(() => { __scrim.ext.areas.clear(); for (const [dx, dy] of [[-1.5, -0.5], [0, 0.8], [1.5, -0.4]]) __scrim.ext.areas.start("fire-patch", ${at.x} + dx, ${at.y} + dy); })()`,
      gas: `(() => { __scrim.ext.areas.clear(); __scrim.ext.areas.start("gas", ${at.x}, ${at.y}); })()`,
      flare: `(() => { __scrim.ext.areas.clear(); __scrim.ext.areas.start("flare", ${at.x}, ${at.y}); })()`,
      smoke: `(() => { __scrim.ext.areas.clear(); __scrim.ext.areas.add({ x: ${at.x}, y: ${at.y}, age: 5, duration: 600 }); })()`,
    };
    await run(page, `__scrim.camera(${js({ x: at.x, y: at.y, viewHeight: 15 })})`);
    for (const [name, setup] of Object.entries(variants)) {
      await run(page, setup);
      await hold(page, 1.5);
      await run(page, "__scrim.game.render()");
      await snap(`perf-${name}`);
    }
    await run(page, "__scrim.ext.perf.settle(6000)");
    const rounds = Number(process.env.AREAS_PERF_ROUNDS ?? 5);
    const results: Record<string, Record<string, number[]>> = {};
    for (let r = 0; r < rounds; r++) {
      for (const [name, setup] of Object.entries(variants)) {
        await run(page, setup);
        await hold(page, 1.5);
        const b = JSON.parse((await run(page, "__scrim.ext.perf.bench(120).then(JSON.stringify)")) as string) as { gpu: { median: number; medians: Record<string, number> } | null };
        if (!b.gpu) {
          fail("no GPU timer queries");
          return;
        }
        const into = (results[name] ??= {});
        (into.total ??= []).push(b.gpu.median);
        for (const [pass, ms] of Object.entries(b.gpu.medians)) (into[pass] ??= []).push(ms);
      }
    }
    const median = (v: number[]): number => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)]!;
    const none = results.none!;
    for (const [name, passes] of Object.entries(results)) {
      const cells = Object.entries(passes).map(([k, v]) => `${k} ${median(v).toFixed(3)}${name === "none" ? "" : ` (+${(median(v.map((x, i) => x - (none[k]?.[i] ?? x)))).toFixed(3)})`}`);
      console.log(`[areas-perf] ${name}: ${cells.join(" · ")}`);
    }
  },
};

const WALL_SCENARIOS: Scenarios = {
  async "areas-walls"(page, snap) {
    await reopen(page, "map=dust-valley");
    const [me] = await stage(page, { time: "golden", ai: false, fog: false, god: true });
    await put(page, me!, 31.4, 39.6, 0);
    await run(page, `(() => { const a = __scrim.ext.areas; a.clear(); a.add(${js({ ...CLOUD, age: 5, duration: 600 })}); })()`);
    await hold(page, 0.2);
    await warmUp(page);
    const past = await run(page, smokeAt(CLOUD.x, 37.5));
    const lane = await run(page, smokeAt(CLOUD.x, WALL_FACE + 0.5));
    console.log(`[walls] the cloud floods the lane: ${lane}, the strip past the wall: ${past}`);
    if (past !== false || lane !== true) fail("the cloud's flood crosses the wall, or leaves its own lane");
    await frameAt(page, snap, "smoke-wall-golden", VIEW);
    await frameAt(page, snap, "smoke-wall-golden-wide", [VIEW[0], VIEW[1], 22]);
    // Sight: from the lane (the cloud hides the lane beyond it) and from the strip past the wall (nothing hidden there).
    await run(page, `(() => { Object.assign(__scrim.game.settings, { fogOfWar: true }); __scrim.game.applySettings(); })()`);
    // A tick for the fog of war to take the eye (Visibility follows the local soldier as the game advances).
    await hold(page, 0.05);
    await gpuSightCheck(page, "from the lane", [32, 35, 43, 41]);
    await put(page, me!, 33.2, 36.5, 0);
    await hold(page, 0.1);
    const clear = await run(page, `__scrim.game.visibility.canSee(41.5, 36.5)`);
    console.log(`[walls] from the strip past the wall, across the cloud's disc: sees (41.5, 36.5): ${clear}`);
    if (clear !== true) fail("the cloud past the wall hides the strip");
    await gpuSightCheck(page, "from the strip past the wall", [32, 35, 43, 41]);
    await frameAt(page, snap, "smoke-wall-golden-fog", VIEW);
    // Night: the lane lit by flashlights, one shining through the cloud, one along the strip past the wall.
    await run(page, `(() => { Object.assign(__scrim.game.settings, { fogOfWar: false }); __scrim.game.applySettings(); __scrim.timeOfDay("night"); })()`);
    await put(page, me!, 31.4, 39.6, 0);
    const other = (await run(page, `__scrim.game.sim.addSoldier({ name: "Hawk", team: 0, isBot: true }).id`)) as number;
    await put(page, other, 32.6, 36.4, 0);
    await run(page, `(() => { for (const s of __scrim.game.sim.state.soldiers) s.flashlight = true; })()`);
    await hold(page, 0.2);
    await warmUp(page);
    await frameAt(page, snap, "smoke-wall-night", VIEW);
    await compareSmokeRows(page, "night by the wall");
    // An HE against the same wall: nothing past it.
    await run(page, `(() => { __scrim.ext.areas.clear(); for (const s of __scrim.game.sim.state.soldiers) s.flashlight = false; __scrim.timeOfDay("golden"); })()`);
    await hold(page, 0.3);
    await warmUp(page);
    for (const time of ["golden", "night"] as const) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      await hold(page, 2.5);
      const before = (await run(page, PAST_WALL)) as number;
      await run(page, `__scrim.ext.areas.blast(${CLOUD.x}, ${WALL_FACE + 0.25})`);
      const shots: [string, number][] = [["0", 2 / 64], ["1", 0.2], ["2", 0.8], ["3", 2]];
      let worst = 0;
      for (const [label, dt] of shots) {
        await hold(page, dt);
        worst = Math.max(worst, ((await run(page, PAST_WALL)) as number) - before);
        await frameAt(page, snap, `he-wall-${time}-${label}`, VIEW);
      }
      console.log(`[walls] an HE against the wall at ${time}: at most ${worst} of its particles past it (${before} of those kinds there before)`);
      if (worst > 0) fail(`the HE at ${time} left ${worst} particles past the wall`);
    }
  },
};

/** Every scenario of the areas (the index merges them). */
/** Every areas scenario: the walls', then the looks'. */
export const AREAS_SCENARIOS: Scenarios = { ...WALL_SCENARIOS, ...AREA_LOOK_SCENARIOS };
