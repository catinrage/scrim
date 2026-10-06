/**
 * MODE_SOUNDS: what a game mode keeps sounding (docs/plan M14: Heist's alarm and its night), by its id — as
 * MODE_HUDS is what its HUD shows (client/looks/mode-huds.ts). A code registry: a mode's loops are functions of its
 * state. The director's follower (audio/mode-loops.ts) plays whatever the mode in play has; a mode without an entry
 * has none, and sounds as it always did.
 *
 * - **A bed** under the world's ambience while it is night: the place's silence (audio/night-bed.ts).
 * - **A siren** while the mode says its alarm is up: its voice (audio/siren.ts), where its horns hang, how far it
 *   carries, and how far forward it sits as the alarm wears on.
 *
 * APPEND ONLY.
 */
import { SAFE } from "../sim/heist/safe";
import { alarmOn, heistOf, heistOn } from "../sim/heist/state";
import type { SimView } from "../sim/view";
import type { Point } from "./cue-table";
import type { NightBedDef } from "./night-bed";
import type { SirenVoice } from "./siren";
import type { Reach } from "./spatial";
import type { KnownState } from "../sim/known";
import { NIGHTFALL_SOUND } from "./mode-sound-nightfall";

/** What an alarm is read from: the sim's state. */
export type AlarmView = Readonly<Pick<KnownState, "mode" | "time">>;

export interface ModeSiren {
  readonly voice: SirenVoice;
  /** How far it carries from a horn: half as loud at `half` m, gone at `max` m. */
  readonly reach: Reach;
  /** Seconds since the alarm was last raised or renewed (a guard's clear sight); negative: no alarm is up. */
  since(state: AlarmView): number;
  /** Where its horns hang (m). */
  horns(sim: SimView): readonly Point[];
  /** It sits forward for this long after it is raised or renewed (s), then eases back to `settled` of its level over `ease` s. */
  readonly fresh: number;
  readonly ease: number;
  readonly settled: number;
}

export interface ModeSound {
  /** The mode it is of (the sim's MODES id). */
  readonly id: string;
  readonly bed?: NightBedDef;
  readonly siren?: ModeSiren;
  // appended (Nightfall: a dread that thickens toward midnight)
  /** How much of its bed is heard now (0..1), by the mode's state, over what the night gives it; absent: all of it. */
  readonly swell?: (state: AlarmView) => number;
}

/**
 * Heist: the depot's night — a transformer's hum behind the wall, the yard's air, something far off now and then —
 * and the alarm: a low, slow wail from where the safe is (its alarm box hangs by it), heard across the yard.
 */
const HEIST_SOUND: ModeSound = {
  id: "heist",
  bed: {
    hum: {
      parts: [
        ["sine", 49.6, 0.4],
        ["sine", 50.05, 0.34],
        ["sine", 99.4, 0.3],
        ["triangle", 148.7, 0.08],
      ],
      top: 240,
      gain: 0.012,
    },
    air: { freq: 210, q: 0.7, breath: 0.045, depth: 0.5, gain: 0.06 },
    far: { every: [16, 38], gain: 0.04 },
  },
  siren: {
    voice: { low: 430, high: 610, wail: 3.6, horn: 880, q: 1.1, top: 2000, turn: 0.42, away: 0.5, gain: 0.3 },
    reach: { half: 24, max: 260 },
    since(state) {
      const st = heistOf(state);
      return st && heistOn(st) && alarmOn(st) ? state.time - (st.alarmUntil - st.alarmTime) : -1;
    },
    horns: (sim) => sim.world.all(SAFE),
    fresh: 5,
    ease: 7,
    settled: 0.5,
  },
};

/** Every mode's sound, by mode id. */
export const MODE_SOUNDS: Readonly<Record<string, ModeSound>> = {
  [HEIST_SOUND.id]: HEIST_SOUND,
  [NIGHTFALL_SOUND.id]: NIGHTFALL_SOUND,
};

/**
 * How far forward a siren sits `since` s after its alarm was raised or renewed: 1 while it is fresh, easing to its
 * `settled` level; 0 with no alarm up.
 */
export function sirenLevel(siren: Pick<ModeSiren, "fresh" | "ease" | "settled">, since: number): number {
  if (since < 0) return 0;
  const k = Math.min(1, Math.max(0, (since - siren.fresh) / Math.max(1e-3, siren.ease)));
  // Smooth both ends: it does not step back all at once.
  const s = k * k * (3 - 2 * k);
  return 1 + (siren.settled - 1) * s;
}
