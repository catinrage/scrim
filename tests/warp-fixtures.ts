/**
 * The jumps' test yard and helpers (not a test file itself): a 24 × 11 yard with a low crate (x 7, y 4), a block of
 * wall two tiles thick (x 13–14, y 4–5), a barrel (x 20, y 4) and a strip of covered floor (x 8–11, y 7: a roof over
 * it). Spawns: A (team 0), B (team 1).
 */
import { BUTTON, type Command } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { PROJECTILE, spawnProjectile, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { cmd, runTicks, type Logged } from "./sim-fixtures";

export const WARP_YARD_DEF: MapDef = {
  id: "test-warp",
  name: "Warp Yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHH",
    "H......................H",
    "H.A....................H",
    "H......................H",
    "H......x.....##.....o..H",
    "H............##........H",
    "H......................H",
    "H.......----...........H",
    "H......................H",
    "H....................B.H",
    "HHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
export const WARP_YARD = parseMap(WARP_YARD_DEF);

export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** Every projectile of definition `def` in the world. */
export const flying = (sim: Sim, def: string): readonly ProjectileEntity[] => sim.world.all(PROJECTILE).filter((p) => p.def === def);

/** Put a projectile of `def`, `owner`'s, down at rest at (x, y, z) (a sandbox shortcut: what a throw would leave lying). */
export function lay(sim: Sim, def: string, owner: Soldier, x: number, y: number, z = 0, item = def): ProjectileEntity {
  return spawnProjectile(sim, { def, item, owner: owner.id, team: owner.team, x, y, z, vx: 0, vy: 0, vz: 0 });
}

/** Throw what `s` holds `dist` m along `aim`: Fire held until the pin is out (`pin` s), then let go, and `after` s more. */
export function toss(sim: Sim, s: Soldier, aim: number, dist: number, pin = 0.25, after = 0.1): Logged[] {
  const held = ticks(pin);
  return runTicks(sim, held + ticks(after), (i) => new Map([[s.id, cmd({ aimAngle: aim, aimDist: dist, buttons: i < held ? BUTTON.Fire : 0 })]]));
}

/** One press of `buttons` by `s` (a tick down, a tick up), with `base` held under it. */
export function press(sim: Sim, s: Soldier, buttons: number, base: Partial<Command> = {}): Logged[] {
  return runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: s.aim, ...base, buttons: i === 0 ? buttons : 0 })]]));
}
