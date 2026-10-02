/**
 * Pixel checks for the shader diet (the FXC budget work: programs made smaller without changing the picture) —
 * `diet-pixels` renders the same stills every run (a still world: no AI, the clock stepped by hand, Math.random
 * seeded, the HUD hidden, full resolution), covering what that work touched and tools/scenarios/fxc.ts does not:
 *
 *  - `yard-day`: Dust Yard at one in the afternoon — both teams' soldiers in several kits, crates and sandbags, a
 *    hedge grown out of the sand, sandbags, a blast wall, a gate and a watchtower put up;
 *  - `yard-pools-day`, `yard-pools-night`: an ice sheet and a pool of water on the ground, by day and by night under
 *    the lanterns and a flashlight;
 *  - `yard-night-smoke`: night, a smoke cloud a flashlight shines into, soldiers holding legacy looks and ported ones;
 *  - `yard-rain`: golden hour in rain and mist, the hedge and the walls wet;
 *  - `valley-day`, `valley-road`: Dust Valley at noon — rock, asphalt and its paint, gravel, concrete, painted bays;
 *  - `valley-snow`: the valley in snow at dusk;
 *  - `heist-lamp`, `heist-dark`: Heist's thief and guard under the depot's floodlight, and in the dark of its yard.
 *
 * Run it on a build before the work and after it (`SHOT_QUERY=fxc=1` for FXC's program set: the scene in parts, the
 * bodies in passes, the variants of the match's features), and compare the two with tools/perf-diff.ts: two runs of
 * one build match exactly.
 *
 * `diet-variants` (no stills) compiles every variant a match's features can ask of a program: a shader feature
 * (render/shader-features.ts) that only compiles with another one in fails there.
 */
import type { Page } from "playwright-core";
import { featuresRead, withoutFeatures } from "../../src/render/shader-features";
import { D3D11_RENDERER, rendererPrograms } from "../../tests/null-renderer";
import { fail, reopen, run, warmUp, type Scenarios } from "./common";
import { hold, js } from "./effects-kit";
import { put, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** A seeded Math.random (cosmetic effects draw from it): the same stills every run. */
const SEED_RANDOM = `(() => { let s = 24680; Math.random = () => { s = (s * 1103515245 + 12345) >>> 0; return ((s >>> 8) & 0xffffff) / 16777216; }; })()`;

/** Full resolution whatever the frame times, and the HUD hidden (its radar sweeps on the wall clock). */
const FULL_RES = `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); document.getElementById("ui").style.visibility = "hidden"; })()`;

/** A still with the camera pinned: drawn, waited for (a first draw with a program may take the driver long), saved. */
async function shoot(page: Page, snap: Snap, label: string, at: readonly [number, number, number]): Promise<void> {
  await run(page, `__scrim.camera(${js({ x: at[0], y: at[1], viewHeight: at[2] })})`);
  await warmUp(page);
  await snap(label);
}

async function weather(page: Page, kind: string, ground: Record<string, number>, wind: number): Promise<void> {
  await run(
    page,
    `(() => { const w = __scrim.ext.weather; w.lightning(false); w.set({ weather: ${js(kind)}, weatherIntensity: 0.75, windStrength: ${wind} });
      w.settle(${js(ground)}); })()`,
  );
}

const place = (page: Page, def: string, x: number, y: number, turn = 0): Promise<unknown> => run(page, `__scrim.ext.build.place(${js(def)}, ${x}, ${y}, ${turn}, 1)`);
const area = (page: Page, def: string, x: number, y: number, by: number): Promise<unknown> => run(page, `__scrim.ext.areas.start(${js(def)}, ${x}, ${y}, ${by})`);
const skin = (page: Page, id: number, k: number): Promise<unknown> => run(page, `__scrim.game.sim.setSkin(${id}, ${k})`);

async function yard(page: Page, snap: Snap): Promise<void> {
  await run(page, SEED_RANDOM);
  const [me, viper] = await stage(page, { time: 13, keepBots: 1, ai: false, god: true, fog: true });
  await run(page, FULL_RES);
  await weather(page, "clear", { wet: 0, puddles: 0, snowCover: 0 }, 2);
  // Both teams, a kit each: four of the player's side in a row, four of the other's facing them.
  await put(page, me!, 30.5, 15.5, 0);
  await put(page, viper!, 36.5, 15.5, Math.PI);
  for (let k = 1; k < 4; k++) {
    const friend = await recruit(page, 0, `Friend ${k}`);
    await put(page, friend, 30.5, 15.5 + k * 1.3, 0);
    await skin(page, friend, k);
    const foe = await recruit(page, 1, `Foe ${k}`);
    await put(page, foe, 36.5, 15.5 + k * 1.3, Math.PI);
    await skin(page, foe, k);
  }
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  // What is built, along the north of the courtyard: sandbags, a blast wall with its gate, a watchtower.
  for (let i = 0; i < 3; i++) await place(page, "sandbags", 28.5 + i, 11.5);
  for (const x of [32.5, 33.5]) await place(page, "blast-wall", x, 11.5);
  await place(page, "team-gate", 34.5, 11.5, 1);
  await place(page, "watchtower", 38, 11, 0);
  // A hedge grown on the open sand south of them (it stands for a quarter of a minute: every still below within it).
  await area(page, "thorn-hedge", 35.5, 23.0, me!);
  await hold(page, 3.2);
  await shoot(page, snap, "yard-day", [33.5, 17, 17]);
  await shoot(page, snap, "yard-day-close", [33.5, 16.5, 7]);

  // An ice sheet and a pool of water, by day and by night (the lanterns and a flashlight across them).
  await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.ext.build.clear(); })()`);
  await area(page, "rime-ice", 33.5, 22.6, me!);
  await area(page, "tide-pool", 40.0, 22.4, me!);
  await put(page, me!, 29.6, 22.8, 0);
  await hold(page, 2.6);
  await shoot(page, snap, "yard-pools-day", [36.8, 22.5, 10]);
  await run(page, `(() => { __scrim.timeOfDay("night"); __scrim.game.sim.soldier(${me}).flashlight = true; })()`);
  await hold(page, 0.5);
  await shoot(page, snap, "yard-pools-night", [36.8, 22.5, 10]);

  // Night: a smoke cloud the flashlight shines into; legacy looks in two soldiers' hands, one lying on the floor.
  await run(page, `__scrim.ext.areas.clear()`);
  await put(page, me!, 27.5, 15.5, 0.2, "m134");
  await put(page, viper!, 31.5, 13.5, Math.PI, "longshot");
  await run(page, `(() => { const l = __scrim.ext.looks; l.wield(${viper}, "legacy-longshot"); l.show(${js([{ model: "legacy-scattergun", x: 26.4, y: 13.8, yaw: 0.4, lying: true }, { model: "carbine", x: 26.6, y: 17.2, yaw: -0.3, lying: true }])}); })()`);
  await run(page, `(() => { const a = __scrim.ext.areas; a.add({ x: 34.5, y: 14.5, originX: 34.5, originY: 14.5, age: 5, duration: 600, radius: 2.6 }); })()`);
  await hold(page, 0.5);
  await shoot(page, snap, "yard-night-smoke", [30.5, 15, 12]);

  // Golden hour in rain and mist: wet ground and walls, puddles, the hedge again.
  await run(page, `(() => { __scrim.ext.areas.clear(); __scrim.ext.looks.show(null); __scrim.game.sim.soldier(${me}).flashlight = false; __scrim.timeOfDay("golden"); })()`);
  await weather(page, "rain", { wet: 1, puddles: 0.75, snowCover: 0 }, 3.5);
  await area(page, "thorn-hedge", 35.5, 23.0, me!);
  await hold(page, 3.2);
  await shoot(page, snap, "yard-rain", [34, 19, 14]);
}

async function valley(page: Page, snap: Snap): Promise<void> {
  await reopen(page, "map=dust-valley");
  await run(page, SEED_RANDOM);
  const [me] = await stage(page, { time: 12, keepBots: 0, ai: false, god: true, fog: true });
  await run(page, FULL_RES);
  await weather(page, "clear", { wet: 0, puddles: 0, snowCover: 0 }, 2);
  await put(page, me!, 96.5, 64.5, 0.3, "carbine");
  await hold(page, 0.5);
  await shoot(page, snap, "valley-day", [96.5, 64.5, 18]);
  await shoot(page, snap, "valley-road", [22.5, 56.5, 18]);
  await shoot(page, snap, "valley-wide", [60, 40, 30]);
  await run(page, `__scrim.timeOfDay(19.4)`);
  await weather(page, "snow", { wet: 0, puddles: 0, snowCover: 0.8 }, 2.5);
  await hold(page, 1);
  await shoot(page, snap, "valley-snow", [96.5, 64.5, 16]);
}

async function heist(page: Page, snap: Snap): Promise<void> {
  await reopen(page, "mode=heist&map=test-heist");
  await run(page, SEED_RANDOM);
  // The mode's own night; one guard kept, standing where he is put, beside the thief under the yard's floodlight.
  const ids = await stage(page, { time: 1, keepBots: 1, ai: false, god: true, fog: false });
  await run(page, FULL_RES);
  const [thief, guard] = ids;
  await run(page, `(() => { const g = __scrim.game; for (const s of g.sim.state.soldiers) { s.spawnGuard = 0; } g.puppets.clear(); })()`);
  const lamp = (await run(page, `(() => { const p = __scrim.game.sim.map.data.props.find((q) => q.kind === "floodlight") ?? __scrim.game.sim.map.data.props[0]; return [p.x, p.y]; })()`)) as [number, number];
  await run(page, `(() => { __scrim.teleport(${lamp[0] - 1.2}, ${lamp[1] + 1.6}, ${thief}); __scrim.teleport(${lamp[0] + 0.6}, ${lamp[1] + 1.8}, ${guard}); })()`);
  await hold(page, 0.6);
  await shoot(page, snap, "heist-lamp", [lamp[0], lamp[1] + 1.4, 6]);
  await shoot(page, snap, "heist-yard", [lamp[0], lamp[1] + 1.4, 14]);
}

/** Compile fragment shader `fs` in the page's context: "" when it compiles, else the compiler's log. */
const compile = (page: Page, fs: string): Promise<string> =>
  run(
    page,
    `(() => { const gl = __scrim.game.renderer.gl; const sh = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(sh, ${js(fs)}); gl.compileShader(sh);
      const log = gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? "" : (gl.getShaderInfoLog(sh) || "failed to compile"); gl.deleteShader(sh); return log; })()`,
  ) as Promise<string>;

/**
 * Every variant a match's features can ask of every program FXC's backend builds (render/shader-features.ts): each
 * program without each one of its features, with only each one of them, and without them all — compiled by the
 * browser's GLSL compiler. A feature whose code another needs (a variable declared in one block and read in the
 * next) compiles whole and fails here.
 */
async function variants(page: Page): Promise<void> {
  let compiled = 0;
  const bad: string[] = [];
  for (const { label, fs } of rendererPrograms(D3D11_RENDERER)) {
    const reads = featuresRead(fs);
    if (reads.length === 0) continue;
    const sets: (readonly string[])[] = [reads, ...reads.map((f) => [f]), ...(reads.length > 2 ? reads.map((f) => reads.filter((x) => x !== f)) : [])];
    for (const lacks of sets) {
      const log = await compile(page, withoutFeatures(fs, lacks));
      compiled++;
      if (log !== "") bad.push(`${label} without ${lacks.join(", ")}: ${log.replace(/\s+/g, " ").slice(0, 200)}`);
    }
    console.log(`[diet] ${label}: ${reads.length} features, ${sets.length} variants`);
  }
  console.log(`[diet] ${compiled} variants compiled, ${bad.length} failed`);
  for (const line of bad) fail(line);
}

export const DIET_SCENARIOS: Scenarios = {
  async "diet-pixels"(page, snap) {
    const only = (process.env.DIET_ONLY ?? "yard,valley,heist").split(",");
    if (only.includes("yard")) await yard(page, snap);
    if (only.includes("valley")) await valley(page, snap);
    if (only.includes("heist")) await heist(page, snap);
  },
  /** No stills: every variant of every program compiles (see `variants`). */
  async "diet-variants"(page) {
    await variants(page);
  },
};
