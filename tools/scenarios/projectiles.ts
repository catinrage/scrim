/**
 * The projectile framework's scenario (foundation P4, §6 "Visual"): test-only
 * projectiles — definitions sent to the page as plain JSON, as content will
 * be — launched on Dust Yard and drawn by the plain shell look
 * (client/systems/projectiles.ts) until the launchers bring their own: a
 * rocket's motor (flame, light, smoke trail) to its blast on a wall, a 40 mm
 * round's flat flight onto the sand, a mortar shell dropping from high up
 * (announced by `incoming`), a round that struck before it armed lying there
 * as a dud. Grenades keep their own looks (fx-he, fx-flash, fx-smoke).
 */
import { fail, run, type Scenarios } from "./common";
import { hold, js, stats, stepUntil, still, warmUp } from "./effects-kit";

const blast = (damage: number, radius: number) => ({ kind: "blast", damage, radius, lift: 0.2, bodyZ: 1, penetration: 0.8, push: true, carve: true, tiles: 0, bang: { near: 3, far: 16, throughWall: 0.5, min: 0.05, z: 1 } });

/** The test definitions (tests/projectile-fixtures.ts has their twins): plain data. */
const DEFS = [
  { id: "test-rocket", motion: "rocket", radius: 0.05, gravity: 9.8, drag: 0.05, thrust: { accel: 150, burn: 0.8, top: 130, wobble: 0.015, wobbleRate: 3 }, arm: { distance: 5, time: 0 }, fuse: 6, trigger: "impact", hitsBodies: true, tumble: 6, payload: blast(120, 4) },
  { id: "test-40mm", motion: "ballistic", radius: 0.02, gravity: 9.8, drag: 0.02, bounce: { substeps: 4, wallRestitution: 0.3, wallFriction: 0.3, floorRestitution: 0.25, floorFriction: 1.2, rollSpeed: 1, quietImpact: 0.4 }, arm: { distance: 12, time: 0 }, fuse: -1, trigger: "impact", hitsBodies: true, tumble: 12, payload: blast(90, 3.5) },
  { id: "test-shell", motion: "ballistic", radius: 0.04, gravity: 9.8, drag: 0.004, arm: { distance: 20, time: 0 }, fuse: -1, trigger: "impact", hitsBodies: true, tumble: 0, incoming: 1.5, payload: blast(150, 6) },
];

/** Launch `def` from (x, y, z) at (vx, vy, vz): its entity id. */
const launch = (page: Parameters<Scenarios[string]>[0], def: string, x: number, y: number, z: number, vx: number, vy: number, vz: number): Promise<number> =>
  run(page, `__scrim.ext.projectiles.launch(${js({ def, item: "test-launcher", owner: -1, team: 1, x, y, z, vx, vy, vz, soldierId: -1 })})`) as Promise<number>;

const flying = async (page: Parameters<Scenarios[string]>[0]): Promise<{ id: number; def: string; x: number; y: number; z: number; speed: number; dud: boolean }[]> =>
  JSON.parse((await run(page, "JSON.stringify(__scrim.ext.projectiles.flying())")) as string);

export const PROJECTILE_SCENARIOS: Scenarios = {
  /** A rocket, a 40 mm round, a mortar shell and a dud, in the courtyard at golden hour. */
  async "proj-test"(page, snap) {
    await still(page, "golden");
    await run(page, "__scrim.teleport(26.5, 11.5)");
    await run(page, "__scrim.camera({ x: 32, y: 14.5 })");
    for (const d of DEFS) await run(page, `__scrim.ext.projectiles.define(${js(d)})`);
    await warmUp(page);
    // The rocket: east along the courtyard into the low walls' corner at x 39.
    const rocket = await launch(page, "test-rocket", 25.5, 13.5, 1.2, 25, 0, 0);
    await hold(page, 0.12);
    await snap("rocket-motor");
    const early = (await flying(page)).find((p) => p.id === rocket);
    console.log(`[proj] rocket at 0.12 s: ${js(early)}`);
    if (!early || early.speed < 30) fail("the rocket's motor did not push it");
    await stepUntil(page, "(fx().events.explode || 0) > 0", 2);
    await hold(page, 3 / 64);
    await snap("rocket-blast");
    await hold(page, 1.5);
    // The 40 mm round: flat and fast onto the sand some 20 m off.
    await launch(page, "test-40mm", 25.5, 15.5, 1.2, 55, 0, 2);
    await hold(page, 0.15);
    await snap("40mm-flight");
    await stepUntil(page, "(fx().events.explode || 0) > 1", 2);
    await hold(page, 3 / 64);
    await snap("40mm-blast");
    await hold(page, 1.5);
    // The mortar shell: up high, dropping onto the paved square ~5 s later; it announces itself 1.5 s before.
    const shell = await launch(page, "test-shell", 22.5, 17.5, 1.2, 1.6, 0, 25);
    await hold(page, 0.25);
    await snap("shell-rising");
    await stepUntil(page, `(() => { const p = __scrim.ext.projectiles.flying().find((q) => q.id === ${shell}); return !p || p.z < 6; })()`, 5);
    await snap("shell-falling");
    await stepUntil(page, "(fx().events.explode || 0) > 2", 3);
    await hold(page, 3 / 64);
    await snap("shell-blast");
    await hold(page, 1.5);
    // A round fired at the floor 3 m off strikes before it arms: a dud, tumbling to rest.
    const dud = await launch(page, "test-40mm", 27.5, 12.5, 1.2, 45, 0, -15);
    await hold(page, 1);
    const lying = (await flying(page)).find((p) => p.id === dud);
    console.log(`[proj] dud after 1 s: ${js(lying)}`);
    if (!lying?.dud) fail("the round that struck unarmed is no dud");
    await snap("dud");
    const s = await stats(page);
    console.log(`[proj] effects: ${js(s.events)}`);
    if ((s.events.explode ?? 0) !== 3) fail(`expected 3 blasts, saw ${s.events.explode ?? 0}`);
  },
};
