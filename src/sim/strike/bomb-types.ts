/**
 * Strike's bomb (docs/plan M6.4): the shapes of what it is. The bomb is data (BOMBS, content/strike-bomb.ts: how long
 * it takes to plant and to defuse, its fuse, the tempo of its beeps, its blast) and one entity kind (bomb.ts) that
 * lives through a round as one thing in four states:
 *
 *     carried ──▶ dropped ──▶ carried …        (one attacker carries it; a death drops it; an attacker takes it up)
 *     carried ──▶ planted ──▶ defused          (E held in a site; the fuse runs; E held by a defender)
 *                    └─────▶ (gone: it blew)
 *
 * The round machine knows nothing of it (sim/strike/objective.ts: the hooks the bomb says its word through).
 */
import type { BlastPayload } from "../projectiles/types";
import type { Entity } from "../world/entity";

/** The id of the bomb's entity kind (sim/world/kinds.ts). */
export const BOMB_KIND = "bomb";

/** What state the bomb is in. */
export const BOMB_STATE = { Carried: "carried", Dropped: "dropped", Planted: "planted", Defused: "defused" } as const;
export type BombState = (typeof BOMB_STATE)[keyof typeof BOMB_STATE];

/** What a held E is for on the bomb (`Soldier.busy.what`, the `busy` event; the dial's label is by it). */
export const PLANT_BOMB = "plant-bomb";
export const DEFUSE_BOMB = "defuse-bomb";

/** How long a defuse takes: bare-handed, and with the kit (a carried item tagged `tool`). */
export interface DefuseDef {
  readonly time: number;
  readonly kit: number;
  /** The tag of the carried item that makes it shorter (content/strike-bomb.ts: "defuse"). */
  readonly tool: string;
}

/**
 * One kind of bomb (BOMBS).
 *
 * The beeps: `beeps` is a table of [seconds left, seconds between two beeps], from the fuse's start down to its end,
 * the gap between two rows moving linearly with the time left — slow at first and quickening to a whine.
 */
export interface BombDef {
  readonly id: string;
  /** As the HUD prints it. */
  readonly name: string;
  /** s E is held in a site to plant it. */
  readonly plantTime: number;
  /** s the fuse runs from the moment it is planted. */
  readonly fuse: number;
  readonly defuse: DefuseDef;
  readonly beeps: readonly (readonly [left: number, gap: number])[];
  /** A beep is a `noise` (sim/noise.ts): how far a bot goes to look for it, how far an ear still makes it out (m), and how high it is (m). */
  readonly beep: { readonly reach: number; readonly audible: number; readonly z: number };
  /** How far in front of its planter it is put down (m), where that is still inside the site. */
  readonly ahead: number;
  /** Its blast: it kills what is near (sim/projectiles/blast.ts). */
  readonly blast: BlastPayload;
}

/** The bomb in the world (the `bomb` kind, bomb.ts): there is one a round, from the freeze until it goes off. */
export interface BombEntity extends Entity {
  /** Its definition (BOMBS). */
  def: string;
  /** BOMB_STATE. */
  state: string;
  /** The soldier who carries it (-1: nobody does: it lies, is planted or defused). */
  carrier: number;
  /** The soldier who planted it (-1: not planted yet), the site it was planted in ("A"; "" before), and the sim time (s) it was. */
  by: number;
  site: string;
  plantedAt: number;
  /** The sim time (s) its fuse runs out (-1: none runs). */
  until: number;
  /** The soldier working at its defusal now (-1: nobody). */
  defuser: number;
  /** The sim time (s) of its next beep (the server's own). */
  beepAt: number;
}
