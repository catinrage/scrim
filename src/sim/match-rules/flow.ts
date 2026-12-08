/** Match lifecycle policies for custom games; existing modes retain their defaults. */
export interface MatchFlowRules {
  /** Off: newcomers watch their chosen side until joining opens again. */
  joinInProgress: boolean;
  /** Keep an ended match playable during its intermission, without a results card. */
  playAfterEnd: boolean;
  /** Seek better, sufficiently loaded loose weapons when safe. */
  botsScavenge: boolean;
  /** Seconds a dropped human player's seat, score and Strike economy are held (mp.seat_hold_s; 0: off). */
  seatHoldS: number;
  /** Dota-style shared ally vision: living teammates lift your fog of war and share live line of sight. */
  sharedVision: boolean;
}

export const DEFAULT_MATCH_FLOW: MatchFlowRules = { joinInProgress: true, playAfterEnd: false, botsScavenge: false, seatHoldS: 90, sharedVision: false };
