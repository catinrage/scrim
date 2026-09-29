/**
 * The portal gun (ROADMAP Phase 4; docs/tracks/portal.md): a heavy-category
 * item (key 5) whose Fire launches a blue portal bolt and whose Alt an orange
 * one — fast bolts of energy (the ballistic motion with no gravity: straight
 * and level at chest height, over low cover, 75 m/s, gone after 1.1 s) that
 * open their end of the firer's pair where they strike a wall face (the
 * `portal` payload, sim/portals/place.ts) and fizzle anywhere else. They pass
 * soldiers by (a bolt only ever opens a portal), and fly through linked
 * portals like anything else — a portal can be shot through a portal.
 *
 * Its cell holds two charges that come back by themselves (`regen`, the
 * laser rifle's rule): no reloads, no reserve. Its sizes are Portal's: an
 * opening 1.2 m wide and 2.1 m tall (the ellipse from −0.05 to 2.05 m: the
 * floor's edge, under a 2.2 m wall's top), on walls and tall blocks only.
 * No bot hints: bots never take it up.
 */
import type { AmmoDef, ItemDef, ProjectileAction } from "../items/types";
import type { ProjectileDef } from "../projectiles/types";
import type { PortalPayload } from "../portals/types";

/** The gun's cell: a charge per portal. */
export const PORTAL_AMMO: readonly AmmoDef[] = [{ id: "portal-cell", name: "Portal charge", penetration: 0 }];

/**
 * Both ends' opening — 0.6 m either side, from −0.05 to 2.05 m up, on a face
 * at least 2.2 m tall — and window: an eye in front of one end sees 3.2 m out
 * in front of the other, 1.9 m either side of it (sim/portals/sight.ts; what
 * the client draws).
 */
const OPENING = { half: 0.6, bottom: -0.05, top: 2.05, wall: 2.2, reach: 3.2, wide: 1.9 } as const satisfies Omit<PortalPayload, "kind" | "end">;

/** A bolt: a 5 cm point flying straight (no gravity, no drag) until it strikes something, or for 1.1 s (82 m). */
const BOLT = { motion: "ballistic", radius: 0.05, gravity: 0, drag: 0, fuse: 1.1, trigger: "impact", hitsBodies: false, tumble: 0 } as const;

/** The blue end's bolt (Fire) and the orange end's (Alt). */
export const PORTAL_BLUE: ProjectileDef = { id: "portal-blue", ...BOLT, payload: { kind: "portal", end: 0, ...OPENING } };
export const PORTAL_ORANGE: ProjectileDef = { id: "portal-orange", ...BOLT, payload: { kind: "portal", end: 1, ...OPENING } };

export const PORTAL_PROJECTILES: readonly ProjectileDef[] = [PORTAL_BLUE, PORTAL_ORANGE];

/** A shot of the gun: a press a bolt (2.5 a second at most), level from the chest, dead accurate. */
const shot = (projectile: string): ProjectileAction => ({
  kind: "projectile",
  trigger: { press: "press", rpm: 150 },
  projectile,
  speed: 75,
  pitch: "level",
  spread: { base: 0.002, moving: 0.012, perShot: 0, max: 0.012, recovery: 1 },
  recoil: [0],
  recoilJitter: 0,
});

export const PORTAL_GUN: ItemDef = {
  id: "portal-gun",
  name: "Portal gun",
  category: "heavy",
  tags: ["portal"],
  weight: 2.4,
  runSpeed: 5.0,
  drawTime: 0.6,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["portal-cell"], magazine: 2, reserve: 0, reload: { kind: "none" }, regen: 3 },
  fire: shot("portal-blue"),
  alt: shot("portal-orange"),
};

export const PORTAL_ITEMS: readonly ItemDef[] = [PORTAL_GUN];
