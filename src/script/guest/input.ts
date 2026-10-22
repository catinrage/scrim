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
  /**
   * Take `defaultKey` over from the game's own controls (an ability on Q in a game of one gun, where Q's weapon swap has
   * nothing to do): its press is the action's alone. A player's own binding of the action, or of the key, still wins.
   */
  readonly claim?: boolean;
}
export const input = Object.freeze({
  registerAction(name: string, spec: ActionSpec, fn: (who: Player) => void): void {
    const word = N.actionDef(name,JSON.stringify(spec));
    command(word,(who)=>{ if(who && N.actionUse(name,who.id)) fn(who); },spec.label);
  },
});
