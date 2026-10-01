/**
 * arsenal-perf (P7b): what the model atlas costs the entities pass. Six armed soldiers and twelve weapons dropped
 * on the floor around them (real pickups, dropped with G) at 1080p, close up (5 m) and at play zoom (15 m), benched
 * with GPU timer queries (docs/tracks/perf.md): the entities pass whole, without the soldiers and without the weapons
 * on the floor (`skipEntities`; the dropped weapons are `model` draws, `weapon` on a build from before the atlas),
 * so their costs are differences of whole passes (per-draw timers cost more than these small draws do).
 *
 * With the atlas, rounds alternate between the looks (ARSENAL_PERF_LOOKS, default "legacy,ports", or with
 * ARSENAL_PERF_BASE "lab,legacy,ports": every weapon drawn by the programs from before the atlas, with its original
 * through the atlas, then with its port to parts), so all are measured in one GPU session on the same frame; a build
 * without `__scrim.ext.looks` measures "base". ARSENAL_PERF_ROUNDS (default 5) rounds a look and zoom; medians and
 * minima.
 */
import type { Page } from "playwright-core";
import { ENTITY_VS } from "../../src/render/glsl/entity-common";
import { MODEL_FS } from "../../src/render/glsl/entity-model";
import { SOLDIER_WHOLE_FS as SOLDIER_FS } from "../../src/render/glsl/entity-soldier";
import { withoutWeather } from "../../src/render/weather-free";
import { run, type Scenario } from "./common";
import { look, studio } from "./looks-kit";
import { js, place, recruit, warmUp, type Weapon } from "./soldier-kit";

const GUNS: readonly Weapon[] = ["carbine", "scattergun", "longshot", "sidearm", "knife"];
const AT = { x: 30.5, y: 21.3 } as const;
const ITEMS = ["carbine", "scattergun", "longshot", "sidearm", "knife", "he", "flash", "smoke"];

interface Bench {
  gpu: { median: number; medians: Record<string, number>; details: Record<string, number> };
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;

/**
 * Draw every item with `look`: "legacy" (the originals through the atlas), "ports", or "lab" — the originals drawn
 * by programs built from a build before the atlas (ARSENAL_PERF_BASE: a directory with its weather-free `soldier.glsl`
 * and `weapon.glsl`), swapped in for the soldier and the floor weapons: the legacy models' rows are the old weapon
 * kinds, and a legacy weapon on the floor keeps the old parameters, so the old programs draw them as they did. On a
 * build without the atlas the only look is "base".
 */
async function useLook(page: Page, look: string): Promise<void> {
  if (look === "base") return;
  await run(page, `(() => {
    const look = ${js(look)};
    const variant = window.__perfVariants && window.__perfVariants[look];
    const ports = look === "ports" || (variant && !look.startsWith("no-"));
    for (const it of ${js(ITEMS)}) __scrim.ext.looks.use(it, (ports ? "" : "legacy-") + it);
    const r = __scrim.game.renderer;
    const lab = window.__perfLab;
    if (lab) {
      r.entityPrograms.set("soldier", look === "lab" ? lab.soldier : variant && variant.program === "soldier" ? variant.p : lab.real.soldier);
      r.entityPrograms.set("model", look === "lab" ? lab.weapon : variant && variant.program === "model" ? variant.p : lab.real.model);
    }
  })()`);
}

/**
 * Shader variants (ARSENAL_PERF_PATCHES: [{ name, program?: "soldier" | "model", patches: [[find, replace], …] }]
 * applied to today's weather-free soldier or model shader), built in the page and measured as looks of their own:
 * with the ports, or with the originals when the name starts "no-" (a variant that compiles part of the loop out).
 */
async function buildVariants(page: Page): Promise<string[]> {
  const specs = JSON.parse(process.env.ARSENAL_PERF_PATCHES ?? "[]") as { name: string; program?: "soldier" | "model"; patches: [string, string][] }[];
  const out: string[] = [];
  for (const v of specs) {
    let fs = withoutWeather(v.program === "model" ? MODEL_FS : SOLDIER_FS);
    for (const [find, replace] of v.patches) {
      if (!fs.includes(find)) throw new Error(`looks-perf: "${find}" is not in the soldier shader`);
      fs = fs.split(find).join(replace);
    }
    await page.evaluate(
      ({ vs, fs, name, program }) => {
        const w = window as unknown as { __scrim: { game: { renderer: Record<string, unknown> } }; __perfVariants: Record<string, unknown> };
        const r = w.__scrim.game.renderer as { gl: WebGL2RenderingContext; entityPrograms: Map<string, { constructor: new (...a: unknown[]) => unknown }> };
        const Prog = r.entityPrograms.get("soldier")!.constructor;
        const p = new Prog(r.gl, vs, fs, `variant-${name}`) as { finalize(): void; use(): { i(n: string, v: number): unknown } };
        p.finalize();
        const u = p.use() as { i(n: string, v: number): typeof u };
        u.i("uTiles", 0).i("uWallDist", 1).i("uOcclusion", 2).i("uDecals", 3).i("uFaceSlots", 9).i("uFaceAtlas", 10).i("uModels", 11);
        (w.__perfVariants ??= {})[name] = { program, p };
      },
      { vs: ENTITY_VS, fs, name: v.name, program: v.program ?? "soldier" },
    );
    out.push(v.name);
  }
  return out;
}

/** Build the pre-atlas programs in the page (ARSENAL_PERF_BASE), for the "lab" look. */
async function buildLab(page: Page, dir: string): Promise<void> {
  const soldier = await Bun.file(`${dir}/soldier.glsl`).text();
  const weapon = await Bun.file(`${dir}/weapon.glsl`).text();
  await page.evaluate(
    ({ vs, soldier, weapon }) => {
      const w = window as unknown as { __scrim: { game: { renderer: Record<string, unknown> } }; __perfLab: unknown };
      const r = w.__scrim.game.renderer as { gl: WebGL2RenderingContext; entityPrograms: Map<string, { constructor: new (...a: unknown[]) => unknown }> };
      const Prog = r.entityPrograms.get("soldier")!.constructor;
      const build = (fs: string, label: string) => {
        const p = new Prog(r.gl, vs, fs, label) as { finalize(): void; use(): { i(n: string, v: number): unknown } };
        p.finalize();
        const u = p.use() as { i(n: string, v: number): typeof u };
        u.i("uTiles", 0).i("uWallDist", 1).i("uOcclusion", 2).i("uDecals", 3).i("uFaceSlots", 9).i("uFaceAtlas", 10).i("uModels", 11);
        return p;
      };
      w.__perfLab = { soldier: build(soldier, "lab-soldier"), weapon: build(weapon, "lab-weapon"), real: { soldier: r.entityPrograms.get("soldier"), model: r.entityPrograms.get("model") } };
    },
    { vs: ENTITY_VS, soldier, weapon },
  );
}

/** The local player drops `gun` at (x, y) facing `angle` (G), then the next. */
async function dropAll(page: Page, id: number, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    await place(page, id, AT.x + Math.cos(a) * 1.9, AT.y + Math.sin(a) * 1.5, a + 1.3, GUNS[i % 4]!);
    await run(page, `__scrim.debugStep(0.05, 60, { buttons: __scrim.BUTTON.Drop })`);
    // Let go: G drops on its press.
    await run(page, `__scrim.debugStep(0.05)`);
  }
  await run(page, `__scrim.debugStep(1.5)`);
}

export const arsenalPerf: Scenario = async (page, snap) => {
  const ids = await studio(page, "golden");
  const hasLooks = (await run(page, `!!(__scrim.ext && __scrim.ext.looks)`)) as boolean;
  const base = process.env.ARSENAL_PERF_BASE;
  const looks = hasLooks ? (process.env.ARSENAL_PERF_LOOKS ?? (base ? "lab,legacy,ports" : "legacy,ports")).split(",") : ["base"];
  if (hasLooks && base) await buildLab(page, base);
  if (hasLooks && base) looks.push(...(await buildVariants(page)));
  await dropAll(page, ids[0]!, 12);
  const squad = [ids[0]!, ids[1]!];
  while (squad.length < 6) squad.push(await recruit(page, (squad.length % 2) as 0 | 1, `P${squad.length}`));
  const armed: Weapon[] = ["carbine", "scattergun", "longshot", "sidearm", "carbine", "longshot"];
  for (let i = 0; i < 6; i++) await place(page, squad[i]!, AT.x - 1.2 + (i % 3) * 1.2, AT.y - 0.6 + Math.floor(i / 3) * 1.2, i < 3 ? 0.3 : Math.PI - 0.3, armed[i]);
  await run(page, `__scrim.setAim(${AT.x + 8}, ${AT.y})`);
  await run(page, `__scrim.debugStep(0.5)`);
  const drops = (await run(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "pickup" && e.rack < 0).length`)) as number;
  console.log(`[looks-perf] ${drops} weapons on the floor, 6 soldiers armed; looks: ${looks.join(", ")}`);
  await warmUp(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); return [r.width, r.height]; })()`);
  for (const l of looks) {
    await useLook(page, l);
    await run(page, `__scrim.game.render()`);
  }
  await run(page, `__scrim.ext.perf.settle(${Number(process.env.ARSENAL_PERF_SETTLE ?? 8000)})`);
  const rounds = Number(process.env.ARSENAL_PERF_ROUNDS ?? 5);
  const dropShader = hasLooks ? "model" : "weapon";
  // The entities pass as a whole (one timer: per-draw timers cost more than these draws), then without the soldiers,
  // then without the weapons on the floor: what they cost is the difference (docs/tracks/perf.md: skipEntities A/B).
  const skips: [string, string[]][] = [
    ["all", []],
    ["no-soldiers", ["soldier"]],
    ["no-floor", [dropShader]],
  ];
  for (const [label, view] of [
    ["close", 5],
    ["play", 15],
  ] as const) {
    await look(page, AT.x, AT.y, view);
    const res: Record<string, Record<string, number[]>> = {};
    for (let r = 0; r < rounds; r++) {
      for (let j = 0; j < looks.length; j++) {
        const l = looks[r % 2 ? looks.length - 1 - j : j]!;
        await useLook(page, l);
        for (const [name, skip] of skips) {
          await run(page, `__scrim.game.renderer.skipEntities = ${skip.length ? `new Set(${js(skip)})` : "null"}`);
          await run(page, `__scrim.ext.perf.settle(700)`);
          const b = JSON.parse((await run(page, `__scrim.ext.perf.bench(120, { detailed: false }).then(JSON.stringify)`)) as string) as Bench;
          ((res[l] ??= {})[name] ??= []).push(b.gpu.medians.entities ?? 0);
        }
      }
    }
    await run(page, `__scrim.game.renderer.skipEntities = null`);
    for (const l of looks) {
      await useLook(page, l);
      await run(page, `__scrim.game.render()`);
      await snap(`${label}-${l}`);
    }
    const f = (xs: number[]) => `${median(xs).toFixed(3)} [${xs.map((x) => x.toFixed(3)).join(" ")}]`;
    // A shared GPU only ever adds time: the least of the rounds is the steadier estimate; the median beside it.
    const least = (xs: number[]) => Math.min(...xs);
    for (const [l, a] of Object.entries(res)) {
      const all = median(a.all!);
      const min = least(a.all!);
      console.log(`[looks-perf] ${label} (${view} m), ${l}: entities pass ${f(a.all!)} · soldiers ${(all - median(a["no-soldiers"]!)).toFixed(3)} · floor weapons ${(all - median(a["no-floor"]!)).toFixed(3)} ms (medians)`);
      console.log(`[looks-perf]   least: entities pass ${min.toFixed(3)} · soldiers ${(min - least(a["no-soldiers"]!)).toFixed(3)} · floor weapons ${(min - least(a["no-floor"]!)).toFixed(3)} ms`);
      console.log(`[looks-perf]   without soldiers ${f(a["no-soldiers"]!)} · without floor weapons ${f(a["no-floor"]!)}`);
    }
  }
  await run(page, `__scrim.camera(null)`);
};
