/**
 * Test-only projectiles and launchers (foundation P4.2; not a test file
 * itself): a rocket, a 40 mm round and a mortar shell as the Phase 5 and 7
 * weapons will be — definitions away — plus a few that isolate one mechanic
 * (a slug that only strikes, a round that skips, a proximity fuze, a bottle
 * that breaks on impact). Under `test-` ids (outside the content hash), and
 * in the registries only for a test file that calls `useProjectileFixtures()`
 * at its top: out again when that file is done (tests/test-defs.ts).
 */
import { AMMO, ITEMS, PROJECTILES } from "../src/sim/content";
import type { AmmoDef, ItemDef, ProjectileAction } from "../src/sim/items/types";
import type { BlastPayload, ProjectileDef } from "../src/sim/projectiles/types";
import { withTestDefs } from "./test-defs";

const DEG = Math.PI / 180;

/** A blast of `damage` within `radius` m, shoving and carving, a bang of its own. */
const blast = (damage: number, radius: number): BlastPayload => ({
  kind: "blast",
  damage,
  radius,
  lift: 0.2,
  bodyZ: 1,
  penetration: 0.8,
  push: true,
  carve: true,
  tiles: 0,
  bang: { near: 3, far: 16, throughWall: 0.5, min: 0.05, z: 1 },
});

/** An RPG-like rocket: 150 m/s² for 0.8 s up to 130 m/s, a slight wobble; armed at 5 m; self-destructs at 6 s. */
export const ROCKET: ProjectileDef = {
  id: "test-rocket",
  motion: "rocket",
  radius: 0.05,
  gravity: 9.8,
  drag: 0.05,
  thrust: { accel: 150, burn: 0.8, top: 130, wobble: 0.015, wobbleRate: 3 },
  arm: { distance: 5, time: 0 },
  fuse: 6,
  trigger: "impact",
  hitsBodies: true,
  tumble: 6,
  payload: blast(120, 4),
};

/** A 40 mm grenade round: a flat ballistic flight, armed at 12 m (a dud before), no fuse. */
export const ROUND_40MM: ProjectileDef = {
  id: "test-40mm",
  motion: "ballistic",
  radius: 0.02,
  gravity: 9.8,
  drag: 0.02,
  bounce: { substeps: 4, wallRestitution: 0.3, wallFriction: 0.3, floorRestitution: 0.25, floorFriction: 1.2, rollSpeed: 1, quietImpact: 0.4 },
  arm: { distance: 12, time: 0 },
  fuse: -1,
  trigger: "impact",
  hitsBodies: true,
  tumble: 12,
  payload: blast(90, 3.5),
};

/** A mortar shell: a high ballistic arc, armed at 20 m, announced 1.5 s before it strikes. */
export const SHELL: ProjectileDef = {
  id: "test-shell",
  motion: "ballistic",
  radius: 0.04,
  gravity: 9.8,
  drag: 0.004,
  arm: { distance: 20, time: 0 },
  fuse: -1,
  trigger: "impact",
  hitsBodies: true,
  tumble: 0,
  incoming: 1.5,
  payload: blast(150, 6),
};

/** A slug that only strikes: armed at once, no drag, nothing when it goes off (the tunnelling tests follow it to the wall). */
export const SLUG: ProjectileDef = {
  id: "test-slug",
  motion: "ballistic",
  radius: 0.01,
  gravity: 9.8,
  drag: 0,
  fuse: -1,
  trigger: "impact",
  hitsBodies: true,
  tumble: 0,
  payload: { kind: "none" },
};

/** A round that skips once off a surface met at less than 20°, keeping 60 % of its speed. */
export const SKIPPER: ProjectileDef = { ...SLUG, id: "test-skipper", skip: { count: 1, angle: 20 * DEG, keep: 0.6 } };

/** A proximity-fuzed round: armed at 3 m, it goes off 1.5 m from a body; a 10 s fuse. */
export const PROX: ProjectileDef = {
  id: "test-prox",
  motion: "ballistic",
  radius: 0.03,
  gravity: 0,
  drag: 0,
  arm: { distance: 3, time: 0 },
  fuse: 10,
  trigger: "fuse",
  proximity: 1.5,
  hitsBodies: false,
  tumble: 0,
  payload: blast(60, 2.5),
};

/** A bottle: thrown and bouncing like a grenade, it breaks at its first contact (a Molotov's, the payload aside). */
export const BOTTLE: ProjectileDef = {
  id: "test-bottle",
  motion: "bounce",
  radius: 0.05,
  gravity: 9.8,
  drag: 0,
  bounce: { substeps: 4, wallRestitution: 0.4, wallFriction: 0.2, floorRestitution: 0.3, floorFriction: 0.5, rollSpeed: 1, quietImpact: 0.4 },
  fuse: -1,
  trigger: "impact",
  hitsBodies: false,
  tumble: 10,
  payload: { kind: "none" },
};

/** A 40 mm round that loads a slug instead (what a launcher fires is its ammunition's projectile). */
const SLUG_ROUND: AmmoDef = { id: "test-slug-round", name: "Test slug round", penetration: 0.5, projectile: SLUG.id };
const ROUND: AmmoDef = { id: "test-40mm-round", name: "Test 40 mm", penetration: 0.5, projectile: ROUND_40MM.id };

/** A launcher item firing `projectile` at `speed` with `pitch`. */
function launcher(id: string, projectile: string, speed: number, pitch: ProjectileAction["pitch"], ammo: readonly string[]): ItemDef {
  return {
    id,
    name: id,
    category: "heavy",
    tags: ["launcher"],
    weight: 3,
    runSpeed: 4.6,
    drawTime: 0.6,
    stack: 1,
    droppable: true,
    aim: pitch === "level" ? "chest" : "floor",
    ammo: { types: ammo, magazine: 3, reserve: 6, reload: { kind: "mag", time: 2 } },
    fire: {
      kind: "projectile",
      trigger: { press: "press", rpm: 60 },
      projectile,
      speed,
      pitch,
      spread: { base: 0, moving: 0, perShot: 0, max: 0, recovery: 1 },
      recoil: [0],
      recoilJitter: 0,
    },
  };
}

/** A throwable bottle (a Molotov's throw, its fire aside): pinned on Fire, thrown at the cursor on its release. */
export const BOTTLE_ITEM: ItemDef = {
  id: "test-bottle-item",
  name: "Test bottle",
  category: "grenade",
  tags: ["grenade"],
  weight: 0.6,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: false,
  aim: "floor",
  fire: { kind: "throw", projectile: BOTTLE.id, pin: 0.2, swing: 0.35, redraw: 0.6 },
};

/** A grenade launcher (low arcs onto the aim point), a mortar (high arcs), an RPG (level). */
export const GL = launcher("test-gl", ROUND_40MM.id, 76, "solve-low", [ROUND.id, SLUG_ROUND.id]);
export const MORTAR = launcher("test-mortar", SHELL.id, 40, "solve-high", ["9mm"]);
export const RPG = launcher("test-rpg", ROCKET.id, 25, "level", ["9mm"]);

/** Register every fixture for the test file that calls this (at its top level); they are removed when it is done. */
export function useProjectileFixtures(): void {
  withTestDefs(PROJECTILES, ROCKET, ROUND_40MM, SHELL, SLUG, SKIPPER, PROX, BOTTLE);
  withTestDefs(AMMO, ROUND, SLUG_ROUND);
  withTestDefs(ITEMS, GL, MORTAR, RPG, BOTTLE_ITEM);
}
