/**
 * Arcana, batch 1 — space and time, on Dust Yard (fog of war off, bots still): two stills an item, the item in the
 * hand (or worn) and its effect at its best moment.
 *
 *   rift-hand:  the Rift Dagger in the hand, close: the ring, the wrapped grip, the leaf and the rift's light down it
 *   rift-jump:  the jump — the seam torn open where the dagger lay, its flash on the wall, the ring racing out and
 *               the sparks, and the seam closing where its thrower left; a second dagger lying with its rift open
 *   changeling-hand: the Changeling Bolt in the hands, close: the ceramic barrel, the fork's two lit prongs, the twist
 *   changeling-swap: the change of places — the two seams in blue and orange, the thread between them — and a
 *               second bolt in flight across the yard, its two strands trailing their twist
 *   backstep-worn:   the Backstep Hourglass across its wearer's back, close: the two bulbs, the sand alight, the brass
 *   backstep-rewind: the rewind, a moment after — the ghosts along the way it ran, the motes running back, the rings
 *               closing where it stands again, and what was seen before still fading over it (the camera held still)
 *   void-hand:  the Void Pearl in the hand, close: black glass in its two brass hoops, the bead of light in its crown
 *   void-pull:  the pearl open, half way through its hold — the picture bent in toward it, its black heart and rim,
 *               two soldiers, a body, a gun and the brass of the fight before being drawn to it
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

async function changelingBolt(page: Page, snap: Snap, me: number): Promise<void> {
  await put(page, me, 31.5, 22.6, 0.2, "changeling-bolt");
  await hold(page, 0.5);
  await frameAt(page, snap, "changeling-hand", [31.95, 22.75, 2.2]);
  // A foe across the yard, and a friend whose own bolt is in the air as the first lands.
  const foe = await recruit(page, 1, "Viper");
  await put(page, foe, 37.6, 23.9, Math.PI);
  const friend = await recruit(page, 0, "Kestrel");
  await put(page, friend, 30.4, 25.6, -0.42, "changeling-bolt");
  await hold(page, 0.3);
  await run(page, `(() => { const g = __scrim.game; const s = g.sim.soldier(${me}); const f = g.sim.soldier(${foe}); s.aim = Math.atan2(f.y - s.y, f.x - s.x); })()`);
  const aim = (await run(page, `__scrim.game.sim.soldier(${me}).aim`)) as number;
  await hold(page, 1 / 64, { buttons: 1, aimAngle: aim });
  // The friend looses its own a moment later (a launch by hand: the same bolt, its to carry).
  await hold(page, 0.13, { aimAngle: aim });
  await run(
    page,
    `(() => { const s = __scrim.game.sim.soldier(${friend}); __scrim.ext.projectiles.launch({ soldierId: ${friend}, def: "changeling-bolt", item: "changeling-bolt", owner: ${friend}, team: s.team, x: s.x + 0.5, y: s.y - 0.2, z: 1.2, vx: 18 * Math.cos(-0.42), vy: 18 * Math.sin(-0.42), vz: 0, angle: -0.42 }); })()`,
  );
  // Until the first strikes, and two ticks on: the seams open, the thread still there.
  for (let i = 0; i < 40; i++) {
    const swapped = (await run(page, `Math.abs(__scrim.game.sim.soldier(${me}).x - 37.6) < 0.7`)) as boolean;
    if (swapped) break;
    await hold(page, 1 / 64, { aimAngle: aim });
  }
  await hold(page, 2 / 64, { aimAngle: aim });
  await logState(page, "swap");
  await frameAt(page, snap, "changeling-swap", [34.4, 23.7, 8]);
}

async function backstepHourglass(page: Page, snap: Snap, me: number): Promise<void> {
  await put(page, me, 30.8, 22.2, 0);
  await run(page, `__scrim.game.sim.give(${me}, "backstep-hourglass")`);
  await hold(page, 0.3, { aimAngle: 0 });
  await frameAt(page, snap, "backstep-worn", [30.7, 22.2, 2.2]);
  // A run east and round to the south-east with the camera held where the whole way shows; then the hourglass turned.
  await run(page, `__scrim.camera(${JSON.stringify({ x: 34.3, y: 23.5, viewHeight: 8 })})`);
  await hold(page, 0.9, { moveX: 1, moveY: 0, aimAngle: 0 });
  await hold(page, 0.7, { moveX: 0.7071, moveY: 0.7071, aimAngle: Math.PI / 4 });
  await logState(page, "before the rewind");
  await hold(page, 1 / 64, { equip: 2, moveX: 0.7071, moveY: 0.7071, aimAngle: Math.PI / 4 });
  await hold(page, 6 / 64, { aimAngle: 0 });
  await logState(page, "rewind");
  await frameAt(page, snap, "backstep-rewind", [34.3, 23.5, 8]);
}

async function voidPearl(page: Page, snap: Snap, me: number): Promise<void> {
  await put(page, me, 30.8, 23.4, 0.1, "void-pearl");
  await hold(page, 0.4, { aimAngle: 0.1 });
  await frameAt(page, snap, "void-hand", [31.25, 23.45, 2.2]);
  // On the paved court (its joints show the bend): a foe shot down there — its body, the gun it let go of, the brass.
  const foe = await recruit(page, 1, "Viper");
  await put(page, foe, 33.6, 20.2, Math.PI);
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  await put(page, me, 30.4, 21.6, 0);
  const aim = Math.atan2(20.2 - 21.6, 33.6 - 30.4);
  await hold(page, 1.0, { buttons: 1, aimAngle: aim, aimDist: 3.5 });
  await hold(page, 0.5, { aimAngle: aim });
  // Two more it will draw in, standing where they are: a friend and a foe.
  const friend = await recruit(page, 0, "Kestrel");
  await put(page, friend, 34.9, 22.7, Math.PI * 0.85);
  const other = await recruit(page, 1, "Adder");
  await put(page, other, 30.6, 19.9, 0.2);
  await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
  // The pearl laid between them: it opens 1.2 s on; then a second of its hold.
  await lay(page, me, "void-pearl", "void-pearl", 32.6, 21.2, 0);
  await run(page, `__scrim.camera(${JSON.stringify({ x: 32.7, y: 21.3, viewHeight: 6.5 })})`);
  await hold(page, 1.2 + 1.0, { aimAngle: aim });
  await logState(page, "pull");
  await frameAt(page, snap, "void-pull", [32.7, 21.3, 6.5]);
}

export const ARCANA_SPACE_SCENARIOS: Scenarios = {
  "arcana-space": async (page, shoot) => {
    const snap: Snap = process.env.ARCANA_DRY ? async () => {} : shoot;
    const [me] = await stage(page, { time: process.env.ARCANA_TIME ?? "golden", ai: false, fog: false, god: true });
    await hud(page, false);
    await warmUp(page);
    await run(page, `__scrim.game.sim.state.soldiers.forEach((s) => { s.spawnGuard = 0; })`);
    const only = process.env.ARCANA_ITEM;
    // Each item has the yard to itself: the soldiers the one before it brought are taken off the map.
    const alone = () => run(page, `(() => { const g = __scrim.game; for (const b of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(b.id); })()`);
    const items: readonly (readonly [string, (page: Page, snap: Snap, me: number) => Promise<void>])[] = [
      ["rift", riftDagger],
      ["changeling", changelingBolt],
      ["backstep", backstepHourglass],
      ["void", voidPearl],
    ];
    for (const [id, shoot] of items) {
      if (only && only !== id) continue;
      await alone();
      await shoot(page, snap, me!);
    }
  },
};
