/**
 * The thief's sap (Heist: the owner, 2026-10-24 — "takedowns"): a leather blackjack. In hand, Fire (or E) held for
 * 0.8 s from behind a guard who does not turn round or step away puts him out cold (`out`) for a minute: down where he
 * stood, he sees, hears and does nothing (`senseless`: sim/guards/brain.ts). A fellow guard who finds the body raises
 * the alarm (sim/heist/alarm.ts `reportBody`), and so does he as he comes to, unless he was found. One stunned is out
 * from any side. It is a restraint with a hold of its own (sim/items/restrain.ts): nothing is locked on him.
 *
 * APPEND-ONLY, like every content list.
 */
import type { StatusDef } from "../damage/types";
import type { ItemDef } from "../items/types";

/** How long a takedown keeps a guard down (s). */
export const SAP_OUT = 60;

export const SAP: ItemDef = {
  id: "sap",
  name: "Sap",
  category: "melee",
  tags: ["blunt", "sap"],
  weight: 0.35,
  runSpeed: 5.0,
  drawTime: 0.2,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  fire: {
    kind: "restrain",
    time: 0.8,
    reach: 1.3,
    needs: "stunned",
    status: "out",
    breaks: { speed: 0.9, hurt: true },
    // From within 60° of straight behind him; he steps 0.35 m off, or turns 45°, and it is lost.
    behind: { arc: Math.PI / 3, move: 0.35, turn: Math.PI / 4 },
    hold: SAP_OUT,
  },
};

/** Out cold: down on the floor where it fell, its hands and its mind still, for as long as the blow's dose names. */
export const KNOCKED_OUT: StatusDef = {
  id: "out",
  stack: "refresh",
  maxAmount: 1,
  hold: 1,
  decay: 0,
  keepOnDeath: false,
  cleansedBy: [],
  blockedBy: [],
  holds: true,
  disarms: true,
  senseless: true,
};
