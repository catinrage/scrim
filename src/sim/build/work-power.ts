/**
 * WORKS "power" (sim/build/types.ts `PowerWork`): a generator's power plant. While standing whole it runs (`on`),
 * powering every friendly building within `BuildingDef.power.gives` (sim/build/power.ts). Its client drawer spins its
 * cooling fan, shows its running lamp and draws its power ring on the plan ghost; audio/build-loops.ts hums softly
 * beside it. On destruction `BuildingDef.explosion` detonates violently (sim/build/harm.ts).
 */
import { say } from "./say";
import type { PowerWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

export interface PowerState extends WorkState {
  /** Running (standing whole). */
  on: boolean;
}

export const POWER: WorkBehaviour<PowerWork, PowerState> = {
  kind: "power",
  init: () => ({ on: false }),
  built(ctx, e, _def, _work, st) {
    st.on = true;
    say(ctx, e, "gen-on");
  },
  step(_ctx, _e, _def, _work, st) {
    st.on = true;
  },
  ended(_ctx, _e, _def, _work, st) {
    st.on = false;
  },
};
