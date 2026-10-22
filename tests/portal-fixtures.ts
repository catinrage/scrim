/**
 * The portal gun's test yard and helpers (not a test file itself): a 30 × 20
 * yard with a long wall across the north (W1: x 4–11 at y 4, its south face
 * on the line y = 5), a long wall down the east (W2: x 24 at y 8–14, its west
 * face on the line x = 24), a short stub of wall (x 12 at y 13: one tile, too
 * short for an opening), a low crate block (x 4 at y 10) and a tall block's
 * row in the south (x 6–9 at y 17, 3 m, its north face on y = 17).
 */
import { PORTAL_BLUE, PORTAL_ORANGE } from "../src/sim/content/portal";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { launchProjectile } from "../src/sim/projectiles/launch";
import type { ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { PortalPayload } from "../src/sim/portals/types";
import { PORTAL, spawnPortal } from "../src/sim/portals/portal";
import type { PortalEntity } from "../src/sim/portals/types";
import type { Sim } from "../src/sim/sim";
import { AIM_HEIGHT, TICK_DT } from "../src/sim/types";

export const PORTAL_YARD_DEF: MapDef = {
  id: "test-portals",
  name: "Portal Yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H............................H",
    "H.A.......................B..H",
    "H............................H",
    "H...########.................H",
    "H............................H",
    "H............................H",
    "H............................H",
    "H.......................#....H",
    "H.......................#....H",
    "H...x...................#....H",
    "H.......................#....H",
    "H.......................#....H",
    "H...........#...........#....H",
    "H.......................#....H",
    "H............................H",
    "H............................H",
    "H.....HHHH...................H",
    "H............................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
export const PORTAL_YARD = parseMap(PORTAL_YARD_DEF);

/** The blue bolt's payload (both ends share the numbers). */
export const PAYLOAD = PORTAL_BLUE.payload as PortalPayload;
export const ORANGE_PAYLOAD = PORTAL_ORANGE.payload as PortalPayload;

/** Open `owner`'s portal `end` straight on a face (a sandbox shortcut: what a bolt's payload would place). */
export function openPortal(sim: Sim, owner: number, end: number, x: number, y: number, nx: number, ny: number, lo: number, hi: number, team = 0): PortalEntity {
  const tx = nx !== 0 ? (nx > 0 ? x - 1 : x) : Math.floor(x);
  const ty = nx !== 0 ? Math.floor(y) : ny > 0 ? y - 1 : y;
  return spawnPortal(sim, owner, team, { ...PAYLOAD, end }, { x, y, nx, ny, tx, ty, lo, hi });
}

/** Blue on W1's south face at x = 8 (facing +y), orange on W2's west face at y = 11 (facing −x): a linked pair of `owner`'s. */
export function yardPair(sim: Sim, owner: number): [PortalEntity, PortalEntity] {
  return [openPortal(sim, owner, 0, 8, 5, 0, 1, 4, 12), openPortal(sim, owner, 1, 24, 11, -1, 0, 8, 15)];
}

/** Every open portal. */
export const openPortals = (sim: Sim): readonly PortalEntity[] => sim.world.all(PORTAL);

/** Launch a portal bolt of `end` for `owner` from (x, y) along `yaw` (a sandbox action), level at chest height. */
export function bolt(sim: Sim, owner: number, end: number, x: number, y: number, yaw: number, z = AIM_HEIGHT, pitch = 0, fuse?: number): ProjectileEntity {
  const def = end === 0 ? PORTAL_BLUE : PORTAL_ORANGE;
  const speed = 75;
  const h = speed * Math.cos(pitch);
  const f = fuse !== undefined ? { fuse } : {};
  return launchProjectile(sim, { def: def.id, item: "portal-gun", owner, team: 0, x, y, z, vx: Math.cos(yaw) * h, vy: Math.sin(yaw) * h, vz: speed * Math.sin(pitch), angle: yaw, soldierId: owner, ...f })!;
}

export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
