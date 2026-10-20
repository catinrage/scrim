/** A short steel club hammer: a damaging swing and a committed, non-damaging concussion strike. */
import type { StatusDef } from "../damage/types";
import type { ItemDef } from "../items/types";

const CONTACT = { damageType: "melee", reach: 1.15, height: 1.1 } as const;

export const HAMMER: ItemDef = {
  id: "hammer", name: "Hammer", category: "melee", tags: ["blunt", "hammer"],
  weight: 2.2, runSpeed: 4.65, drawTime: 0.4, stack: 1, droppable: "hand", aim: "chest",
  fire: { kind: "melee", trigger: { press: "hold", rpm: 90 }, damage: 65, ...CONTACT, arc: 0.65, heavy: false },
  alt: { kind: "melee", trigger: { press: "hold", rpm: 48 }, damage: 0, ...CONTACT, arc: 0.45, heavy: true,
    windup: 0.2, status: { id: "concussed", hold: 1 } },
  bot: { range: 0, fireRange: 60, burst: [1, 1], role: "fight", reach: 1.3 },
};

/** A physical stun: held in place for a second, with no electrical effects or damage over time. */
export const CONCUSSED: StatusDef = {
  id: "concussed", stack: "max", maxAmount: 1, hold: 1, decay: 0,
  keepOnDeath: false, cleansedBy: [], blockedBy: [], holds: true, rigid: true, blocks: ["concussed"],
};
