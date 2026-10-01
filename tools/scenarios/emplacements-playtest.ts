/**
 * The emplacements' playtest fixes, shot on Dust Valley (parts of the `emplacements` scenario; EMPLACEMENTS_ONLY
 * picks them):
 *
 * - `held`: a grenade in hand at the gate nest — its throw arc drawn — then E with it (pin in), and again with its pin
 *   out: the arc and its rings are gone from the gun, nothing is thrown.
 * - `flight`: a shell across its whole arc, from the yard's pit to open ground 30 m north (its steepest kind: up to
 *   ~89 m, over eight seconds): in the targeting view, then under the plain camera (~20 m up) by the pit — climbing,
 *   hanging high under the lens, softer, coming down — with no gap.
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";
import { FIRE, hold, js, NEST, onValley, PIT, pressUse, seated, until, USE } from "./emplacements-kit";

type Snap = (name: string) => Promise<void>;

/** The arc dots the effects drew last frame (effects-grenades drawArc). */
const arcDots = async (page: Page): Promise<number> => ((await run(page, "__scrim.ext.effects.stats().arcDots ?? -1")) as number) ?? -1;

async function held(page: Page, snap: Snap): Promise<void> {
  await onValley(page, "golden");
  await run(page, `__scrim.teleport(${NEST.x + 1.6}, ${NEST.y + 0.4})`);
  await run(page, `__scrim.setAim(${NEST.x - 9}, ${NEST.y - 2})`);
  await run(page, `(() => { const g = __scrim.game; const s = g.sim.soldier(g.localId); const it = s.items.find((x) => x.def === "he"); s.hand = it.uid; s.drawTimer = 0; s.actionTimer = 0; })()`);
  await hold(page, 0.4);
  const before = await arcDots(page);
  await snap("held-grenade-before");
  await pressUse(page);
  if ((await seated(page))?.def !== "mg-nest") fail("E did not man the M2 with a grenade in hand");
  await hold(page, 0.4);
  const manned = await arcDots(page);
  await snap("held-grenade-manned");
  await pressUse(page);
  // Drawn again; the pin out (Fire held), then E with Fire still down, held on at the gun.
  await hold(page, 1);
  await hold(page, 0.4, { buttons: FIRE });
  const pinned = (await run(page, "__scrim.game.sim.soldier(__scrim.game.localId).grenadeHold")) as number;
  await hold(page, 1 / 64, { buttons: FIRE | USE });
  await hold(page, 0.5, { buttons: FIRE });
  const pinnedManned = await arcDots(page);
  await snap("held-pin-out-manned");
  const thrown = (await run(page, `__scrim.game.sim.state.entities.filter((e) => e.kind === "projectile").length`)) as number;
  console.log(`[emplacements] arc dots: in hand ${before}, manned ${manned}; pin out ${pinned.toFixed(2)} s, manned ${pinnedManned}; grenades in the world ${thrown}`);
  if (before <= 0) fail("no throw arc with the grenade in hand");
  if (manned !== 0 || pinnedManned !== 0) fail("the throw arc is drawn from the gun");
  if (thrown !== 0) fail("a grenade flew from the seat");
  await hold(page, 1 / 64, { buttons: 0 });
  await pressUse(page);
}

/** Fire the manned pit at `target` once its tube is laid; the shell's id. */
async function fireAt(page: Page, target: { x: number; y: number }): Promise<number> {
  await run(page, `__scrim.setAim(${target.x}, ${target.y})`);
  await hold(page, 2.5);
  await hold(page, 1 / 64, { buttons: FIRE });
  await hold(page, 1 / 64, { buttons: 0 });
  const id = (await run(page, `(__scrim.game.sim.state.entities.find((e) => e.kind === "projectile" && e.def === "mortar-he") ?? { id: -1 }).id`)) as number;
  if (id < 0) fail("no shell left the tube");
  return id;
}

/** Snap the shell `id` every `every` s until it has gone off: its height and where it is drawn logged. */
async function follow(page: Page, snap: Snap, id: number, prefix: string, every: number): Promise<void> {
  for (let i = 0; i < 16; i++) {
    const at = (await run(page, `(() => { const p = __scrim.game.sim.world.get(${id}); return p ? [p.x, p.y, p.z, p.vz] : null; })()`)) as number[] | null;
    if (!at) break;
    console.log(`[emplacements] ${prefix} ${i}: z ${at[2]!.toFixed(1)} m, vz ${at[3]!.toFixed(1)}`);
    await snap(`${prefix}-${String(i).padStart(2, "0")}`);
    await until(page, `!__scrim.game.sim.world.get(${id})`, every);
  }
  await hold(page, 0.08);
  await snap(`${prefix}-impact`);
}

async function flight(page: Page, snap: Snap): Promise<void> {
  await onValley(page, "golden");
  const target = { x: PIT.x, y: PIT.y - 30 };
  await run(page, `__scrim.teleport(${PIT.x - 1.3}, ${PIT.y + 0.3})`);
  await run(page, `__scrim.setAim(${target.x}, ${target.y})`);
  await hold(page, 0.3);
  await pressUse(page);
  if ((await seated(page))?.def !== "mortar-pit") fail("E did not man the mortar");
  // In the targeting view: the camera pulled up over the yard and leaning toward the target.
  await follow(page, snap, await fireAt(page, target), "flight-targeting", 1);
  // Under the plain camera (its height and view) over the ground between the pit and the target.
  await run(page, `__scrim.camera(${js({ x: PIT.x, y: PIT.y - 9, viewHeight: 15, height: 20.4 })})`);
  await follow(page, snap, await fireAt(page, target), "flight-plain", 0.75);
  await run(page, "__scrim.camera(null)");
  await pressUse(page);
}

export const PLAYTEST_PARTS: Readonly<Record<string, (page: Page, snap: Snap) => Promise<void>>> = { held, flight };
