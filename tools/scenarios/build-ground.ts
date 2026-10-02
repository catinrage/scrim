/**
 * Buildings, batch 3 — walls and ground (docs/plan/milestones/buildings.md), on Dust Yard: `build-ground`.
 * `GROUND_ONLY` (comma-separated part names) runs a part of it.
 */
import type { Page } from "playwright-core";
import { run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** Open sand in the courtyard's south-west, in the afternoon sun. */
const SUNNY = { x: 17.5, y: 15.5 } as const;

const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const before = g.forced; ${cmd ? `g.forced = { ...before, ...${js(cmd)} };` : ""} try { for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) g.advance(1 / 64, false); } finally { g.forced = before; } g.render(); })()`);

async function still(page: Page, time: string | number, settings: Record<string, unknown> = {}): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; g.restart(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); g.puppets.clear(); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: false, infiniteAmmo: false, moonlight: 1, ...${js(settings)} }); g.applySettings(); __scrim.timeOfDay(${js(time)}); __scrim.ext.build.clear(); __scrim.ext.build.menu(false); __scrim.ext.build.plan(null); __scrim.camera(null); __scrim.setAim(null); })()`,
  );
}

const place = (page: Page, def: string, x: number, y: number, turn = 0, progress = 1): Promise<unknown> => run(page, `__scrim.ext.build.place(${js(def)}, ${x}, ${y}, ${turn}, ${progress})`);

/** What the tiles look like as they are, before any dressing: sandbags at every height, a wall. */
async function probe(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await still(page, 14.5);
  await run(page, `__scrim.teleport(${SUNNY.x - 3}, ${SUNNY.y + 2.5})`);
  await run(page, `__scrim.setAim(${SUNNY.x}, ${SUNNY.y})`);
  for (let i = 0; i < 6; i++) await place(page, "sandbags", SUNNY.x - 2 + i, SUNNY.y, 0, [0.15, 0.3, 0.5, 0.7, 1, 1][i]);
  for (let i = 0; i < 3; i++) await place(page, "blast-wall", SUNNY.x + i, SUNNY.y + 3, 0, [0.3, 0.7, 1][i]);
  await run(page, `__scrim.camera(${js({ x: SUNNY.x + 0.5, y: SUNNY.y + 1.5, viewHeight: 6.5 })})`);
  await hold(page, 0.2);
  await warmUp(page);
  await snap("probe-tiles");
}

const PARTS: Readonly<Record<string, (page: Page, snap: (name: string) => Promise<void>) => Promise<void>>> = { probe };

export const BUILD_GROUND_SCENARIOS: Scenarios = {
  async "build-ground"(page, snap) {
    const only = (process.env.GROUND_ONLY ?? "").split(",").filter(Boolean);
    for (const [name, part] of Object.entries(PARTS)) {
      if (only.length > 0 && !only.includes(name)) continue;
      await part(page, snap);
    }
    await run(page, "__scrim.camera(null)");
  },
};
