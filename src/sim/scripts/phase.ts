/**
 * Where scripts run in a tick (sim/sim.ts `tick`; M10 SC2):
 *
 * - as it begins — its actions applied, its clock moved on, before anyone thinks or moves —: the `preStep` hooks;
 * - as it ends — everything moved, the teams' sight, pings and trails done —: the zones' crossings (sim/scripts/
 *   zones.ts), then the tick's events told to the scripts that listen (sim/scripts/bus.ts), then the `postStep`
 *   hooks; last, what scripts kept of soldiers and things that are gone is let go.
 *
 * All of it inside the tick: what scripts do there is the tick's, hashed and replayed. With nothing registered, each
 * is a check of a length.
 */
import type { SimContext } from "../context";
import { tellStep } from "../hooks/step";
import type { ScriptBus } from "./bus";
import { pruneRecords } from "./store";
import { stepZones } from "./zones";

export { restartScripts } from "./store";

/** As a tick begins (see the file's comment). */
export function scriptsBegin(ctx: SimContext): void {
  tellStep(ctx, ctx.hooks.preStep);
}

/** As a tick ends (see the file's comment). */
export function scriptsEnd(ctx: SimContext, bus: ScriptBus): void {
  stepZones(ctx);
  bus.tell(ctx.state);
  tellStep(ctx, ctx.hooks.postStep);
  if (ctx.state.scripts) pruneRecords(ctx.state, (id) => ctx.world.get(id) !== undefined);
}
