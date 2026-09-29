/**
 * arsenal-perf (P7b): what the model atlas costs the entities pass. Six armed soldiers and twelve weapons dropped
 * on the floor around them (real pickups, dropped with G) at 1080p, close up (5 m) and at play zoom (15 m), benched
 * with GPU timer queries (docs/tracks/perf.md): the entities pass whole, without the soldiers and without the weapons
 * on the floor (`skipEntities`; the dropped weapons are `model` draws, `weapon` on a build from before the atlas),
 * so their costs are differences of whole passes (per-draw timers cost more than these small draws do).
 *
 * With the atlas, rounds alternate between the looks (ARSENAL_PERF_LOOKS, default "legacy,ports": every weapon
 * drawn with its hand-written original through the atlas, then with its port to parts), so both are measured in one
 * GPU session on the same frame; a build without `__echo.ext.looks` measures "base". ARSENAL_PERF_ROUNDS (default
 * 5) rounds a look and zoom; medians.
 */
import type { Page } from "playwright-core";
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

async function useLook(page: Page, look: string): Promise<void> {
  if (look === "base") return;
  await run(page, `(() => { for (const it of ${js(ITEMS)}) __echo.ext.looks.use(it, ${js(look === "legacy" ? "legacy-" : "")} + it); })()`);
}

/** The local player drops `gun` at (x, y) facing `angle` (G), then the next. */
async function dropAll(page: Page, id: number, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    await place(page, id, AT.x + Math.cos(a) * 1.9, AT.y + Math.sin(a) * 1.5, a + 1.3, GUNS[i % 4]!);
    await run(page, `__echo.debugStep(0.05, 60, { buttons: __echo.BUTTON.Drop })`);
    // Let go: G drops on its press.
    await run(page, `__echo.debugStep(0.05)`);
  }
  await run(page, `__echo.debugStep(1.5)`);
}

export const arsenalPerf: Scenario = async (page, snap) => {
  const ids = await studio(page, "golden");
  const hasLooks = (await run(page, `!!(__echo.ext && __echo.ext.looks)`)) as boolean;
  const looks = hasLooks ? (process.env.ARSENAL_PERF_LOOKS ?? "legacy,ports").split(",") : ["base"];
  await dropAll(page, ids[0]!, 12);
  const squad = [ids[0]!, ids[1]!];
  while (squad.length < 6) squad.push(await recruit(page, (squad.length % 2) as 0 | 1, `P${squad.length}`));
  const armed: Weapon[] = ["carbine", "scattergun", "longshot", "sidearm", "carbine", "longshot"];
  for (let i = 0; i < 6; i++) await place(page, squad[i]!, AT.x - 1.2 + (i % 3) * 1.2, AT.y - 0.6 + Math.floor(i / 3) * 1.2, i < 3 ? 0.3 : Math.PI - 0.3, armed[i]);
  await run(page, `__echo.setAim(${AT.x + 8}, ${AT.y})`);
  await run(page, `__echo.debugStep(0.5)`);
  const drops = (await run(page, `__echo.game.sim.state.entities.filter((e) => e.kind === "pickup" && e.rack < 0).length`)) as number;
  console.log(`[looks-perf] ${drops} weapons on the floor, 6 soldiers armed; looks: ${looks.join(", ")}`);
  await warmUp(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await run(page, `(() => { const r = __echo.game.renderer; r.renderScale = 1; r.resize(true); return [r.width, r.height]; })()`);
  for (const l of looks) {
    await useLook(page, l);
    await run(page, `__echo.game.render()`);
  }
  await run(page, `__echo.ext.perf.settle(${Number(process.env.ARSENAL_PERF_SETTLE ?? 8000)})`);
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
          await run(page, `__echo.game.renderer.skipEntities = ${skip.length ? `new Set(${js(skip)})` : "null"}`);
          await run(page, `__echo.ext.perf.settle(700)`);
          const b = JSON.parse((await run(page, `__echo.ext.perf.bench(120, { detailed: false }).then(JSON.stringify)`)) as string) as Bench;
          ((res[l] ??= {})[name] ??= []).push(b.gpu.medians.entities ?? 0);
        }
      }
    }
    await run(page, `__echo.game.renderer.skipEntities = null`);
    for (const l of looks) {
      await useLook(page, l);
      await run(page, `__echo.game.render()`);
      await snap(`${label}-${l}`);
    }
    const f = (xs: number[]) => `${median(xs).toFixed(3)} [${xs.map((x) => x.toFixed(3)).join(" ")}]`;
    for (const [l, a] of Object.entries(res)) {
      const all = median(a.all!);
      console.log(`[looks-perf] ${label} (${view} m), ${l}: entities pass ${f(a.all!)} · soldiers ${(all - median(a["no-soldiers"]!)).toFixed(3)} · floor weapons ${(all - median(a["no-floor"]!)).toFixed(3)} ms`);
      console.log(`[looks-perf]   without soldiers ${f(a["no-soldiers"]!)} · without floor weapons ${f(a["no-floor"]!)}`);
    }
  }
  await run(page, `__echo.camera(null)`);
};
