/**
 * Smoke over the bodies in it, and the idle of a body standing still (the owner's two asks of 2026-10-07):
 *
 *   smoke-over:  on Dust Yard's courtyard at golden hour, a teammate in a rocket's trail (the player fires the RPG past
 *                him, the trail swells over him; the player stands at its start, as in the owner's screenshot), the
 *                same teammate in a smoke grenade's cloud, and under a blast's smoke — each soldier veiled by the
 *                smoke over him (render/glsl/particle-volume.ts), not drawn on top of it.
 *   idle-still:  a soldier standing still with a carbine, at play zoom's scale and closer: two stills 1.5 s apart
 *                (client/rig/breath.ts: the difference should be barely visible).
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, hold, pin, stepUntil, warmUp } from "./effects-kit";
import { smokeAt } from "./feedback-kit";
import { js, put, recruit, stage } from "./signature-kit";

/** The rocket's line: from the courtyard's west sand east to the low wall's corner (as arsenal-launchers' shot). */
const SHOT = { x: 24.5, y: 13.5, aimX: 39, aimY: 13.5 } as const;
/** The teammate off the line while the rocket flies (clear of it), and where he steps into its trail after. */
const MATE = { x: 29, y: 16 } as const;
const IN_TRAIL = { x: 28.6, y: 13.6 } as const;

const explodeCount = async (page: Page): Promise<number> => (await run(page, "__scrim.ext.effects.stats().events.explode || 0")) as number;

async function trail(page: Page, snap: (n: string) => Promise<void>, me: number, mate: number): Promise<void> {
  await put(page, me, SHOT.x, SHOT.y, 0, "rpg7");
  await put(page, mate, MATE.x, MATE.y, -Math.PI / 2);
  await run(page, `__scrim.setAim(${SHOT.aimX}, ${SHOT.aimY})`);
  await hold(page, 0.5);
  const booms = await explodeCount(page);
  const shots = (await run(page, "__scrim.ext.effects.stats().events.shot || 0")) as number;
  await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 1, { buttons: FIRE });
  await stepUntil(page, `(fx().events.explode || 0) > ${booms}`, 2);
  // He steps into the trail as it swells (a metre and more across); the player stands at its start.
  await put(page, mate, IN_TRAIL.x, IN_TRAIL.y, -Math.PI / 2);
  await hold(page, 2);
  await pin(page, 27, 13.6, 7.5);
  await run(page, "__scrim.game.render()");
  await snap("trail");
}

async function cloud(page: Page, snap: (n: string) => Promise<void>, me: number, mate: number): Promise<void> {
  await put(page, me, 22, 19, 0);
  // The cloud's heart 3.1 m west of the teammate: he stands in its thin rim, partly seen.
  await smokeAt(page, 29.6, 19.5, 6);
  await put(page, mate, 32.7, 19.5, Math.PI);
  await hold(page, 1.5);
  await pin(page, 31.2, 19.5, 7.5);
  await run(page, "__scrim.game.render()");
  await snap("cloud");
}

async function blast(page: Page, snap: (n: string) => Promise<void>, mate: number): Promise<void> {
  await put(page, mate, 30.7, 25.5, Math.PI / 2);
  await hold(page, 0.3);
  const n = await explodeCount(page);
  // A blast (its look only: nobody is hurt) half a metre from him; its smoke rolls over him.
  await run(page, `__scrim.game.sim.events.emit("explode", ${js({ grenadeId: 9100, ownerId: -1, x: 30.2, y: 25.6, z: 0.1, radius: 4.5, item: "he" })})`);
  if ((await explodeCount(page)) <= n) fail("the blast's look should have played");
  await hold(page, 0.6);
  await pin(page, 30.5, 25.5, 7.5);
  await run(page, "__scrim.game.render()");
  await snap("blast");
}

export const SMOKE_IDLE_SCENARIOS: Scenarios = {
  async "smoke-over"(page, snap) {
    const [me] = await stage(page, { time: "golden", keepBots: 0, ai: false, god: true, fog: false });
    await run(page, `(() => { Object.assign(__scrim.game.settings, { friendlyFire: false }); __scrim.game.applySettings(); })()`);
    const mate = await recruit(page, 0, "Mate");
    await warmUp(page);
    await trail(page, snap, me!, mate);
    await cloud(page, snap, me!, mate);
    await blast(page, snap, mate);
    await run(page, "__scrim.camera(null)");
  },

  async "idle-still"(page, snap) {
    const [me] = await stage(page, { time: "golden", keepBots: 0, ai: false, god: true, fog: false });
    const mate = await recruit(page, 1, "Still");
    await put(page, me!, 22, 19, 0);
    await put(page, mate, 29, 19.5, 2.6);
    await run(page, `__scrim.setAim(24, 19)`);
    await warmUp(page);
    await hold(page, 4);
    const view = Number(process.env.IDLE_VIEW ?? 4);
    await pin(page, 29, 19.5, view);
    await run(page, "__scrim.game.render()");
    await snap("idle-a");
    await hold(page, 1.5);
    await pin(page, 29, 19.5, view);
    await run(page, "__scrim.game.render()");
    await snap("idle-b");
    const breathing = (await run(page, `__scrim.ext.soldier.breathing(${mate})`)) as number;
    console.log(`[idle] breathing ${breathing.toFixed(2)}`);
    if (breathing < 0.9) fail("a soldier standing still should breathe");
  },
};
