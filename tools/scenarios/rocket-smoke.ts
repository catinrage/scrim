/**
 * A rocket's smoke is a smoke grenade's (the owner's ask of 2026-10-07; sim/projectiles/trail.ts): on Dust Yard's
 * courtyard at golden hour, a smoke grenade's cloud beside the line for the eye to judge it against —
 *
 *   rocket-smoke:  1-fired      the RPG's trail just after firing, its backblast's cloud behind the tube;
 *                  2-drifting   the same trail 2.8 s later, drifting on the breeze and starting to thin;
 *                  3-carved     a second trail, a carbine's bullet carved through it at a soldier beyond;
 *                  4-inside     a soldier inside a trail, and the player in it (his own faint self).
 *
 * Bots are puppets or stand still, so the stills are the same every run.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, hold, stepUntil, warmUp } from "./effects-kit";
import { smokeAt } from "./feedback-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";

/** The line: along the courtyard's open middle row, east from the west sand. */
const SHOT = { x: 16.5, y: 15.5, aimX: 47, aimY: 15.5 } as const;
/** The grenade's cloud beside it, on the paving south of the line. */
const CLOUD = { x: 33, y: 20.5 } as const;
const WIDE: [number, number, number] = [30, 17.5, 17];

const count = async (page: Page, event: string): Promise<number> => (await run(page, `__scrim.ext.effects.stats().events[${JSON.stringify(event)}] || 0`)) as number;
/** The rocket's puffs now (their centres and radii). */
const puffs = async (page: Page): Promise<{ x: number; y: number; r: number }[]> =>
  (await run(page, `__scrim.game.sim.world.sightBlockers().filter((a) => a.def === "rocket-smoke").map((a) => ({ x: a.x, y: a.y, r: a.radius }))`)) as { x: number; y: number; r: number }[];

/** The player fires the RPG along the line; the trail laid. */
async function fire(page: Page, me: number): Promise<void> {
  await put(page, me, SHOT.x, SHOT.y, 0, "rpg7");
  await run(page, `__scrim.setAim(${SHOT.aimX}, ${SHOT.aimY})`);
  await hold(page, 0.4);
  const shots = await count(page, "shot");
  await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 1, { buttons: FIRE });
  await hold(page, 0.4);
  const laid = await puffs(page);
  console.log(`[rocket-smoke] ${laid.length} puffs: ${laid.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)} r${p.r}`).join(" ")}`);
  if (laid.length < 10) fail("the RPG's trail should be laid in the sim");
}

export const ROCKET_SMOKE_SCENARIOS: Scenarios = {
  async "rocket-smoke"(page, snap) {
    const [me, viper] = await stage(page, { time: "golden", keepBots: 1, ai: false, god: true, fog: false });
    await run(page, `(() => { Object.assign(__scrim.game.settings, { friendlyFire: false }); __scrim.game.applySettings(); })()`);
    const mate = await recruit(page, 0, "Mate");
    await put(page, viper!, 52, 24, Math.PI);
    await put(page, mate, 50, 25, Math.PI);
    await smokeAt(page, CLOUD.x, CLOUD.y, 6);
    await warmUp(page);

    // 1–2. The trail just after firing, then drifting and thinning.
    await fire(page, me!);
    await frameAt(page, snap, "1-fired", WIDE);
    await hold(page, 2.8);
    await frameAt(page, snap, "2-drifting", WIDE);

    // 3. A fresh trail, and a carbine's bullet through it at a soldier beyond.
    await hold(page, 3);
    await smokeAt(page, CLOUD.x, CLOUD.y, 6);
    await fire(page, me!);
    // Through the heart of a puff on the open paving.
    const at = (await puffs(page)).find((p) => p.x > 32.5 && p.x < 36)!;
    await put(page, viper!, at.x, 19.2, -Math.PI / 2);
    await put(page, me!, at.x, 11.8, Math.PI / 2);
    await run(page, `__scrim.setAim(${at.x}, 19.2)`);
    await hold(page, 0.3);
    const shots = await count(page, "shot");
    await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 0.5, { buttons: FIRE });
    await hold(page, 0.06);
    if ((await count(page, "smokeCarve")) === 0) fail("the bullet should have carved the trail");
    await frameAt(page, snap, "3-carved", [at.x, 15.8, 8]);

    // 4. A soldier inside the trail, and the player in it too (on the open paving, clear of the palm), once the
    // bullet's hole has filled back in.
    await hold(page, 1.8);
    const [a, b] = (await puffs(page)).filter((p) => p.x > 31 && p.x < 38);
    if (!a || !b) fail("the trail should lie across the courtyard's middle");
    await put(page, viper!, b!.x, b!.y, Math.PI);
    await put(page, me!, a!.x - 0.2, a!.y, 0);
    await run(page, `__scrim.setAim(${b!.x + 3}, ${b!.y})`);
    await hold(page, 0.3);
    // His name tag is hidden in it, as in a grenade's cloud (client/systems/hud: by the veil over him).
    const tag = (await run(page, `(() => { const n = document.querySelector('.nametag[data-id="${viper}"]'); return !!n && n.style.display !== "none" && (n.style.opacity === "" || Number(n.style.opacity) > 0.01); })()`)) as boolean;
    console.log(`[rocket-smoke] Viper inside the trail: tag ${tag ? "shown" : "hidden"}`);
    if (tag) fail("Viper's name tag shows through the trail");
    await frameAt(page, snap, "4-inside", [(a!.x + b!.x) / 2, 15.8, 8]);
    await run(page, "__scrim.camera(null)");
  },
};
