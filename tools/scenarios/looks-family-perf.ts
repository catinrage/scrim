/**
 * A family's cost to the entities pass (`arsenal-rifles-perf`; arsenal-perf's method, looks-perf.ts): six soldiers
 * holding the family's guns and twelve of them dropped on the floor around them (real pickups, let go with G), at
 * 1080p, close up (5 m) and at play zoom (15 m), benched with GPU timer queries: the entities pass whole, without the
 * soldiers and without the weapons on the floor, so their costs are differences of whole passes. Rounds alternate, in
 * one GPU session on the same frame, between the family's own models ("own") and every one of its guns drawn as the
 * Carbine's port ("carbine"), so what the family's models cost over the Carbine's is a difference too.
 * FAMILY_PERF_ROUNDS (default 5) rounds a look and a zoom; medians and minima.
 */
import type { Page } from "playwright-core";
import { ARSENAL_ITEMS } from "../../src/sim/content/arsenal";
import { run, type Scenario } from "./common";
import { look, studio } from "./looks-kit";
import { js, recruit, warmUp } from "./soldier-kit";

const AT = { x: 30.5, y: 21.3 } as const;
const REFERENCE = "carbine";

interface Bench {
  gpu: { medians: Record<string, number> };
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;

/** Soldier `id` at (x, y) facing `aim` with `gun` in hand, drawn and loaded. */
async function hold(page: Page, id: number, gun: string, x: number, y: number, aim: number): Promise<void> {
  await run(page, `(() => { __scrim.arm(${js(gun)}, { reserve: 90 }, ${id}); __scrim.game.sim.soldier(${id}).aim = ${aim}; __scrim.teleport(${x}, ${y}, ${id}); })()`);
}

/** Draw the family's guns as themselves ("own") or as the reference's model. */
async function useLook(page: Page, guns: readonly string[], look: string): Promise<void> {
  await run(page, `(() => { for (const g of ${js(guns)}) __scrim.ext.looks.use(g, ${look === "own" ? "null" : js(REFERENCE)}); })()`);
}

export function familyPerf(tag: string): Scenario {
  return async (page, snap) => {
    const guns = ARSENAL_ITEMS.filter((d) => d.tags.includes(tag)).map((d) => d.id);
    const ids = await studio(page, "golden");
    const me = ids[0]!;
    // Twelve dropped round a ring, each let go with G.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      await hold(page, me, guns[i % guns.length]!, AT.x + Math.cos(a) * 1.9, AT.y + Math.sin(a) * 1.5, a + 1.3);
      await run(page, `__scrim.debugStep(0.05, 60, { buttons: __scrim.BUTTON.Drop })`);
      await run(page, `__scrim.debugStep(0.05)`);
    }
    await run(page, `__scrim.debugStep(1.5)`);
    const squad = [me, ids[1]!];
    while (squad.length < 6) squad.push(await recruit(page, (squad.length % 2) as 0 | 1, `P${squad.length}`));
    for (let i = 0; i < 6; i++) await hold(page, squad[i]!, guns[(i * 3) % guns.length]!, AT.x - 1.2 + (i % 3) * 1.2, AT.y - 0.6 + Math.floor(i / 3) * 1.2, i < 3 ? 0.3 : Math.PI - 0.3);
    await run(page, `__scrim.setAim(${AT.x + 8}, ${AT.y})`);
    await run(page, `__scrim.debugStep(0.5)`);
    const drops = (await run(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "pickup" && e.rack < 0).length`)) as number;
    console.log(`[family-perf] ${drops} ${tag}s on the floor, 6 soldiers holding them`);
    await warmUp(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await run(page, `(() => { const r = __scrim.game.renderer; r.renderScale = 1; r.resize(true); return [r.width, r.height]; })()`);
    const looks = ["own", "carbine"];
    for (const l of looks) {
      await useLook(page, guns, l);
      await run(page, `__scrim.game.render()`);
    }
    await run(page, `__scrim.ext.perf.settle(${Number(process.env.FAMILY_PERF_SETTLE ?? 6000)})`);
    const rounds = Number(process.env.FAMILY_PERF_ROUNDS ?? 5);
    const skips: [string, string[]][] = [
      ["all", []],
      ["no-soldiers", ["soldier"]],
      ["no-floor", ["model"]],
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
          await useLook(page, guns, l);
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
        await useLook(page, guns, l);
        await run(page, `__scrim.game.render()`);
        await snap(`${label}-${l}`);
      }
      const f = (xs: number[]) => `${median(xs).toFixed(3)} [${xs.map((x) => x.toFixed(3)).join(" ")}]`;
      const least = (xs: number[]) => Math.min(...xs);
      for (const [l, a] of Object.entries(res)) {
        const all = median(a.all!);
        const min = least(a.all!);
        console.log(`[family-perf] ${label} (${view} m), ${l}: entities pass ${f(a.all!)} · soldiers ${(all - median(a["no-soldiers"]!)).toFixed(3)} · floor weapons ${(all - median(a["no-floor"]!)).toFixed(3)} ms (medians)`);
        console.log(`[family-perf]   least: entities pass ${min.toFixed(3)} · soldiers ${(min - least(a["no-soldiers"]!)).toFixed(3)} · floor weapons ${(min - least(a["no-floor"]!)).toFixed(3)} ms`);
      }
    }
    await useLook(page, guns, "own");
    await run(page, `__scrim.camera(null)`);
  };
}
