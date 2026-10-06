/**
 * Nightfall's sound under everything (audio/mode-sounds.ts MODE_SOUNDS; the night: sim/nightfall/): a low dread bed —
 * a cluster of low notes a semitone apart, felt more than heard, slow brown air, now and then something far off (a
 * cry, a dog, knocks on metal) — that thickens toward midnight and thins as dawn comes. Its level is the night's
 * (audio/mode-loops.ts: less of it under a roof, none by day) times `nightDread`.
 */
import { smoothstep } from "../core/math";
import { hoursForward, nightShare } from "../sim/nightfall/night";
import { nightfallOf } from "../sim/nightfall/state";
import { NIGHTFALL_MODE, NIGHTFALL_RESULT } from "../sim/nightfall/types";
import type { AlarmView, ModeSound } from "./mode-sounds";
import { NIGHT_FAR_SOUNDS } from "./synth-nightfall";

/**
 * How much of the dread there is: `dusk` of it as the night falls, all of it at midnight, `dawn` taken off it over
 * the night's last `last` share; once the night is over, `over` of it after a dawn, `taken` after the night has them all.
 */
export const DREAD = { dusk: 0.3, dawn: 0.45, last: 0.4, over: 0.12, taken: 0.7 } as const;

/** How thick the dread is now (0..1), by the night's state: thickening toward midnight, thinning toward dawn. */
export function nightDread(state: AlarmView): number {
  const st = nightfallOf(state);
  if (!st) return 0;
  if (st.result === NIGHTFALL_RESULT.Dawn) return DREAD.over;
  if (st.result === NIGHTFALL_RESULT.Fallen) return DREAD.taken;
  const share = nightShare(state.time, st);
  const midnight = Math.min(1, hoursForward(st.duskHour, 0) / Math.max(1e-3, hoursForward(st.duskHour, st.dawnHour)));
  const toward = smoothstep(0, Math.max(1e-3, midnight), share);
  const thinning = smoothstep(1 - DREAD.last * (1 - midnight), 1, share);
  return DREAD.dusk + (1 - DREAD.dusk) * toward - DREAD.dawn * thinning;
}

export const NIGHTFALL_SOUND: ModeSound = {
  id: NIGHTFALL_MODE,
  bed: {
    hum: {
      parts: [
        ["sine", 41.2, 0.4],
        ["sine", 43.65, 0.34],
        ["triangle", 61.7, 0.12],
        ["sawtooth", 82.4, 0.05],
      ],
      top: 150,
      gain: 0.02,
    },
    air: { freq: 140, q: 0.8, breath: 0.03, depth: 0.7, gain: 0.075 },
    far: { every: [14, 32], gain: 0.05, sounds: NIGHT_FAR_SOUNDS },
  },
  swell: nightDread,
};
