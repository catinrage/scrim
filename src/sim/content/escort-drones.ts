/** Autonomous escort kits: one drone framework, roles and tuning supplied by definitions. */
import type { DroneDef } from "../drone/types";
import type { ItemDef } from "../items/types";
import type { MountDef } from "../seats/types";

export const ESCORT_ROLES = [
  { id: "assault-drone", name: "Assault Drone", role: "assault", speed: 10, hp: 110, range: 22, weapon: "carbine", aimDelay: 0.25, turn: 4.5 },
  { id: "heavy-drone", name: "Heavy Drone", role: "heavy", speed: 7, hp: 180, range: 26, weapon: "m249", aimDelay: 0.4, turn: 2.8 },
  { id: "medic-drone", name: "Medic Drone", role: "medic", speed: 10, hp: 100, range: 6, heal: 6, healDelay: 1.5 },
  { id: "scout-drone", name: "Scout Drone", role: "scout", speed: 13, hp: 70, range: 30, scout: true },
  { id: "shield-drone", name: "Shield Drone", role: "shield", speed: 9, hp: 360, range: 6, shield: 0.6 },
] as const;

export function escortDefs(base: DroneDef): DroneDef[] {
  const { screen, ...airframe } = base;
  return ESCORT_ROLES.map(role => ({
    ...airframe, id: role.id, name: role.name, seats: [],
    mounts: "weapon" in role ? [{ item: role.weapon, at: { x: 0.2, y: 0, z: -0.12 }, arc: Math.PI, turn: role.turn, reach: 0.45 } satisfies MountDef] : [],
    cruise: 4.5, minAlt: 4.5, maxAlt: 4.5, speed: role.speed, hp: role.hp, battery: 90,
    bombs: 0, spinUp: 0.45, range: 80,
    escort: { kit: role.id, range: role.range, offset: "weapon" in role ? 2.3 : 1.8,
      ...("weapon" in role ? { aimDelay: role.aimDelay } : {}),
      ...("heal" in role ? { heal: role.heal, healDelay: role.healDelay } : {}), ...("scout" in role ? { scout: true } : {}), ...("shield" in role ? { shield: role.shield } : {}) },
  }));
}

export const ESCORT_ITEMS: readonly ItemDef[] = ESCORT_ROLES.map(role => ({
  id: role.id, name: role.name, category: "deployable", tags: ["gadget", "escort-drone"], weight: 1.5,
  runSpeed: 4.8, drawTime: 0.45, stack: 1, droppable: "hand", aim: "floor",
  fire: { kind: "deploy", entity: "drone", def: role.id, place: "ahead", reach: 0.9, time: 0.7, maxOwned: 1, sky: true, breaks: { hurt: true } },
}));
