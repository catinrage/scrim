/** Match lifecycle policies for custom games; existing modes retain their defaults. */
export interface MatchFlowRules {
  /** Off: newcomers watch their chosen side until joining opens again. */
  joinInProgress: boolean;
  /** Keep an ended match playable during its intermission, without a results card. */
  playAfterEnd: boolean;
  /** Seek better, sufficiently loaded loose weapons when safe. */
  botsScavenge: boolean;
}

export const DEFAULT_MATCH_FLOW: MatchFlowRules = { joinInProgress: true, playAfterEnd: false, botsScavenge: false };
