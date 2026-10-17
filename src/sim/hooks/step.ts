/**
 * The step's own points (M10 SC2): `preStep` as a tick begins — its actions applied, its clock moved on, before anyone
 * thinks or moves — and `postStep` as it ends — everything moved, the tick's events told to the scripts that listen
 * (sim/scripts/bus.ts) —, while the tick is still under way: what a hook writes there (through the sim's own
 * functions) is part of the tick, hashed and replayed with it. Triggers: nothing is asked of them.
 */
import type { SimContext } from "../context";
import { notify, type HookList, type Notify } from "./list";

/** What a step's hook is told: the tick under way, and its sim time (s). */
export interface StepInfo {
  readonly tick: number;
  readonly time: number;
}

export type StepHook = Notify<StepInfo>;

/** The tick under way, told to `list`'s hooks (nothing is made when none is registered). */
export function tellStep(ctx: SimContext, list: HookList<StepHook>): void {
  if (list.size === 0) return;
  notify(ctx, list, { tick: ctx.state.tick, time: ctx.state.time });
}
