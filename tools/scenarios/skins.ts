/**
 * Team skins (soldier track): four faction looks per team, like Counter-Strike's.
 *
 *  - skins-look: all eight side by side on open sand — the raiders' four in a row, the task force's
 *                below — at play zoom and close up (each team's row), at noon, golden hour and night.
 *  - skins-mix:  a mixed 4 v 4 (the bots dealt their skins as the sandbox deals them) spread over the courtyard at
 *                play zoom, noon, golden hour and night, then the following camera; the teams must read at once.
 *  - skins-perf: the GPU cost of the soldiers' draws with six soldiers of mixed skins (GPU timer
 *                queries, detailed per shader: `ent:soldier`), close up and at play zoom, 1080p.
 *                SKINS_ROUNDS (default 4) benches per zoom; it runs on a build without skins too
 *                (the skins it sets are then ignored), for a before / after. SKINS_AB=1 alternates the
 *                mixed skins with everyone in the classic look, round by round.
 */
import type { Page } from "playwright-core";
import { ENTITY_VS } from "../../src/render/glsl/entity-common";
import { SOLDIER_WHOLE_FS as SOLDIER_FS } from "../../src/render/glsl/entity-soldier";
import { fail, run, type Scenarios } from "./common";
import { js, pin, place, recruit, stage, stats, warmUp, type Weapon } from "./soldier-kit";

/** The group's centre on the courtyard's paving (Dust Yard). */
const AT = { x: 30.5, y: 21.3 };

/** Give soldier `id` its team's skin `skin` (a build without skins ignores it). */
export const wear = (page: Page, id: number, skin: number): Promise<unknown> =>
  run(page, `(() => { const sim = __scrim.game.sim; if (sim.setSkin) sim.setSkin(${id}, ${skin}); else sim.soldier(${id}).skin = ${skin}; })()`);

/** Soldiers [raiders..., force...] of each team (the player and Viper first), `n` a side. */
export async function squads(page: Page, n: number): Promise<{ raiders: number[]; force: number[] }> {
  const ids = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => s.id)`)) as number[];
  const raiders = [ids[0]!];
  const force = [ids[1]!];
  while (raiders.length < n) raiders.push(await recruit(page, 0, `R${raiders.length}`));
  while (force.length < n) force.push(await recruit(page, 1, `F${force.length}`));
  return { raiders, force };
}

async function resize(page: Page, w: number, h: number): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); return [r.width, r.height]; })()`);
}

interface Bench {
  gpu: { median: number; medians: Record<string, number>; details: Record<string, number> };
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;

/**
 * Wait (up to `maxMs`) until no other shot run is going: other agents' runs share the GPU and swing the timings.
 */
async function quiet(page: Page, maxMs = Number(process.env.SKINS_QUIET_MS ?? 20_000)): Promise<void> {
  const until = Date.now() + maxMs;
  let waited = false;
  while (Date.now() < until) {
    const ps = await Bun.$`ps -eo pid,args`.quiet().text();
    const mine = new Set([process.pid, process.ppid]);
    const others = ps.split("\n").filter((l) => /^\s*\d+\s+(timeout\s+\S+\s+)?bun\s+(\S*\/)?tools\/shot\.ts/.test(l) && !mine.has(Number(l.trim().split(/\s+/)[0])));
    if (others.length === 0) break;
    if (!waited) console.log(`[skins] waiting for ${others.length} other shot run(s) to finish`);
    waited = true;
    await Bun.sleep(2000);
  }
  if (waited) await run(page, `__scrim.ext.perf.settle(3000)`);
}

/** Where the eight stand for skins-look: x of each skin, y of each team's row (open sand east of the L wall). */
const LINE = { x: [40.3, 41.9, 43.5, 45.1], y: [14.6, 16.3] } as const;
const GUNS: readonly Weapon[] = ["carbine", "scattergun", "longshot", "sidearm"];

/**
 * Shader experiments for the soldier (SKINS_LAB: a JSON list of { name, patches: [[find, replace], ...], file? }
 * applied to the soldier's fragment shader, or to the whole source in `file`; each variant is built in the page and
 * swapped in for the real program, then
 * all are benched in alternating rounds, SKINS_ROUNDS each, the six soldiers dressed as skins-perf dresses them).
 */
async function lab(page: Page, raiders: number[], force: number[]): Promise<void> {
  const experiments = JSON.parse(process.env.SKINS_LAB ?? "[]") as { name: string; patches?: [string, string][]; file?: string }[];
  const variants = [{ name: "current", fs: SOLDIER_FS }];
  for (const ex of experiments) {
    let fs = ex.file ? await Bun.file(ex.file).text() : SOLDIER_FS;
    for (const [find, replace] of ex.patches ?? []) {
      if (!fs.includes(find)) throw new Error(`skins lab: "${find}" is not in the soldier shader`);
      fs = fs.split(find).join(replace);
    }
    variants.push({ name: ex.name, fs });
  }
  await run(page, `window.__skinLab = [];`);
  for (const v of variants) {
    const t0 = Date.now();
    await page.evaluate(
      ({ vs, fs }) => {
        const w = window as unknown as { __scrim: { game: { renderer: Record<string, unknown> } }; __skinLab: unknown[] };
        const r = w.__scrim.game.renderer as { gl: WebGL2RenderingContext; entityPrograms: Map<string, { constructor: new (...a: unknown[]) => unknown }> };
        const Prog = r.entityPrograms.get("soldier")!.constructor;
        const p = new Prog(r.gl, vs, fs, "soldier-lab") as { finalize(): void; use(): { i(n: string, v: number): unknown } };
        p.finalize();
        const u = p.use() as { i(n: string, v: number): typeof u };
        u.i("uTiles", 0).i("uWallDist", 1).i("uOcclusion", 2).i("uDecals", 3).i("uFaceSlots", 9).i("uFaceAtlas", 10);
        w.__skinLab.push(p);
      },
      { vs: ENTITY_VS, fs: v.fs },
    );
    const built = Date.now() - t0;
    // First draw with it (the driver may finish the program only then), waited for.
    await run(page, `__scrim.game.renderer.entityPrograms.set("soldier", window.__skinLab[window.__skinLab.length - 1])`);
    const drawn = (await run(page, `(() => { const g = __scrim.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Math.round(performance.now() - t); })()`)) as number;
    console.log(`[skins-lab] ${v.name}: built in ${built} ms, first frame ${drawn} ms`);
  }
  const use = (i: number) => run(page, `__scrim.game.renderer.entityPrograms.set("soldier", window.__skinLab[${i}])`);
  for (let i = 0; i < variants.length; i++) {
    await use(i);
    await run(page, `__scrim.ext.perf.settle(${Number(process.env.SKINS_LAB_SETTLE ?? 6000)})`);
  }
  const rounds = Number(process.env.SKINS_ROUNDS ?? 4);
  const out = variants.map(() => [] as number[]);
  for (let r = 0; r < rounds; r++) {
    for (let j = 0; j < variants.length; j++) {
      const i = r % 2 ? variants.length - 1 - j : j;
      await use(i);
      await quiet(page);
      const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(120, { detailed: true }).then(JSON.stringify)`)) as string) as Bench;
      out[i]!.push(b.gpu.details["ent:soldier"] ?? 0);
    }
  }
  await use(0);
  variants.forEach((v, i) => console.log(`[skins-lab] ${v.name}: soldier ${median(out[i]!).toFixed(3)} ms [${out[i]!.map((x) => x.toFixed(3)).join(" ")}]`));
  void raiders;
  void force;
}

export const SKINS_SCENARIOS: Scenarios = {
  async "skins-look"(page, snap) {
    await stage(page, "noon", false);
    const { raiders, force } = await squads(page, 4);
    for (let k = 0; k < 4; k++) {
      await place(page, raiders[k]!, LINE.x[k]!, LINE.y[0], 0.25, GUNS[k]);
      await place(page, force[k]!, LINE.x[k]!, LINE.y[1], -0.25, GUNS[k]);
      await wear(page, raiders[k]!, k);
      await wear(page, force[k]!, k);
    }
    const worn = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => [s.team, s.skin])`)) as [number, number][];
    console.log(`[skins] worn (team, skin): ${JSON.stringify(worn)}`);
    if (new Set(worn.map(([t, k]) => `${t}${k}`)).size !== 8) fail("every skin should be worn once");
    await run(page, `__scrim.setAim(52, 15)`);
    await run(page, `__scrim.debugStep(0.6)`);
    await warmUp(page);
    const mid = (LINE.x[0] + LINE.x[3]) / 2;
    for (const time of ["noon", "golden", "night"]) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      await run(page, pin(mid, 15.4, 15));
      await run(page, `__scrim.debugStep(0.3)`);
      await snap(`${time}-play`);
      for (const [team, y] of [
        ["raiders", LINE.y[0]],
        ["force", LINE.y[1]],
      ] as const) {
        await run(page, pin(mid, y, 3.9));
        await run(page, `__scrim.debugStep(0.05)`);
        await snap(`${time}-${team}`);
      }
    }
    await run(page, `__scrim.camera(null)`);
    await stats(page, "skins", 8);
  },

  /** A 4 v 4 with the skins dealt as the sandbox deals them, spread over the courtyard as a fight would be. */
  async "skins-mix"(page, snap) {
    await stage(page, "golden", false);
    const { raiders, force } = await squads(page, 4);
    const worn = (await run(page, `__scrim.game.sim.state.soldiers.map((s) => [s.name, s.team, s.skin])`)) as [string, number, number][];
    console.log(`[skins] dealt (name, team, skin): ${JSON.stringify(worn)}`);
    const spots: [number, number, number, Weapon][] = [
      [24.5, 15.5, 0.2, "carbine"],
      [22.8, 12.4, 0.1, "scattergun"],
      [26.2, 18.2, -0.3, "longshot"],
      [21.5, 16.9, 0.35, "carbine"],
      [36.5, 13.5, 3.0, "carbine"],
      [38.4, 16.4, 2.9, "longshot"],
      [34.6, 19.4, -2.8, "scattergun"],
      [39.6, 11.6, 2.6, "carbine"],
    ];
    const ids = [...raiders, ...force];
    for (let i = 0; i < ids.length; i++) await place(page, ids[i]!, spots[i]![0], spots[i]![1], spots[i]![2], spots[i]![3]);
    await run(page, `__scrim.setAim(36, 15)`);
    await run(page, `__scrim.debugStep(0.6)`);
    await warmUp(page);
    for (const time of ["noon", "golden", "night"]) {
      await run(page, `__scrim.timeOfDay(${js(time)})`);
      await run(page, pin(30.5, 15.5, 15));
      await run(page, `__scrim.debugStep(0.3)`);
      await snap(`${time}-4v4`);
    }
    await run(page, `__scrim.timeOfDay("golden")`);
    await run(page, `__scrim.camera(null)`);
    await run(page, `__scrim.debugStep(0.6)`);
    await snap("golden-follow");
    await stats(page, "mix", 8);
  },

  async "skins-perf"(page, snap) {
    await stage(page, "golden", false);
    const { raiders, force } = await squads(page, 3);
    const guns: Weapon[] = ["carbine", "scattergun", "longshot"];
    for (let i = 0; i < 3; i++) {
      await place(page, raiders[i]!, AT.x - 1.6 + i * 1.6, AT.y - 0.8, 0.3 * i, guns[i]);
      await place(page, force[i]!, AT.x - 1.6 + i * 1.6, AT.y + 0.8, Math.PI - 0.3 * i, guns[i]);
      await wear(page, raiders[i]!, i + 1);
      await wear(page, force[i]!, (i + 1) % 4);
    }
    await run(page, `__scrim.setAim(${AT.x + 8}, ${AT.y})`);
    await run(page, `__scrim.debugStep(0.5)`);
    await warmUp(page);
    await resize(page, 1920, 1080);
    await run(page, `document.getElementById("ui").style.visibility = "hidden"`);
    await run(page, `__scrim.ext.perf.settle(${Number(process.env.SKINS_SETTLE ?? 8000)})`);
    if (process.env.SKINS_LAB) {
      if (process.env.SKINS_DRESS === "classic") for (const id of [...raiders, ...force]) await wear(page, id, 0);
      await run(page, `__scrim.camera(${js({ x: AT.x, y: AT.y, viewHeight: Number(process.env.SKINS_VIEW ?? 5) })}); __scrim.game.render()`);
      await lab(page, raiders, force);
      return;
    }
    const rounds = Number(process.env.SKINS_ROUNDS ?? 4);
    // SKINS_AB=1: alternate the mixed skins with everyone in the classic look, round by round (same session, same clocks).
    const ab = process.env.SKINS_AB === "1";
    const dress = async (mixed: boolean) => {
      for (let i = 0; i < 3; i++) {
        await wear(page, raiders[i]!, mixed ? i + 1 : 0);
        await wear(page, force[i]!, mixed ? (i + 1) % 4 : 0);
      }
    };
    for (const [label, view] of [
      ["close", 5],
      ["play", 15],
    ] as const) {
      await run(page, `__scrim.camera(${js({ x: AT.x, y: AT.y, viewHeight: view })}); __scrim.game.render()`);
      await snap(`perf-${label}`);
      const res: Record<string, { soldier: number[]; shadow: number[]; entities: number[]; total: number[] }> = {};
      for (let r = 0; r < rounds * (ab ? 2 : 1); r++) {
        const mixed = !ab || r % 2 === 0;
        if (ab) await dress(mixed);
        const acc = (res[mixed ? "mixed" : "classic"] ??= { soldier: [], shadow: [], entities: [], total: [] });
        await quiet(page);
        const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(120, { detailed: true }).then(JSON.stringify)`)) as string) as Bench;
        acc.soldier.push(b.gpu.details["ent:soldier"] ?? 0);
        acc.shadow.push(b.gpu.details["ent:soldier-shadow"] ?? 0);
        acc.entities.push(b.gpu.medians.entities ?? 0);
        acc.total.push(b.gpu.median);
      }
      const f = (xs: number[]) => `${median(xs).toFixed(3)} [${xs.map((x) => x.toFixed(3)).join(" ")}]`;
      for (const [look, a] of Object.entries(res)) {
        console.log(`[skins] ${label}, ${look} (6 soldiers, 1080p): soldier ${f(a.soldier)} · shadow ${f(a.shadow)} · entities pass ${f(a.entities)} · GPU total ${f(a.total)} ms`);
      }
    }
    await dress(true);
    await run(page, `document.getElementById("ui").style.visibility = ""`);
    await run(page, `__scrim.camera(null)`);
  },
};
