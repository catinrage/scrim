/**
 * Doors as data (sim/doors/door.ts; docs/plan M14: "doors: open, closed, locked; they block sight and muffle
 * sound"). A definition says what its closed tile is made of, how long its leaf swings, whether it starts locked,
 * how long a lockpick takes on it and how far its sounds carry. Content fills these (content/doors.ts); its look is
 * the client's (client/looks/fixtures/); code never names a door.
 */
import type { WallName } from "../map-types";
import type { Entity } from "../world/entity";

export interface DoorDef {
  /** "wooden-door", "steel-door". */
  readonly id: string;
  readonly name: string;
  /**
   * What its closed tile is made of (map-types WALL): its surface for a round that strikes it (wood splinters, steel
   * rings) and its top between the wall's on either side.
   */
  readonly wall: WallName;
  /** s its leaf takes to swing open, and to swing shut: only then is the doorway closed. */
  readonly swing: number;
  /** It starts locked (a placement's `params.locked` says otherwise). */
  readonly locked: boolean;
  /** s a lockpick takes on its lock, E held (sim/world/interact.ts). */
  readonly pick: number;
  /** How far its sounds carry (m; sim/noise.ts): bots that near go and look. */
  readonly noise: DoorNoise;
}

export interface DoorNoise {
  /** Opened by someone who is not running. */
  readonly open: number;
  /** Shut by someone who is not running: its latch. */
  readonly shut: number;
  /** Thrown open, or slammed, by someone running. */
  readonly run: number;
  /** Its lock: giving to a pick or a key, or rattled by someone who has neither. */
  readonly lock: number;
}

/** A door in the world (sim/doors/door.ts): its record. */
export interface DoorEntity extends Entity {
  def: string;
  /** The tile it fills. */
  tx: number;
  ty: number;
  /** Where it is going: open, or shut. */
  open: boolean;
  /** How far its leaf has swung: 0 shut — its tile is wall — .. 1 open, moving toward `open` over its definition's `swing`. */
  swing: number;
  locked: boolean;
  /** Who opened or shut it last (a soldier's id; -1: nobody yet): its sounds are put down to them. */
  by: number;
  /** They were running: it is thrown open, or slams. */
  loud: boolean;
}
