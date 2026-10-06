/**
 * Beacon's loading tips (ui/tips/tips.ts takes them into TIPS), each true of the mode as it is — the code it speaks of
 * named beside it.
 */
import { BEACON_MODE } from "../../sim/beacon/types";
import type { Tip } from "./deck";

const BEACON = [BEACON_MODE] as const;

export const BEACON_TIPS: readonly Tip[] = [
  // sim/beacon/score.ts, content/beacon.ts BEACON_SCORE (1 a second, 2 with three or more) and BEACON_OPTIONS.scoreLimit 200
  { id: "beacon-score", modes: BEACON, text: "Each second your side alone has someone alive in the beacon's light, it scores a point; two with three or more of you there. First to 200 wins." },
  // sim/beacon/score.ts: contested, nobody scores; the one left alone starts its count afresh
  { id: "beacon-contested", modes: BEACON, text: "With both sides in the light, nobody scores. Clear the ring, and your side's count starts again." },
  // sim/beacon/cycle.ts, content/beacon.ts BEACON_OPTIONS (moveEvery 60, warn 10, gap 3)
  { id: "beacon-moves", modes: BEACON, text: "The beacon moves every minute. Where it goes next is shown ten seconds before: leave early and be there first." },
  // sim/beacon/beacon.ts (its pool is a lamp's for the dark rule), sim/dark-sight.ts, content/beacon.ts BEACON_HOURS.dusk
  { id: "beacon-seen", modes: BEACON, text: "At dusk whoever stands in the beacon's pool is seen from far off, and whoever stands outside it only up close. Hold the ring from the dark round it." },
  // sim/beacon/rules.ts: level at the time limit, sudden death; still level after two minutes, a draw
  { id: "beacon-sudden", modes: BEACON, text: "Level when time runs out? Sudden death: the next point wins the match." },
];
