/** Bindable custom actions, executed as authenticated, recorded server commands. Register at module top level. */
import { N } from "./_natives";
import { command } from "./chat";
import type { Player } from "./players";
export interface ActionSpec {
  readonly label: string;
  /** Suggested key token, e.g. KeyL. Existing player bindings always take priority. */
  readonly defaultKey?: string;
  /** Server-enforced cooldown in simulation seconds (default .25). */
  readonly cooldown?: number;
}
export const input = Object.freeze({
  registerAction(name: string, spec: ActionSpec, fn: (who: Player) => void): void {
    const word = N.actionDef(name,JSON.stringify(spec));
    command(word,(who)=>{ if(who && N.actionUse(name,who.id)) fn(who); },spec.label);
  },
});
