/**
 * The shapes of team pings (sim/pings.ts): a kind's definition (content/pings.ts, the PINGS registry), what a bot does
 * about one (sim/bot-orders.ts) and a ping up in the state (`SimState.pings`). Types only.
 */

/** What a player's bot teammates do about a ping of a kind (sim/bot-orders.ts). */
export interface PingOrderDef {
  /** "go": walk there and wait a while; "check": walk there and look round; "hold": walk there, stay and watch outward. */
  readonly order: "go" | "check" | "hold";
  /** At most this many answer: the nearest to the spot, within `reach` m of it or of the pinger. */
  readonly count: number;
  readonly reach: number;
  /** Seconds before they give it up, and seconds they stay once there. */
  readonly time: number;
  readonly stay: number;
}

/** A kind of ping (PINGS): what it means to the sim. How it looks and sounds is the client's (client/looks/ping-looks.ts). */
export interface PingDef {
  readonly id: string;
  /** Seconds it lasts (one riding an enemy at least this long). */
  readonly life: number;
  /**
   * What it rides (absent: the spot on the ground): "enemy" — an enemy the pinger's side sees: it follows it while they
   * see it, then holds `hold` s where it was last seen —, "thing" — something E acts on (sim/world/interact.ts: a weapon
   * on the floor, a crate, a gun, a vehicle): it follows it while it is there.
   */
  readonly attach?: "enemy" | "thing";
  readonly hold?: number;
  /** Pinged on an enemy the pinger's side sees / on a thing E acts on, it becomes this kind (one that rides it). */
  readonly onEnemy?: string;
  readonly onThing?: string;
  /** A riding kind asked for with nothing to ride: this kind instead, on the spot. */
  readonly fallback?: string;
  /** What the pinger's bot teammates do about it, when a player pinged it; absent: nothing. */
  readonly bots?: PingOrderDef;
}

/** A ping up (`SimState.pings`). Every field is always present (the state is hashed). */
export interface TeamPing {
  /** Its own counter (`SimState.nextPingId`), never an entity's. */
  readonly id: number;
  /** Who pinged it, and their team then: it shows to them and their allies (sim/pings.ts `pingSeenBy`). */
  readonly by: number;
  readonly team: number;
  /** Its kind (PINGS). */
  readonly kind: string;
  /** Where (m): what it rides while it follows it. */
  x: number;
  y: number;
  /** What it rides: an enemy soldier's id or an entity's; -1: the spot on the ground. */
  readonly target: number;
  /** Its target is in sight (an enemy: the pinger's side sees it) or still there (a thing) this tick. */
  seen: boolean;
  /** When it was placed, and when it goes (sim time, s): one riding an enemy goes `hold` s after it was last seen. */
  readonly at: number;
  until: number;
}
