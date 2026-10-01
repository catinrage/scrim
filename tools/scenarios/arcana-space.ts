/**
 * Arcana, batch 1 — space and time, on Dust Yard (fog of war off, bots still): two stills an item, the item in the
 * hand and its effect at its best moment.
 *
 *   rift-hand:  the Rift Dagger in the hand, close: the ring, the wrapped grip, the leaf and the rift's light down it
 *   rift-jump:  the jump — the seam torn open where the dagger lay, its flash on the wall, the ring racing out and
 *               the sparks, and the seam closing where its thrower left; a second dagger lying with its rift open
 *
 * ARCANA_DRY=1: the run and its log, no stills (the shaders built, the systems run: any console error fails it).
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** A projectile of `def` (item `item`) of soldier `by`'s lying at (x, y), z up. */
const lay = (page: Page, by: number, def: string, item: string, x: number, y: number, z = 0.05): Promise<unknown> =>
  run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${by}); __scrim.ext.projectiles.launch({ soldierId: ${by}, def: "${def}", item: "${item}", owner: ${by}, team: s.team, x: ${x}, y: ${y}, z: ${z}, vx: 0, vy: 0, vz: 0, spinRate: 0 }); })()`,
  );

/** What the jumps did (the run's log). */
async function logState(page: Page, label: string): Promise<void> {
  const s = await run(page, `JSON.stringify(__scrim.game.sim.state.soldiers.map((s) => ({ id: s.id, x: +s.x.toFixed(2), y: +s.y.toFixed(2), hp: s.hp })))`);
  console.log(`[arcana-space] ${label}: ${s}`);
}

async function riftDagger(page: Page, snap: Snap, me: number): Promise<void> {
  await put(page, me, 31.5, 22.6, 0.25, "rift-dagger");
  await hold(page, 0.4);
  await frameAt(page, snap, "rift-hand", [31.9, 22.7, 2.2]);
  // One lying by the south wall with its rift open, and another further on that stays open in the picture.
  const friend = await recruit(page, 0, "Kestrel");
  await put(page, friend, 30.2, 24.8, -0.4, "rift-dagger");
  await lay(page, friend, "rift-dagger", "rift-dagger", 34.3, 21.6);
  await lay(page, me, "rift-dagger", "rift-dagger", 36.4, 24.6);
  await hold(page, 0.6);
  // The second press: three ticks on, the seam is open and the sparks are in the air.
  await hold(page, 1 / 64, { buttons: 1 });
  await hold(page, 3 / 64);
  await logState(page, "jump");
  await frameAt(page, snap, "rift-jump", [34.2, 23.6, 8]);
}

export const ARCANA_SPACE_SCENARIOS: Scenarios = {
  "arcana-space": async (page, shoot) => {
    const snap: Snap = process.env.ARCANA_DRY ? async () => {} : shoot;
    const [me] = await stage(page, { time: process.env.ARCANA_TIME ?? "golden", ai: false, fog: false, god: true });
    await hud(page, false);
    await warmUp(page);
    await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
    const only = process.env.ARCANA_ITEM;
    if (!only || only === "rift") await riftDagger(page, snap, me!);
  },
};
