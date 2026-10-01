/**
 * The emplacements' scenario (docs/tracks/emplacements.md), on Dust Valley:
 *
 * - `emplacements`: an M2 nest manned and firing at golden hour (the gun on its tripod behind the bags, the belt, the
 *   brass piling up, the tracers, the barrel heating) and at night (its flashes lighting the nest, the barrel glowing);
 *   the raiders' mortar pit manned, its targeting view (the rings, the circle its shell lands in, the flight time,
 *   what the team knows of its enemies), a shell's launch (the smoke puffed out of the tube, the dust ring), its
 *   descent onto the target and its impact; then the nests and pits where Dust Valley has them.
 *   `EMPLACEMENTS_ONLY` (comma-separated: mg, mortar, valley) shoots a part of it.
 *
 * The page is Dust Valley's (`reopen`): the player is a raider (team 0), the task force (team 1) holds the west.
 */
import type { Page } from "playwright-core";
import { fail, run, warmUp, type Scenarios } from "./common";
import { bot, FIRE, hold, js, NEST, onValley, PIT, pressUse, seated, until } from "./emplacements-kit";
import { PLAYTEST_PARTS } from "./emplacements-playtest";

async function mgNest(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "golden");
  // Into the nest from its open back, then E.
  await run(page, `__scrim.teleport(${NEST.x + 1.6}, ${NEST.y + 0.4})`);
  await run(page, `__scrim.setAim(${NEST.x - 14}, ${NEST.y - 3})`);
  await hold(page, 0.3);
  await pressUse(page);
  const m = await seated(page);
  console.log(`[emplacements] manned: ${js(m)}`);
  if (m?.def !== "mg-nest") fail("E did not man the M2 nest");
  // Task force soldiers coming up the street toward it.
  await bot(page, "Hawk", 1, NEST.x - 13, NEST.y - 2.5, 0);
  await bot(page, "Kite", 1, NEST.x - 17, NEST.y + 3, 0);
  await hold(page, 1.2);
  await snap("mg-golden-manned");
  await hold(page, 0.3, { buttons: FIRE });
  await snap("mg-golden-firing");
  await run(page, `__scrim.camera(${js({ x: NEST.x - 1.5, y: NEST.y, viewHeight: 7 })})`);
  await hold(page, 1.6, { buttons: FIRE });
  await hold(page, 0.05, { buttons: FIRE });
  await snap("mg-golden-close");
  // Night: the flashes light the nest; held down, the barrel glows and shimmers.
  await run(page, `__scrim.timeOfDay("night")`);
  await run(page, `__scrim.camera(${js({ x: NEST.x - 2.5, y: NEST.y, viewHeight: 11 })})`);
  await hold(page, 2);
  for (let i = 0; i < 12; i++) {
    await hold(page, 1 / 64, { buttons: FIRE });
    const flash = await run(page, "__scrim.ext.effects.stats().events.shot ?? 0");
    if (i > 3 && typeof flash === "number") break;
  }
  await hold(page, 0.36, { buttons: FIRE });
  await snap("mg-night-firing");
  await hold(page, 5, { buttons: FIRE });
  await hold(page, 0.2);
  await run(page, `__scrim.camera(${js({ x: NEST.x - 1.2, y: NEST.y, viewHeight: 6 })})`);
  await hold(page, 0.02);
  await snap("mg-night-hot");
  const heat = (await run(page, `__scrim.game.sim.state.entities.find((e) => e.kind === "emplacement" && Math.hypot(e.x - ${NEST.x}, e.y - ${NEST.y}) < 1).mounts[0].item.heat`)) as number;
  console.log(`[emplacements] M2 heat after the long burst: ${heat.toFixed(2)}`);
  if (heat < 0.5) fail("the M2 did not heat up");
  await pressUse(page);
  await run(page, "__scrim.camera(null)");
}

async function mortar(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "golden");
  await run(page, `__scrim.teleport(${PIT.x - 1.3}, ${PIT.y + 0.3})`);
  const target = { x: 62, y: 78 };
  await run(page, `__scrim.setAim(${target.x}, ${target.y})`);
  await hold(page, 0.3);
  await pressUse(page);
  const m = await seated(page);
  console.log(`[emplacements] manned: ${js(m)}`);
  if (m?.def !== "mortar-pit") fail("E did not man the mortar");
  // What the team knows: a raider spotter out on the sand sees two task force soldiers; a third was seen, then left.
  await bot(page, "Spotter", 0, 70, 83, Math.atan2(-4.5, -7.5));
  await bot(page, "Hawk", 1, 62.5, 78.5, 0);
  await bot(page, "Kite", 1, 58, 76.5, 0);
  const gone = (await bot(page, "Wren", 1, 65.5, 79.5, 0)) as number;
  await hold(page, 0.5);
  await run(page, `(() => { const s = __scrim.game.sim.soldier(${gone}); s.x = 40; s.y = 100; })()`);
  const known = await run(page, `JSON.stringify(__scrim.game.sim.state.sightings.filter((s) => s.team === 0).map((s) => [s.id, s.seen]))`);
  console.log(`[emplacements] the raiders know of: ${known}`);
  // The tube lays onto the aim and the camera pulls up.
  await hold(page, 3);
  await warmUp(page);
  await snap("mortar-targeting");
  // Fire: the clank, the thoomp, the smoke out of the tube, the dust ring.
  const fired = (await run(page, "__scrim.ext.effects.stats().events.explode ?? 0")) as number;
  await hold(page, 1 / 64, { buttons: FIRE });
  await hold(page, 1 / 64, { buttons: 0 });
  await run(page, `__scrim.camera(${js({ x: PIT.x - 1, y: PIT.y - 0.5, viewHeight: 10 })})`);
  await hold(page, 0.12);
  await snap("mortar-launch");
  await hold(page, 0.5);
  await snap("mortar-launch-smoke");
  // The shell coming down onto the target.
  await run(page, `__scrim.camera(${js({ x: target.x + 1, y: target.y, viewHeight: 22 })})`);
  await until(page, `__scrim.game.sim.state.entities.some((e) => e.kind === "projectile" && e.def === "mortar-he" && e.z < 9 && e.vz < 0)`, 12);
  await snap("mortar-descent");
  await until(page, `(__scrim.ext.effects.stats().events.explode ?? 0) > ${fired}`, 4);
  await hold(page, 0.06);
  await snap("mortar-impact");
  await hold(page, 1.4);
  await snap("mortar-aftermath");
  const audio = (await run(page, "JSON.stringify(__scrim.ext.audio?.stats?.().played ?? {})")) as string;
  console.log(`[emplacements] sounds: ${audio}`);
  await pressUse(page);
  await run(page, "__scrim.camera(null)");
}

async function valley(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "golden");
  await run(page, `__scrim.game.settings.fogOfWar = false`);
  // The task force's base: its bastions' nests and its mortar pits.
  await run(page, `__scrim.teleport(40.5, 40.5)`);
  await run(page, `__scrim.camera(${js({ x: 44, y: 44, viewHeight: 16 })})`);
  await hold(page, 0.2);
  await snap("valley-bastion-nest");
  await run(page, `__scrim.teleport(15.5, 96.5)`);
  await run(page, `__scrim.camera(${js({ x: 16, y: 90.5, viewHeight: 16 })})`);
  await hold(page, 0.2);
  await snap("valley-mortar-pits");
  await run(page, `__scrim.teleport(${PIT.x}, ${PIT.y - 5})`);
  await run(page, `__scrim.camera(${js({ x: PIT.x, y: PIT.y, viewHeight: 13 })})`);
  await hold(page, 0.2);
  await snap("valley-mortar-yard");
  await run(page, `__scrim.camera(${js({ x: NEST.x + 0.5, y: NEST.y + 11, viewHeight: 30 })})`);
  await hold(page, 0.2);
  await snap("valley-gate-nests");
  const n = (await run(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "emplacement").length`)) as number;
  console.log(`[emplacements] emplacements on Dust Valley: ${n}`);
  if (n < 12) fail(`expected the map's 12 emplacements, found ${n}`);
  await run(page, "__scrim.camera(null)");
}

const PARTS: Readonly<Record<string, (page: Page, snap: (name: string) => Promise<void>) => Promise<void>>> = { mg: mgNest, mortar, valley, ...PLAYTEST_PARTS };

export const EMPLACEMENT_SCENARIOS: Scenarios = {
  async emplacements(page, snap) {
    const only = (process.env.EMPLACEMENTS_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    for (const [name, part] of Object.entries(PARTS)) if (only.length === 0 || only.includes(name)) await part(page, snap);
  },
};
