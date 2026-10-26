/**
 * Base war's state (sim/basewar/; the mode sim/teams/mode-basewar.ts): a match (sim/teams/match.ts) whose end is an
 * HQ wrecked, and for each side what the economy and the shield rule keep — plain JSON in `state.mode.state`, every
 * field always present, public (nothing of it is hidden: there is no fog in base war). Money is the players' own
 * (`Soldier.money`).
 */
import type { MatchState } from "../teams/match";

export const BASEWAR_MODE = "basewar";

/** A side: its HQ, its shield, what it has lost, its age, and what it is putting toward the next. */
export type BaseWarSide = {
  /** Its HQ's entity id (-1: none on the map). */
  hq: number;
  /** Is its HQ's shield up? */
  shield: boolean;
  /** Its buildings wrecked this match (its HQ not counted). */
  lost: number;
  /** Its HQ's age (1..AGE_MOST), the price of the next (0: the last is reached), and what its players have put toward it. */
  age: number;
  ageCost: number;
  toward: number;
  /** Its forward pads held now. */
  pads: number;
  /** Its living units (sim/units/: the HUD's; the cap counts them itself). */
  units: number;
  /** Its buildings that stand whole, by id (what a wreck is counted against). */
  standing: number[];
};

/** A forward pad: where it is, whose it is, who is taking it and how far, and what stands on it. */
export type BaseWarPad = {
  lane: number;
  order: number;
  x: number;
  y: number;
  /** The team that holds it (-1: nobody). */
  team: number;
  /** The team standing on it alone now (-1: nobody, or more than one), and for how long (s). */
  taker: number;
  taking: number;
  /** The building on it (-1: none). */
  building: number;
  // appended
  /**
   * How far from its middle (m) a side stands on it: PAD_RADIUS, or as far as its lane's street where the pad stands
   * beside it — squads walking their lane take the pad by passing it.
   */
  reach: number;
};

/** A player riding one of its side's units (sim/basewar/possess.ts): what the unit was, to give it back. */
export type BaseWarRider = {
  /** The soldier that rides it (the player's own). */
  soldier: number;
  /** Its UNITS id, its side, the player credited with what it does, its lane (its side's lane index; -1: none), its squad. */
  unit: string;
  team: number;
  owner: number;
  lane: number;
  squad: number;
};

export type BaseWarState = MatchState & {
  /** Its knobs (content/basewar.ts BASEWAR_OPTIONS), as the match plays them. */
  cap: number;
  startMoney: number;
  maxMoney: number;
  drip: number;
  dripPerAge: number;
  soldierBounty: number;
  shieldLosses: number;
  padTime: number;
  botEvery: number;
  /** Sim time of the next drip (each second). */
  nextDrip: number;
  /** Sim time of the bot commanders' next thought. */
  nextBot: number;
  /** Each team's side, in team order. */
  sides: BaseWarSide[];
  /** The map's forward pads, in its order. */
  pads: BaseWarPad[];
  /** Who rides a unit now (possession), in the order they took it. */
  riders: BaseWarRider[];
};

/** Base war's state in `state`, or null: another mode. */
export function baseWarOf(state: { readonly mode: { readonly id: string; readonly state: unknown } }): BaseWarState | null {
  return state.mode.id === BASEWAR_MODE ? (state.mode.state as BaseWarState) : null;
}
